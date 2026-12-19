export interface SystemConfig {
  site_url?: string
  base_path?: string
  name: string
  description?: string
  allowed_file_types: string[]
  notify_title?: string
  notify_content?: string
}

export interface PublicConfigMeta {
  version?: string
  api?: Record<string, string>
  features?: Record<string, unknown>
  limits?: Record<string, unknown>
}

export interface PublicConfigPayload {
  config: Partial<ConfigState>
  meta?: PublicConfigMeta
}

export interface ConfigState {
  site_url: string
  base_path?: string
  name: string
  description: string
  file_storage: string
  expire_style: string[]
  code_generate_type: 'number' | 'secret'
  admin_session_expire: number
  admin_token: string
  robots_text: string
  keywords: string
  notify_title: string
  notify_content: string
  open_upload: number
  upload_size: number
  allowed_file_types: string[]
  storage_path: string
  storage_limit: number
  upload_minute: number
  max_save_seconds: number
  opacity: number
  enable_chunk: number
  chunk_parallelism: number
  chunk_temp_limit: number
  share_adjustment_enabled: number
  share_adjustment_max_seconds: number
  share_adjustment_max_total: number
  download_timeout_seconds: number
  download_idle_seconds: number
  download_rate_bytes: number
  collection_zip_concurrency: number
  collection_max_bytes: number
  s3_access_key_id: string
  background: string
  show_admin_addr: number
  page_explain: string
  s3_secret_access_key: string
  aws_session_token: string
  s3_signature_version: string
  s3_addressing_style: string
  s3_region_name: string
  s3_bucket_name: string
  s3_endpoint_url: string
  s3_hostname: string
  upload_count: number
  error_minute: number
  error_count: number
  s3_proxy: number
  webdav_url: string
  webdav_username: string
  webdav_password: string
}
