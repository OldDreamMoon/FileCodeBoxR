export interface DeliveryBinding {
  delivery_id: number
  auth_version: number
  grant_expires_at: string
}

export interface DeliveryAccess extends DeliveryBinding {
  max_file_size?: number
  allowed_file_types?: string[]
  global_allowed_file_types?: string[]
  effective_grant_expires_at?: string
  access_token: string
  access_expires_at: string
  remaining: number
}

export interface DeliveryCode {
  max_file_size?: number
  allowed_file_types?: string[]
  id: number
  remark: string
  expires_at: string
  max_count: number
  used_count: number
  reserved_count: number
  enabled: boolean
  archived_at: string | null
  state: 'active' | 'disabled' | 'expired' | 'exhausted' | 'archived'
  exhaustion?: 'consumed' | 'reserved'
  created_at: string
}

export interface DeliveryInput {
  max_file_size?: number
  allowed_file_types?: string[]
  remark: string
  expires_at: string
  max_count: number
}

export interface DeliveryBatchInput extends DeliveryInput { key: string; count: number }
export interface DeliveryBatchActionResult { id: number; success: boolean; error_code?: string }
