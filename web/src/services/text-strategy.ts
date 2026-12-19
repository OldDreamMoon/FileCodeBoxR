import { apiBaseURL } from './client'
import { FileService } from './file'
import {
  ChunkUploadControl,
  completedResult,
  detailOf,
  pendingChunkUploads,
  responseStatus,
  retryRequest
} from './upload-strategy'
import type { DeliveryBinding } from '@/types/delivery'
import { deliveryKey } from '@/utils/delivery-storage'
import { calculateChunkSHA256, canVerifyUploadChunks } from '@/utils/file-processing'
import {
  newUploadCapability,
  newManagementToken,
  savePendingUpload,
  uploadScope,
  type PendingChunkUpload
} from '@/utils/upload-session-storage'

export async function uploadDeliveryText(
  text: string,
  options: {
    delivery?: DeliveryBinding
    expireValue: number
    expireStyle: string
    control: ChunkUploadControl
    onNotice?: (message: string) => void
    onSession?: () => void
  }
) {
  const canonical = JSON.stringify([text, options.expireValue, options.expireStyle])
  const fingerprint = canVerifyUploadChunks()
    ? await calculateChunkSHA256(new Blob([canonical]))
    : ''
  const control = options.control
  const matches = (record: PendingChunkUpload) =>
    record.kind === 'text' &&
    deliveryKey(record.delivery) === deliveryKey(options.delivery) &&
    (fingerprint
      ? record.fingerprint === fingerprint
      : record === control.record && control.text === canonical)
  const saved =
    control.record && matches(control.record)
      ? control.record
      : pendingChunkUploads().reverse().find(matches)
  const record: PendingChunkUpload = saved ?? {
    kind: 'text',
    delivery: options.delivery,
    capability: newUploadCapability(),
      managementToken: newManagementToken(),
    fileName: 'Text.txt',
    fileSize: new TextEncoder().encode(text).length,
    fingerprint,
    requestedChunkSize: 0,
    createdAt: Date.now(),
    expireValue: options.expireValue,
    expireStyle: options.expireStyle
  }
  control.record = record
  control.text = canonical
  if (!savePendingUpload(uploadScope(apiBaseURL), record))
    options.onNotice?.('浏览器无法保存上传凭证，刷新后可能无法恢复。')
  options.onSession?.()
  const signal = control.signal
  const lookup = async () =>
    detailOf(await retryRequest(() => FileService.currentTextUpload(record.capability, false, signal), signal))
  if (saved) {
    try {
      const status = await lookup()
      if (status.state === 'ready') return completedResult(status)
      throw new Error('原文本上传已结束，请取消恢复记录后重新发送。')
    } catch (error) {
      if (responseStatus(error) !== 404) throw error
    }
  }
  try {
    return await retryRequest(
      () =>
        FileService.uploadText(
          text,
          options.expireValue,
          options.expireStyle,
          record.capability,
          record.delivery,
          record.managementToken,
          signal
        ),
      signal
    )
  } catch (error) {
    try {
      const status = await lookup()
      if (status.state === 'ready') return completedResult(status)
    } catch {
      /* Keep the original error and the stored capability. */
    }
    throw error
  }
}
