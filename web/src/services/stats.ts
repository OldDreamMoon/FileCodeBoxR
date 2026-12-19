import api from './client'
import type { CapacityOverview } from '@/types/admin-operations'
import type { ApiResponse, DashboardData } from '@/types'

export class StatsService {
  static getCapacity(): Promise<ApiResponse<CapacityOverview>> { return api.get('/admin/capacity') }
  static async getDashboard(): Promise<ApiResponse<DashboardData>> {
    return api.get('/admin/dashboard')
  }
}
