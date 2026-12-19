import api from './client'
import type { ApiResponse } from '@/types'
import type { AdminCollectionDetail, AdminCollectionList } from '@/types/admin-operations'
export const AdminCollectionService = {
  list: (page = 1, keyword = '', state = ''): Promise<ApiResponse<AdminCollectionList>> =>
    api.get('/admin/collection/list', { params: { page, size: 20, keyword, state } }),
  detail: (id: string): Promise<ApiResponse<AdminCollectionDetail>> =>
    api.get('/admin/collection/detail', { params: { id } }),
  revoke: (id: string): Promise<ApiResponse<AdminCollectionDetail>> =>
    api.post('/admin/collection/revoke', { id })
}
