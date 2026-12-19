import {
  apiBaseURL,
  uploadCollection,
  ChunkUploadControl,
  pendingChunkUploads,
  uploadChunkedFile,
  uploadDeliveryText,
  uploadPresignedFile
} from '@/services'
import type { AlertType, ApiResponse, ChunkUploadPhase, UploadProgress } from '@/types'
import { calculateFileHash, packFilesAsZip } from '@/utils/file-processing'
import { uploadScope } from '@/utils/upload-session-storage'
import type { PendingChunkUpload } from '@/utils/upload-session-storage'
import type { DeliveryBinding } from '@/types'
import { deliveryKey } from '@/utils/delivery-storage'

export { pendingCollections, cancelCollection, acknowledgeCollection, collectionResult } from '@/services'
export { pendingChunkUploads }

type Translate = (key: string, params?: Record<string, string | number | undefined>) => string

type UseSendSubmitOptions = {
  getDelivery?: () => DeliveryBinding | undefined
  getMaxFileSize: () => number
  notify: (message: string, type: AlertType) => void
  translate: Translate
  onProgress: (progress: UploadProgress) => void
  onHashCalculated: (hash: string) => void
  onPhase: (phase: ChunkUploadPhase) => void
  onSession: () => void
}

type SubmitFileOptions = {
  publicNote?: string
  selectedFile: File | null
  selectedFiles: File[]
  expireValue: number
  expire_style: string
  enable_chunk: boolean
  collectionSupported: boolean
  validateFileSize: (file: File) => boolean
}

type SubmitTextOptions = {
  text: string
  expireValue: number
  expire_style: string
}

export function useSendSubmit(options: UseSendSubmitOptions) {
  const chunkControl = new ChunkUploadControl()

  const handleChunkUpload = async (
    file: File,
    expireValue: number,
    expire_style: string,
    delivery?: DeliveryBinding,
    publicNote?: string
  ): Promise<ApiResponse> => {
    return uploadChunkedFile(file, {
      delivery,
      publicNote,
      expireValue,
      expire_style,
      control: chunkControl,
      onPhase: options.onPhase,
      onSession: options.onSession,
      onNotice: (message) => options.notify(message, 'info'),
      onHashCalculated: options.onHashCalculated,
      onProgress: (progress: UploadProgress) => {
        options.onProgress(progress)
      },
      messages: {
        initFailed: options.translate('send.messages.initChunkUploadFailed'),
        chunkFailed: (index) => options.translate('send.messages.chunkUploadFailed', { index }),
        completeFailed: options.translate('send.messages.completeUploadFailed')
      }
    })
  }

  const handlePresignedUpload = (
    file: File,
    expireValue: number,
    expire_style: string,
    delivery?: DeliveryBinding,
    publicNote?: string
  ) =>
    uploadPresignedFile(file, {
      delivery,
      publicNote,
      expireValue,
      expire_style,
      control: chunkControl,
      onPhase: options.onPhase,
      onSession: options.onSession,
      onHashCalculated: options.onHashCalculated,
      onNotice: (message) => options.notify(message, 'info'),
      onProgress: options.onProgress
    })

  const submitFile = async ({
    publicNote,
    selectedFile,
    selectedFiles,
    expireValue,
    expire_style,
    enable_chunk,
    collectionSupported,
    validateFileSize
  }: SubmitFileOptions): Promise<ApiResponse | null> => {
    let fileToUpload = selectedFile
    const delivery = options.getDelivery?.()
    chunkControl.resume()

    if (selectedFiles.length > 1 && collectionSupported) {
      if (selectedFiles.some(file => !validateFileSize(file))) return null
      return uploadCollection(selectedFiles, { delivery, publicNote, expireValue, expire_style, enable_chunk, control: chunkControl,
        onPhase: options.onPhase, onSession: options.onSession, onProgress: options.onProgress,
        onNotice: message => options.notify(message, 'info') })
    }
    if (chunkControl.collection) {
      chunkControl.collection = undefined
      chunkControl.collectionFiles = undefined
      chunkControl.record = undefined
      chunkControl.file = undefined
    }
    if (selectedFiles.length > 0) {
      options.notify('正在打包文件...', 'success')
      fileToUpload = await packFilesAsZip(selectedFiles)
      if (!validateFileSize(fileToUpload)) {
        return null
      }
      options.onHashCalculated(await calculateFileHash(fileToUpload))
    }

    if (!fileToUpload) {
      throw new Error(options.translate('send.messages.selectFile'))
    }

    const pending = [chunkControl.record, ...pendingChunkUploads().reverse()].find(
      (record) =>
        record?.kind !== 'text' &&
        record?.fileName === fileToUpload.name &&
        record.fileSize === fileToUpload.size &&
        deliveryKey(record.delivery) === deliveryKey(delivery)
    )
    const useChunks = fileToUpload.size > 0 && (pending ? pending.kind !== 'presign' : enable_chunk)
    return useChunks
      ? handleChunkUpload(fileToUpload, expireValue, expire_style, delivery, publicNote)
      : handlePresignedUpload(fileToUpload, expireValue, expire_style, delivery, publicNote)
  }

  const submitText = ({ text, expireValue, expire_style }: SubmitTextOptions) => {
    const delivery = options.getDelivery?.()
    if (chunkControl.collection) { chunkControl.collection = undefined; chunkControl.collectionFiles = undefined; chunkControl.record = undefined }
    return uploadDeliveryText(text, {
          delivery,
          expireValue,
          expireStyle: expire_style,
          control: chunkControl,
          onSession: options.onSession,
          onNotice: (message) => options.notify(message, 'info')
        })
  }

  const cancelChunkUpload = async (pending?: PendingChunkUpload) => {
    const control = pending ? new ChunkUploadControl() : chunkControl
    if (pending) control.record = pending
    const record = control.record
    const result = await control.cancel()
    return { control, record, result }
  }

  return {
    currentUploadScope: () => uploadScope(apiBaseURL),
    chunkControl,
    cancelChunkUpload,
    submitFile,
    submitText
  }
}
