import { computed, readonly, ref } from 'vue'
import { ChunkUploadControl, PresignUploadService, uploadPresignedFile } from '@/services'
import type {
  AlertType,
  FileUploadResponse,
  PresignUploadOptions,
  PresignUploadStatus,
  UploadProgress
} from '@/types'
import { getErrorMessage } from '@/utils/common'

type UsePresignedUploadOptions = {
  getMaxFileSize?: () => number
  notify?: (message: string, type: AlertType) => void
}

// Compatibility wrapper; all callers use the same durable v2 strategy.
export function usePresignedUpload(options: UsePresignedUploadOptions = {}) {
  const control = new ChunkUploadControl()
  const presignStatus = ref<PresignUploadStatus>('idle')
  const uploadProgress = ref<UploadProgress>({ loaded: 0, total: 0, percentage: 0 })
  const uploadedCode = ref('')
  const errorMessage = ref('')
  const uploadFile = async (
    file: File,
    settings: PresignUploadOptions = {}
  ): Promise<FileUploadResponse> => {
    control.resume()
    errorMessage.value = ''
    try {
      const maximum = options.getMaxFileSize?.()
      if (maximum && file.size > maximum) throw new Error('文件大小超过允许的上限。')
      const response = await uploadPresignedFile(file, {
        control,
        expireValue: settings.expireValue ?? 1,
        expire_style: settings.expire_style ?? 'day',
        onProgress: (progress) => {
          uploadProgress.value = progress
          settings.onProgress?.(progress)
        },
        onNotice: (message) => options.notify?.(message, 'info'),
        onPhase: (phase) => {
          presignStatus.value =
            phase === 'uploading'
              ? 'uploading'
              : phase === 'verifying'
                ? 'confirming'
                : phase === 'error'
                  ? 'error'
                  : 'initializing'
        }
      })
      if (!response.detail) throw new Error('上传结果不完整。')
      uploadedCode.value = response.detail.code
      presignStatus.value = 'success'
      return response.detail
    } catch (error) {
      presignStatus.value = 'error'
      errorMessage.value = getErrorMessage(error, '上传失败，请重试')
      options.notify?.(errorMessage.value, 'error')
      throw error
    }
  }
  return {
    presignStatus: readonly(presignStatus),
    uploadProgress: readonly(uploadProgress),
    uploadedCode: readonly(uploadedCode),
    errorMessage: readonly(errorMessage),
    isInitializing: computed(() => presignStatus.value === 'initializing'),
    isUploading: computed(() => presignStatus.value === 'uploading'),
    isConfirming: computed(() => presignStatus.value === 'confirming'),
    isSuccess: computed(() => presignStatus.value === 'success'),
    isError: computed(() => presignStatus.value === 'error'),
    uploadFile,
    pause: () => control.pause(),
    cancelUpload: () => control.cancel(),
    getStatus: async () =>
      control.record
        ? (
            await PresignUploadService.getUploadStatus(
              control.record.capability,
              control.record.uploadId
            )
          ).detail
        : null,
    // Call only after the caller has durably saved the returned result.
    acknowledge: () => control.acknowledge()
  }
}
