import api from './client'
import type { ApiResponse } from '@/types'
import type { DeliveryCode, DeliveryInput, DeliveryBatchInput, DeliveryBatchActionResult } from '@/types/delivery'

export const DeliveryService = {
  list: (
    page = 1,
    archived = false,
    keyword = '',
    state = ''
  ): Promise<ApiResponse<{ items: DeliveryCode[]; total: number }>> =>
    api.get('/api/ext/admin/delivery-codes', { params: { page, size: 20, archived, keyword, state } }),
  createBatch: (input: DeliveryBatchInput): Promise<ApiResponse<{ items: DeliveryCode[]; retain_until: string }>> =>
    api.post('/api/ext/admin/delivery-codes/batch', input),
  batchAction: (ids: number[], action: 'disable' | 'archive'): Promise<ApiResponse<{ results: DeliveryBatchActionResult[] }>> =>
    api.post('/api/ext/admin/delivery-codes/batch/action', { ids, action }),
  create: (input: DeliveryInput): Promise<ApiResponse<DeliveryCode>> =>
    api.post('/api/ext/admin/delivery-codes', input),
  update: (id: number, input: DeliveryInput): Promise<ApiResponse<DeliveryCode>> =>
    api.patch(`/api/ext/admin/delivery-codes/${id}`, input),
  action: (
    id: number,
    action: 'enable' | 'disable' | 'reset' | 'archive'
  ): Promise<ApiResponse<DeliveryCode>> =>
    api.post(`/api/ext/admin/delivery-codes/${id}/action`, { action }),
  secret: (id: number): Promise<ApiResponse<{ code: string }>> =>
    api.post(`/api/ext/admin/delivery-codes/${id}/secret`)
}
