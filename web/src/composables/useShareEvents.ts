import { ref, watch, type Ref } from 'vue'
import type { ApiResponse } from '@/types'
import type { ShareEventControls, ShareEventPage } from '@/types/share-events'

// Replace pages rather than accumulating history. A synchronous target watcher
// also invalidates responses that arrive while another detail is being opened.
export function useShareEvents(target: Ref<string>, fetchPage: (before: number) => Promise<ApiResponse<ShareEventPage>>): ShareEventControls {
  const page = ref<ShareEventPage | null>(null)
  const busy = ref(false)
  const failed = ref(false)
  let generation = 0
  watch(target, () => { generation++; page.value = null; busy.value = false; failed.value = false }, { flush: 'sync' })
  const load = async (next = false) => {
    if (!target.value || busy.value || (next && !page.value?.next_before)) return
    const version = generation
    busy.value = true
    failed.value = false
    try {
      const response = await fetchPage(next ? page.value!.next_before! : 0)
      if (version === generation) {
        if (!response.detail) throw new Error('Missing events')
        page.value = { ...response.detail, events: response.detail.events.slice(0, 50) }
      }
    } catch {
      if (version === generation) failed.value = true
    } finally { if (version === generation) busy.value = false }
  }
  return { page, busy, failed, load }
}
