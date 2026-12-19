import { uploadSessionRequest } from './delivery-client'
import type { ApiResponse, ManagedShare } from '@/types'
import type { ShareAdjustmentRequest } from '@/utils/share-adjustment'
import type { ShareEventPage } from '@/types/share-events'

export class ShareManagementService {
  static events(token: string, collection = false, before = 0): Promise<ApiResponse<ShareEventPage>> {
    return uploadSessionRequest({ method: 'GET', url: collection ? '/api/ext/collections/manage/events' : '/api/ext/shares/current/events', params: { before }, headers: { 'X-Management-Token': token } })
  }
  static adjust(token: string, data: ShareAdjustmentRequest): Promise<ApiResponse<ManagedShare>> {
    return uploadSessionRequest({ method: 'PATCH', url: '/api/ext/shares/current', data, headers: { 'X-Management-Token': token } })
  }
  static status(token: string, revoke = false, collection = false): Promise<ApiResponse<ManagedShare>> {
    return uploadSessionRequest({
      method: revoke ? 'DELETE' : 'GET',
      url: collection ? '/api/ext/collections/manage' : '/api/ext/shares/current',
      headers: { 'X-Management-Token': token }
    })
  }
}
