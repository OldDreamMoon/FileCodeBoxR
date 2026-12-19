export interface AdminCollectionSummary {
  id: string
  code: string
  state: string
  created_at: string
  upload_expires_at: string
  expired_at: string | null
  cleanup_pending: boolean
  member_count: number
  stored_member_count: number
  total_bytes: number
  used_count: number
}
export interface AdminCollectionDetail extends AdminCollectionSummary {
  public_note: string
  members: {
    position: number
    name: string
    size: number
    file_id: number | null
    state: string
    cleanup_pending: boolean
  }[]
}
export interface AdminCollectionList {
  items: AdminCollectionSummary[]
  total: number
  page: number
  size: number
  count_unit: 'collections'
}
export interface CapacityOverview {
  observed_at: string
  business: { limit: number; used: number; reserved: number; available: number | null }
  chunk_temporary: {
    limit: number
    reserved: number
    available: number
    confirmed_bytes: number
    physical_bytes: number | null
  }
  pending_files: { count: number; accounted_bytes: number }
  pending_uploads: {
    count: number
    reserved_bytes: number
    temp_reserved_bytes: number
    physical_bytes: number | null
  }
  pending_collections: number
  local_references: number
}
