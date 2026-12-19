import type { FileChecksum } from './file'
export interface CollectionMember {
  checksum?: FileChecksum | null
  id: number
  position: number
  upload_id?: string
  kind: 'chunk' | 'presign'
  name: string
  size: number
  state: string
  code?: string
}
export interface CollectionStatus {
  public_note?: string
  id: string
  code: string
  state: string
  expire_value: number
  expire_style: string
  upload_expires_at: string
  expired_at: string | null
  cleanup_pending: boolean
  members: CollectionMember[]
}
