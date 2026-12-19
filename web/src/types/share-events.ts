export interface ShareEvent {
  id: number
  file_id?: number
  claim_id?: number
  request_id?: string
  kind: 'claim_activated' | 'transfer_started' | 'transfer_completed' | 'transfer_interrupted' | 'link_delivered'
  mode?: string
  range: boolean
  http_status?: number
  bytes_sent: number
  created_at: string
}

export interface ShareEventPage {
  events: ShareEvent[]
  next_before?: number
  retention_days: number
  max_events: number
}

export interface ShareEventControls {
  page: import('vue').Ref<ShareEventPage | null>
  busy: import('vue').Ref<boolean>
  failed: import('vue').Ref<boolean>
  load: (next?: boolean) => Promise<void>
}
