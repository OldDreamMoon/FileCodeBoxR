import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { apiBaseURL, authorizeDelivery, refreshDelivery } from '@/services'
import { useAlertStore } from '@/stores/alertStore'
import { deliveryErrorMessage } from '@/utils/delivery-errors'
import {
  deliveryBinding,
  deliveryGrantActive,
  deliveryKey,
  DELIVERY_UPDATED,
  readDeliveryAccess
} from '@/utils/delivery-storage'
import { uploadScope } from '@/utils/upload-session-storage'
import type { DeliveryAccess } from '@/types'

export function useDeliveryEntry() {
  const { t } = useI18n()
  const alerts = useAlertStore()
  const code = ref('')
  const loading = ref(false)
  const error = ref('')
  const authorize = async () => {
    if (loading.value) return null
    loading.value = true
    error.value = ''
    try {
      const result = await authorizeDelivery(code.value.trim())
      code.value = ''
      if (!result.persisted) alerts.showAlert(t('delivery.storageUnavailable'), 'warning')
      return deliveryKey(result.access)
    } catch (cause) {
      error.value = deliveryErrorMessage(cause, t, t('delivery.invalid'))
      return null
    } finally {
      loading.value = false
    }
  }
  return { code, loading, error, authorize }
}

export function useDeliveryContext(getKey: () => unknown) {
  const access = ref<DeliveryAccess>()
  const now = ref(Date.now())
  let clock: ReturnType<typeof setInterval> | undefined
  const requested = computed(() => getKey() !== undefined)
  const reload = () => {
    const key = getKey()
    access.value =
      typeof key === 'string' ? readDeliveryAccess(uploadScope(apiBaseURL), key) : undefined
  }
  watch(getKey, reload, { immediate: true })
  onMounted(() => {
    refresh()
    window.addEventListener(DELIVERY_UPDATED, reload)
    window.addEventListener('storage', reload)
    clock = setInterval(() => {
      now.value = Date.now()
    }, 1000)
  })
  onBeforeUnmount(() => {
    window.removeEventListener(DELIVERY_UPDATED, reload)
    window.removeEventListener('storage', reload)
    clearInterval(clock)
  })
  const binding = computed(() => (access.value ? deliveryBinding(access.value) : undefined))
  const active = computed(() => deliveryGrantActive(access.value, now.value))
  const refresh = () => {
    if (binding.value)
      void refreshDelivery(binding.value).catch(() => {
        /* The next upload reports the authorization failure. */
      })
  }
  return { requested, access, binding, active, refresh }
}
