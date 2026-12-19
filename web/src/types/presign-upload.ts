import type { ChunkSessionState, UploadProgress } from './file'

export type PresignUploadMode = 'direct' | 'proxy'
export type PresignUploadStatus =
  | 'idle'
  | 'initializing'
  | 'uploading'
  | 'confirming'
  | 'success'
  | 'error'

export type ExpireStyle = 'day' | 'hour' | 'minute' | 'forever' | 'count'

export interface PresignInitRequest {
  public_note?: string
  file_name: string
  file_size: number
  expire_value?: number
  expire_style?: ExpireStyle
}

export interface PresignStatusResponse {
  protocol_version: number
  upload_id: string
  state: ChunkSessionState
  file_name?: string
  file_size: number
  mode: PresignUploadMode
  direct_upload_supported: boolean
  upload_url?: string
  proxy_upload_url?: string
  legacy_proxy_upload_url?: string
  expires_in: number
  created_at: string
  expires_at: string
  idle_expires_at: string
  absolute_expires_at: string
  retain_until: string
  is_expired: boolean
  cleanup_pending: boolean
  code?: string
  name?: string
  expired_at?: string | null
  expired_count?: number
}

export type PresignInitResponse = PresignStatusResponse
export type PresignUploadResult = PresignStatusResponse

export interface PresignConfirmRequest {
  public_note?: string
  expire_value?: number
  expire_style?: ExpireStyle
}

export interface PresignUploadOptions {
  expireValue?: number
  expire_style?: ExpireStyle
  onProgress?: (progress: UploadProgress) => void
}
