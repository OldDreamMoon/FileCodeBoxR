import { onBeforeUnmount, ref } from 'vue'
import { PickupService } from '@/services'
import type { PickupStatus } from '@/types'

export function usePickupWait() {
  const status = ref<PickupStatus | null>(null)
  const error = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined
  let controller: AbortController | undefined
  let stopped = false
  let attempts = 0
  const load = async (code: string, publicationID: string) => {
    if (stopped) return
    controller?.abort()
    controller = new AbortController()
    let retryDelayMs: number | undefined
    try {
      const result = await PickupService.status(code, publicationID, controller.signal)
      if (stopped) return
      status.value = result.detail ?? null
      error.value = ''
      if (status.value && !['uploading', 'verifying'].includes(status.value.state)) return
    } catch (cause) {
      if (stopped || controller.signal.aborted) return
      error.value = cause instanceof Error ? cause.message : String(cause)
      const response = (cause as { response?: { status?: number; headers?: Record<string, string> } })?.response
      const httpStatus = response?.status
      if (httpStatus === 400 || httpStatus === 403 || httpStatus === 404 || httpStatus === 410) return
      const retryAfterSec = Number(response?.headers?.['retry-after'])
      if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
        retryDelayMs = Math.min(60_000, retryAfterSec * 1000)
      }
    }
    const delay = retryDelayMs ?? Math.min(30_000, 3000 * 1.3 ** attempts++)
    timer = setTimeout(() => load(code, publicationID), delay)
  }
  onBeforeUnmount(() => {
    stopped = true
    clearTimeout(timer)
    controller?.abort()
  })
  return { status, error, load }
}
