import api, { publicApiClient, rawApiClient } from './client'
import type { ShareEventPage } from '@/types/share-events'
import { multipartUploadConfig } from './shared'
import { uploadRequest, uploadSessionRequest } from './delivery-client'
import type { DeliveryBinding } from '@/types/delivery'
import type {
  AdminBatchDeleteFilesResponse,
  AdminBatchPolicyActionRequest,
  AdminBatchPolicyActionResponse,
  AdminBatchUpdateFilesRequest,
  AdminBatchUpdateFilesResponse,
  AdminFilePatchPayload,
  AdminFileDetailResponse,
  AdminFileListParams,
  AdminFileMetadataRequest,
  AdminFilePolicyActionRequest,
  AdminFilePreviewResponse,
  AdminFileViewPreset,
  AdminFileViewPresetRequest,
  AdminFileViewPresetsResponse,
  ApiResponse,
  ChunkUploadCompleteRequest,
  ChunkUploadInitRequest,
  ChunkUploadInitResponse,
  ChunkUploadResponse,
  FileEditForm,
  FileInfo,
  FileListResponse,
  FileUploadResponse,
  LocalShareListResponse,
  LocalShareResult,
  ShareMetadataResponse,
  ShareSelectResponse,
  TextSendResponse,
  UploadProgress
} from '@/types'

const urlEncodedConfig = {
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded'
  }
}

const toUrlEncodedForm = (data: Record<string, string | number>) => {
  const form = new URLSearchParams()
  Object.entries(data).forEach(([key, value]) => {
    form.append(key, String(value))
  })
  return form
}

const isMethodFallbackError = (error: unknown) => {
  const status = (error as { response?: { status?: number } })?.response?.status
  return status === 404 || status === 405
}

export class FileService {
  static async uploadFile(
    file: File,
    onProgress?: (progress: UploadProgress) => void
  ): Promise<ApiResponse<FileUploadResponse>> {
    const formData = new FormData()
    formData.append('file', file)

    return api.post('/share/file/', formData, multipartUploadConfig(onProgress))
  }

  static async uploadText(
    text: string,
    expireValue = 1,
    expire_style = 'day',
    capability?: string,
    delivery?: DeliveryBinding,
    managementToken?: string,
    signal?: AbortSignal
  ): Promise<ApiResponse<TextSendResponse>> {
    const formData = new FormData()
    formData.append('text', text)
    formData.append('expire_value', String(expireValue))
    formData.append('expire_style', expire_style)
    const config = multipartUploadConfig()
    return uploadRequest(delivery, {
      ...config,
      method: 'POST',
      url: '/share/text/',
      data: formData,
      signal,
      headers: {
        ...config.headers,
        ...(capability ? { 'X-Upload-Protocol': '2', 'X-Upload-Token': capability } : {}),
        ...(managementToken ? { 'X-Management-Token': managementToken } : {})
      }
    })
  }

  static async initChunkUpload(
    request: ChunkUploadInitRequest,
    capability: string,
    signal?: AbortSignal,
    delivery?: DeliveryBinding,
    managementToken?: string
  ): Promise<ApiResponse<ChunkUploadInitResponse>> {
    return uploadRequest(delivery, {
      method: 'POST',
      url: '/chunk/upload/init/',
      data: request,
      headers: { 'X-Upload-Protocol': '2', 'X-Upload-Token': capability, ...(managementToken ? { 'X-Management-Token': managementToken } : {}) },
      signal
    })
  }

  static async uploadChunk(
    uploadId: string,
    chunkIndex: number,
    chunk: Blob,
    capability: string,
    onProgress?: (progress: UploadProgress) => void,
    signal?: AbortSignal,
    delivery?: DeliveryBinding
  ): Promise<ApiResponse<ChunkUploadResponse>> {
    const formData = new FormData()
    formData.append('chunk', chunk)
    const config = multipartUploadConfig(onProgress)
    return uploadRequest(delivery, {
      method: 'POST',
      url: `/chunk/upload/chunk/${uploadId}/${chunkIndex}`,
      data: formData,
      ...config,
      headers: { ...config.headers, 'X-Upload-Protocol': '2', 'X-Upload-Token': capability },
      timeout: 130_000,
      signal
    })
  }

  static async completeChunkUpload(
    uploadId: string,
    request: ChunkUploadCompleteRequest,
    capability: string,
    signal?: AbortSignal,
    delivery?: DeliveryBinding
  ): Promise<ApiResponse<FileUploadResponse>> {
    return uploadRequest(delivery, {
      method: 'POST',
      url: `/chunk/upload/complete/${uploadId}`,
      data: request,
      headers: { 'X-Upload-Protocol': '2', 'X-Upload-Token': capability },
      timeout: 130_000,
      signal
    })
  }

  static async getChunkStatus(
    capability: string,
    uploadId?: string,
    signal?: AbortSignal
  ): Promise<ApiResponse<ChunkUploadInitResponse>> {
    return uploadSessionRequest({
      method: 'GET',
      url: uploadId ? `/chunk/upload/status/${uploadId}` : '/api/ext/uploads/current',
      headers: { 'X-Upload-Protocol': '2', 'X-Upload-Token': capability },
      signal
    })
  }

  static async cancelChunkUpload(
    uploadId: string,
    capability: string
  ): Promise<ApiResponse<ChunkUploadInitResponse>> {
    return uploadSessionRequest({
      method: 'DELETE',
      url: `/chunk/upload/${uploadId}`,
      headers: { 'X-Upload-Protocol': '2', 'X-Upload-Token': capability }
    })
  }

  static async cancelCurrentChunkUpload(
    capability: string
  ): Promise<ApiResponse<ChunkUploadInitResponse>> {
    return uploadSessionRequest({
      method: 'DELETE',
      url: '/api/ext/uploads/current',
      headers: { 'X-Upload-Protocol': '2', 'X-Upload-Token': capability }
    })
  }

  static async currentTextUpload(
    capability: string,
    cancel = false,
    signal?: AbortSignal
  ): Promise<ApiResponse<ChunkUploadInitResponse>> {
    return uploadSessionRequest({
      method: cancel ? 'DELETE' : 'GET',
      url: '/api/ext/text-uploads/current',
      headers: { 'X-Upload-Protocol': '2', 'X-Upload-Token': capability },
      signal
    })
  }

  static async selectFile(
    code: string,
    capability: string,
    signal?: AbortSignal,
    publicationID?: string
  ): Promise<ApiResponse<ShareSelectResponse>> {
    return publicApiClient.post(
      '/share/select/',
      { code },
      { headers: { 'X-Claim-Token': capability, ...(publicationID ? { 'X-Publication-ID': publicationID } : {}) }, signal }
    )
  }

  static async inspectFile(code: string, publicationID?: string, signal?: AbortSignal): Promise<ApiResponse<ShareMetadataResponse>> {
    return publicApiClient.post('/share/metadata/', { code }, { headers: publicationID ? { 'X-Publication-ID': publicationID } : {}, signal })
  }

  static async getFile(code: string): Promise<ApiResponse<FileInfo>> {
    return publicApiClient.get(`/file/${code}`)
  }

  static async downloadFile(code: string): Promise<Blob> {
    const response = await rawApiClient.get<Blob>(`/download/${code}`, {
      responseType: 'blob'
    })
    return response.data
  }

  static async getAdminFileList(
    params: AdminFileListParams
  ): Promise<ApiResponse<FileListResponse>> {
    return api.get('/admin/file/list', { params })
  }

  static async getAdminFileDetail(id: number): Promise<ApiResponse<AdminFileDetailResponse>> {
    return api.get('/admin/file/detail', {
      params: { id }
    })
  }

  static getAdminShareEvents(subject: { id: number } | { collection_id: string }, before = 0): Promise<ApiResponse<ShareEventPage>> {
    return api.get('/admin/file/events', { params: { ...subject, before } })
  }

  static async updateFile(data: FileEditForm | AdminFilePatchPayload): Promise<ApiResponse> {
    return api.patch('/admin/file/update', data)
  }

  static async applyAdminFilePolicyAction(
    data: AdminFilePolicyActionRequest
  ): Promise<ApiResponse<AdminFileDetailResponse>> {
    try {
      return await api.patch('/admin/file/policy-action', data)
    } catch (error: unknown) {
      if (!isMethodFallbackError(error)) {
        throw error
      }

      return api.post('/admin/file/policy-action', data)
    }
  }

  static async applyAdminFilesPolicyAction(
    data: AdminBatchPolicyActionRequest
  ): Promise<ApiResponse<AdminBatchPolicyActionResponse>> {
    try {
      return await api.patch('/admin/file/batch-policy-action', data)
    } catch (error: unknown) {
      if (!isMethodFallbackError(error)) {
        throw error
      }

      return api.post('/admin/file/batch-policy-action', data)
    }
  }

  static async updateAdminFileMetadata(
    data: AdminFileMetadataRequest
  ): Promise<ApiResponse<AdminFileDetailResponse>> {
    try {
      return await api.patch('/admin/file/metadata', data)
    } catch (error: unknown) {
      if (!isMethodFallbackError(error)) {
        throw error
      }

      return api.post('/admin/file/metadata', data)
    }
  }

  static async getAdminFileViewPresets(): Promise<ApiResponse<AdminFileViewPresetsResponse>> {
    return api.get('/admin/file/view-presets')
  }

  static async saveAdminFileViewPreset(
    data: AdminFileViewPresetRequest
  ): Promise<ApiResponse<AdminFileViewPreset>> {
    try {
      return await api.patch('/admin/file/view-presets', data)
    } catch (error: unknown) {
      if (!isMethodFallbackError(error)) {
        throw error
      }

      return api.post('/admin/file/view-presets', data)
    }
  }

  static async updateAdminFiles(
    data: AdminBatchUpdateFilesRequest
  ): Promise<ApiResponse<AdminBatchUpdateFilesResponse>> {
    return api.patch('/admin/file/batch-update', data)
  }

  static async deleteAdminFile(id: number): Promise<ApiResponse> {
    return api.delete('/admin/file/delete', {
      data: { id }
    })
  }

  static async deleteAdminFiles(
    ids: number[]
  ): Promise<ApiResponse<AdminBatchDeleteFilesResponse>> {
    return api.delete('/admin/file/batch-delete', {
      data: { ids }
    })
  }

  static async deleteAdminFileViewPreset(id: string): Promise<ApiResponse> {
    try {
      return await api.delete('/admin/file/view-presets', {
        data: { id }
      })
    } catch (error: unknown) {
      if (!isMethodFallbackError(error)) {
        throw error
      }

      return api.post('/admin/file/view-presets/delete', { id })
    }
  }

  static async downloadAdminFile(
    id: number
  ): Promise<{ data: Blob; headers: Record<string, string> }> {
    const response = await rawApiClient.get<Blob>('/admin/file/download', {
      params: { id },
      responseType: 'blob'
    })
    return {
      data: response.data,
      headers: response.headers as Record<string, string>
    }
  }

  static async previewAdminFile(
    id: number,
    maxChars = 20000
  ): Promise<ApiResponse<AdminFilePreviewResponse>> {
    return api.get('/admin/file/preview', {
      params: {
        id,
        max_chars: maxChars
      }
    })
  }

  static async listLocalFiles(path = ''): Promise<ApiResponse<LocalShareListResponse>> {
    return api.get('/admin/local/lists', { params: { path } })
  }

  static async shareLocalFile(payload: {
    filename: string
    expire_value: number
    expire_style: string
  }): Promise<ApiResponse<LocalShareResult>> {
    return api.post('/admin/local/share', payload)
  }

  static async deleteLocalFile(filename: string): Promise<ApiResponse<string>> {
    return api.delete('/admin/local/delete', {
      data: { filename }
    })
  }
}
