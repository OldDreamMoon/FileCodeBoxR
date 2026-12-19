import { uploadRequest, uploadSessionRequest } from './delivery-client'
import type { DeliveryBinding } from '@/types/delivery'
import { multipartUploadConfig } from './shared'
import type {
  ApiResponse,
  PresignConfirmRequest,
  PresignInitRequest,
  PresignStatusResponse,
  UploadProgress
} from '@/types'

const headers = (capability: string) => ({
  'X-Upload-Protocol': '2',
  'X-Upload-Token': capability
})
const sessionPath = (uploadId: string) => encodeURIComponent(uploadId)

export class PresignUploadService {
  static async initUpload(
    request: PresignInitRequest,
    capability: string,
    signal?: AbortSignal,
    delivery?: DeliveryBinding,
    managementToken?: string
  ): Promise<ApiResponse<PresignStatusResponse>> {
    return uploadRequest(delivery, {
      method: 'POST',
      url: '/presign/upload/init',
      data: request,
      headers: { ...headers(capability), ...(managementToken ? { 'X-Management-Token': managementToken } : {}) },
      signal
    })
  }

  static async proxyUpload(
    uploadId: string,
    file: File,
    capability: string,
    onProgress?: (progress: UploadProgress) => void,
    signal?: AbortSignal,
    delivery?: DeliveryBinding
  ): Promise<ApiResponse<PresignStatusResponse>> {
    const formData = new FormData()
    formData.append('file', file)
    const config = multipartUploadConfig(onProgress)
    // Build a route on our configured API origin. Never forward credentials to
    // an arbitrary URL supplied by an initialization response.
    return uploadRequest(delivery, {
      method: 'PUT',
      url: `/presign/upload/proxy/${sessionPath(uploadId)}`,
      data: formData,
      ...config,
      headers: { ...config.headers, ...headers(capability) },
      timeout: 610_000,
      signal
    })
  }

  static async confirmUpload(
    uploadId: string,
    capability: string,
    request?: PresignConfirmRequest,
    signal?: AbortSignal,
    delivery?: DeliveryBinding
  ): Promise<ApiResponse<PresignStatusResponse>> {
    return uploadRequest(delivery, {
      method: 'POST',
      url: `/presign/upload/confirm/${sessionPath(uploadId)}`,
      data: request || {},
      headers: headers(capability),
      signal
    })
  }

  static async getUploadStatus(
    capability: string,
    uploadId?: string,
    signal?: AbortSignal
  ): Promise<ApiResponse<PresignStatusResponse>> {
    return uploadSessionRequest({
      method: 'GET',
      url: uploadId
        ? `/presign/upload/status/${sessionPath(uploadId)}`
        : '/api/ext/presign-uploads/current',
      headers: headers(capability),
      signal
    })
  }

  static async cancelUpload(
    capability: string,
    uploadId?: string
  ): Promise<ApiResponse<PresignStatusResponse>> {
    return uploadSessionRequest({
      method: 'DELETE',
      url: uploadId
        ? `/presign/upload/${sessionPath(uploadId)}`
        : '/api/ext/presign-uploads/current',
      headers: headers(capability)
    })
  }
}
