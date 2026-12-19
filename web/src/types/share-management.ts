export interface ManagedShare {
  id?: string // Original collection publication identity, present for collection management.
  adjustment?: { enabled: boolean; reason: string; mode: string; max_deadline?: string; max_total?: number }
  code: string
  name: string
  state: 'uploading' | 'verifying' | 'ready' | 'cancelled' | 'failed' | 'revoked' | 'expired'
  used_count: number
  expired_count: number
  expired_at: string | null
  cleanup_pending: boolean
  retain_until: string | null
}

export interface ShareManagementControls {
  events: import('./share-events').ShareEventControls
  status: import('vue').Ref<ManagedShare | null>
  busy: import('vue').Ref<boolean>
  error: import('vue').Ref<string>
  confirming: import('vue').Ref<boolean>
  available: import('vue').ComputedRef<boolean>
  refresh: (revoke?: boolean) => Promise<void>
  targetDeadline: import('vue').Ref<string>
  targetTotal: import('vue').Ref<number>
  setTargetDeadline: (value: string) => void
  setTargetTotal: (value: number) => void
  setConfirming: (value: boolean) => void
  adjust: () => Promise<void>
}

export interface PickupStatus { code: string; publication_id: string; state: string; progress: number; upload_expires_at?: string }
