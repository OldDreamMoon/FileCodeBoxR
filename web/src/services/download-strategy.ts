import { FileService } from './file'
import { apiBaseURL } from './client'
import { retryRequest } from './upload-strategy'
import { uploadScope } from '@/utils/upload-session-storage'
import {
  claimDeadline,
  newDownloadClaim,
  readDownloadClaims,
  saveDownloadClaim,
  type PendingDownloadClaim
} from '@/utils/download-claim-storage'
import type { ApiResponse, ShareSelectResponse } from '@/types'

export class DownloadClaimControl {
  record?: PendingDownloadClaim
}

export async function selectFileWithClaim(
  code: string,
  options: {
    publicationID?: string
    control?: DownloadClaimControl
    signal?: AbortSignal
    onNotice?: (message: string) => void
  } = {}
): Promise<ApiResponse<ShareSelectResponse>> {
  code = code.trim()
  if (!code || code.length > 255) throw new Error('取件码无效。')
  const scope = uploadScope(apiBaseURL)
  const control = options.control ?? new DownloadClaimControl()
  let record =
    control.record?.code === code && control.record.publicationID === options.publicationID && claimDeadline(control.record) > Date.now()
      ? control.record
      : (readDownloadClaims(scope).find((claim) => claim.code === code && claim.publicationID === options.publicationID) ?? newDownloadClaim(code, options.publicationID))
  const save = () => {
    control.record = record
    if (!saveDownloadClaim(scope, record)) {
      options.onNotice?.('浏览器无法保存领取凭证。本页内可重试；刷新后可能无法找回本次领取。')
    }
  }
  // Save before POST: text may consume its last count even if the response is lost.
  save()
  let response: ApiResponse<ShareSelectResponse>
  try {
    response = await retryRequest(
      () => FileService.selectFile(code, record.capability, options.signal, options.publicationID),
      options.signal
    )
  } catch (error) {
    if (
      (error as { response?: { data?: { error?: string } } })?.response?.data?.error ===
      'DOWNLOAD_CLAIM_EXPIRED'
    ) {
      // A subsequent explicit click may create a new claim. This request never
      // silently retries with another credential or spends another retrieval.
      record = { ...record, expiresAt: new Date().toISOString() }
      save()
    }
    throw error
  }
  const detail = response.detail
  if (
    response.code !== 200 ||
    !detail ||
    detail.claim_protocol_version !== 1 ||
    detail.claim_token !== record.capability ||
    !detail.claim_expires_at ||
    !Number.isFinite(Date.parse(detail.claim_expires_at))
  ) {
    throw new Error('服务端领取协议不兼容或响应不完整，已保留凭证，请刷新页面后重试。')
  }
  if (record.expiresAt && Date.parse(detail.claim_expires_at) !== Date.parse(record.expiresAt)) {
    throw new Error('服务端改变了本次领取期限，已停止自动恢复。')
  }
  record = { ...record, expiresAt: detail.claim_expires_at }
  save()
  return response
}
