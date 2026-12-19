import { publicApiClient } from './client'
import { uploadRequest, uploadSessionRequest } from './delivery-client'
import type { ApiResponse, CollectionStatus } from '@/types'
import type { PendingCollection } from '@/utils/collection-storage'

const headers = (record: PendingCollection) => ({ 'X-Upload-Protocol': '2', 'X-Upload-Token': record.capability, 'X-Management-Token': record.managementToken })
export class CollectionService {
  static init(record: PendingCollection, signal?: AbortSignal): Promise<ApiResponse<CollectionStatus>> {
    return uploadRequest(record.delivery, { method: 'POST', url: '/api/ext/collections', headers: headers(record), signal, data: {
      public_note: record.publicNote ?? '',
      expire_value: record.expireValue, expire_style: record.expireStyle,
      files: record.members.map(member => ({ name: member.fileName, size: member.fileSize, fingerprint: member.fingerprint, capability: member.capability }))
    } })
  }
  static current(record: PendingCollection, cancel = false, signal?: AbortSignal): Promise<ApiResponse<CollectionStatus>> {
    return uploadSessionRequest({ method: cancel ? 'DELETE' : 'GET', url: '/api/ext/collections/current', headers: headers(record), signal })
  }
  static publish(record: PendingCollection, signal?: AbortSignal): Promise<ApiResponse<CollectionStatus>> {
    return uploadRequest(record.delivery, { method: 'POST', url: '/api/ext/collections/current/publish', headers: headers(record), signal, data: { public_note: record.publicNote ?? '' } })
  }
  static select(code: string, publicationID?: string, signal?: AbortSignal): Promise<ApiResponse<CollectionStatus>> {
    return publicApiClient.get('/api/ext/collections/select', { params: { code, publication_id: publicationID }, signal })
  }
}
