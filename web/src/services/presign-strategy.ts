import { uploadPublicNote } from '@/utils/publication-metadata'
import { apiBaseURL } from './client'
import { PresignUploadService } from './presign-upload'
import { deliveryKey } from '@/utils/delivery-storage'
import type { DeliveryBinding } from '@/types/delivery'
import {
  ChunkUploadControl,
  completedResult,
  detailOf,
  pendingChunkUploads,
  responseStatus,
  retryRequest
} from './upload-strategy'
import type {
  ApiResponse,
  ChunkUploadPhase,
  ExpireStyle,
  FileUploadResponse,
  PresignStatusResponse,
  UploadProgress
} from '@/types'
import { calculateCompleteFileHash, canVerifyUploadChunks } from '@/utils/file-processing'
import {
  newUploadCapability,
  newManagementToken,
  savePendingUpload,
  uploadScope,
  type PendingChunkUpload
} from '@/utils/upload-session-storage'

export type PresignedUploadOptions = {
  publicNote?: string
  collectionID?: string
  delivery?: DeliveryBinding
  expireValue: number
  expire_style: string
  control?: ChunkUploadControl
  precomputedFingerprint?: string
  onHashCalculated?: (hash: string) => void
  onProgress?: (progress: UploadProgress) => void
  onPhase?: (phase: ChunkUploadPhase) => void
  onNotice?: (message: string) => void
  onSession?: () => void
}

const validateStatus = (status: PresignStatusResponse, record: PendingChunkUpload) => {
  if (
    status.protocol_version !== 2 ||
    status.mode !== 'proxy' ||
    status.direct_upload_supported !== false ||
    !status.upload_id ||
    (record.uploadId && status.upload_id !== record.uploadId)
  ) {
    throw new Error('服务端上传协议或传输模式不兼容，请刷新页面后重试。')
  }
  if (status.state === 'ready') return
  if (!['uploading', 'verifying'].includes(status.state)) {
    throw new Error('上次上传已结束。请点击取消移除本地恢复记录，再明确发起新的上传。')
  }
  if (status.file_size !== record.fileSize) throw new Error('服务端文件大小与本地文件不一致。')
}

export async function uploadPresignedFile(
  file: File,
  options: PresignedUploadOptions
): Promise<ApiResponse<FileUploadResponse>> {
  const control = options.control ?? new ChunkUploadControl()
  const signal = control.signal
  const scope = uploadScope(apiBaseURL)
  const retrying = () => options.onPhase?.('retrying')
  const save = (record: PendingChunkUpload) => {
    control.record = record
    control.file = file
    if (!savePendingUpload(scope, record)) {
      options.onNotice?.('浏览器无法保存上传凭证，本页内可以继续；刷新后可能无法恢复。')
    }
    options.onSession?.()
  }
  try {
    let fingerprint: string
    if (options.precomputedFingerprint !== undefined) {
      fingerprint = options.precomputedFingerprint
    } else {
      options.onPhase?.('hashing')
      fingerprint = canVerifyUploadChunks() ? await calculateCompleteFileHash(file, signal) : ''
    }
    if (fingerprint) options.onHashCalculated?.(fingerprint)
    if (signal.aborted) throw new Error('上传已暂停')
    const matches = (record: PendingChunkUpload) =>
      record.collectionID === options.collectionID &&
      record.kind === 'presign' &&
      deliveryKey(record.delivery) === deliveryKey(options.delivery) &&
      record.fileName === file.name &&
      record.fileSize === file.size &&
      (fingerprint
        ? record.fingerprint === fingerprint
        : control.file === file && record === control.record)
    const saved =
      control.record && matches(control.record)
        ? control.record
        : pendingChunkUploads().reverse().find(matches)
    if (!fingerprint) {
      options.onNotice?.(
        '当前环境无法可靠校验文件内容，仅可在本页重试同一个文件；刷新恢复需要 HTTPS。旧会话会保留。'
      )
    }
    if (
      saved &&
      (saved.expireValue !== options.expireValue || saved.expireStyle !== options.expire_style)
    ) {
      options.onNotice?.('恢复上传沿用首次选择的保存期限。修改期限需取消旧会话后重新发送。')
    }
    const publicNote = uploadPublicNote(options.publicNote, saved)
    let record: PendingChunkUpload = saved ?? {
      publicNote,
      kind: 'presign',
      delivery: options.delivery,
      capability: newUploadCapability(),
      managementToken: newManagementToken(),
      fileName: file.name,
      fileSize: file.size,
      fingerprint,
      requestedChunkSize: 0,
      createdAt: Date.now(),
      expireValue: options.expireValue,
      expireStyle: options.expire_style
    }
    // Persist before the first network operation, including unknown-ID recovery.
    save(record)
    const lookup = async () =>
      detailOf(
        await retryRequest(
          () => PresignUploadService.getUploadStatus(record.capability, record.uploadId, signal),
          signal,
          retrying
        )
      )
    let status: PresignStatusResponse | undefined
    if (saved) {
      options.onPhase?.('resuming')
      try {
        status = await lookup()
      } catch (error) {
        if (responseStatus(error) !== 404 || record.uploadId) throw error
      }
    }
    if (!status) {
      try {
        status = detailOf(
          await retryRequest(
            () =>
              PresignUploadService.initUpload(
                {
                  public_note: record.publicNote ?? '',
                file_name: record.fileName,
                  file_size: record.fileSize,
                  expire_value: record.expireValue,
                  expire_style: record.expireStyle as ExpireStyle
                },
                record.capability,
                signal,
                record.delivery,
                record.managementToken
              ),
            signal,
            retrying
          )
        )
      } catch (error) {
        if (signal.aborted) throw error
        // The final init response may be lost even after all retries.
        try {
          status = await lookup()
        } catch {
          throw error
        }
      }
    }
    validateStatus(status, record)
    record = {
      ...record,
      uploadId: status.upload_id,
      idleExpiresAt: status.idle_expires_at,
      absoluteExpiresAt: status.absolute_expires_at
    }
    save(record)
    if (status.state === 'ready') {
      options.onNotice?.('已找回上次完成的上传结果。')
      return completedResult(status)
    }
    let outcomeUnknown = false
    const result = await retryRequest(
      async () => {
        if (outcomeUnknown) {
          // Never resend a whole body until the durable state confirms it is needed.
          const current = await lookup()
          validateStatus(current, record)
          if (current.state === 'ready') return current
        }
        options.onPhase?.('uploading')
        options.onProgress?.({ loaded: 0, total: file.size, percentage: 0 })
        try {
          const uploaded = detailOf(
            await PresignUploadService.proxyUpload(
              record.uploadId!,
              file,
              record.capability,
              (progress) => {
                options.onProgress?.({
                  loaded: Math.min(file.size, progress.loaded),
                  total: file.size,
                  percentage: Math.min(99, progress.percentage)
                })
                if (progress.percentage >= 100) options.onPhase?.('verifying')
              },
              signal,
              record.delivery
            )
          )
          validateStatus(uploaded, record)
          if (uploaded.state !== 'ready')
            throw new Error('上传结果尚未确认，已保留凭证，请稍后重试。')
          return uploaded
        } catch (error) {
          outcomeUnknown = true
          if (signal.aborted) throw error
          try {
            const current = await lookup()
            validateStatus(current, record)
            if (current.state === 'ready') return current
          } catch {
            /* Retain the original error and the capability. */
          }
          throw error
        }
      },
      signal,
      retrying
    )
    if (signal.aborted) throw new Error('上传已暂停')
    return completedResult(result)
  } catch (error) {
    if (signal.aborted) {
      options.onPhase?.(control.stopped || 'paused')
      throw Object.assign(
        new Error(
          control.stopped === 'cancelled'
            ? '已停止发送，正在确认取消结果。'
            : '已暂停发送，上传凭证已保留。恢复时先查询结果，未完成的整文件需要重传。'
        ),
        { code: 'UPLOAD_STOPPED' }
      )
    }
    options.onPhase?.('error')
    throw error
  }
}
