import { ref } from 'vue'
import { StatsService } from '@/services'
import type { CapacityOverview } from '@/types/admin-operations'
import { formatFileSize } from '@/utils/common'

export function useCapacityOverview() {
  const snapshot = ref<CapacityOverview | null>(null),
    busy = ref(false),
    failed = ref(false)
  const load = async () => {
    if (busy.value) return
    busy.value = true
    failed.value = false
    try {
      const response = await StatsService.getCapacity()
      if (!response.detail) throw new Error('Missing capacity snapshot')
      snapshot.value = response.detail
    } catch {
      failed.value = true
    } finally {
      busy.value = false
    }
  }
  return { snapshot, busy, failed, load, formatSize: formatFileSize }
}
