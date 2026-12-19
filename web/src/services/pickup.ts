import { publicApiClient } from './client'
import type { ApiResponse, PickupStatus } from '@/types'
export class PickupService {
  static status(code: string, publicationID?: string, signal?: AbortSignal): Promise<ApiResponse<PickupStatus>> {
    return publicApiClient.get('/api/ext/pickups/status', { params: { code, publication_id: publicationID }, signal })
  }
}
