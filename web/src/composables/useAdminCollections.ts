import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AdminCollectionService, FileService } from '@/services'
import { useAlertStore } from '@/stores/alertStore'
import { copyToClipboard } from '@/utils/clipboard'
import { buildPickupWaitUrl } from '@/utils/share-url'
import { formatFileSize } from '@/utils/common'
import type { AdminCollectionSummary, AdminCollectionDetail } from '@/types/admin-operations'
import { useShareEvents } from './useShareEvents'

export function useAdminCollections(onChanged: () => void = () => {}) {
  const { t } = useI18n()
  const alerts = useAlertStore()
  const items = ref<AdminCollectionSummary[]>([])
  const total = ref(0),
    page = ref(1),
    keyword = ref(''),
    state = ref('')
  const loading = ref(false),
    error = ref(''),
    detailError = ref(''),
    detailLoading = ref(false),
    revoking = ref(false)
  const target = ref(''),
    detail = ref<AdminCollectionDetail | null>(null)
  let listVersion = 0,
    detailVersion = 0
  watch(
    [keyword, state],
    () => {
      listVersion++
      loading.value = false
      items.value = []
      total.value = 0
      page.value = 1
    },
    { flush: 'sync' }
  )
  const events = useShareEvents(target, (before) =>
    FileService.getAdminShareEvents({ collection_id: target.value }, before)
  )
  const link = computed(() =>
    detail.value ? buildPickupWaitUrl(detail.value.code, detail.value.id) : ''
  )
  const canRevoke = computed(
    () => !!detail.value && ['uploading', 'ready', 'expired'].includes(detail.value.state)
  )
  const load = async (nextPage = page.value) => {
    const version = ++listVersion
    loading.value = true
    error.value = ''
    try {
      const response = await AdminCollectionService.list(nextPage, keyword.value, state.value)
      if (version !== listVersion) return
      if (!response.detail) throw new Error('Missing collection list')
      items.value = response.detail.items
      total.value = response.detail.total
      page.value = response.detail.page
    } catch {
      if (version === listVersion) error.value = t('operations.collections.loadFailed')
    } finally {
      if (version === listVersion) loading.value = false
    }
  }
  const open = async (id: string) => {
    if (revoking.value) return
    const version = ++detailVersion
    target.value = id
    detail.value = null
    detailError.value = ''
    detailLoading.value = true
    try {
      const response = await AdminCollectionService.detail(id)
      if (version !== detailVersion) return
      if (!response.detail) throw new Error('Missing collection detail')
      detail.value = response.detail
    } catch {
      if (version === detailVersion) detailError.value = t('operations.collections.loadFailed')
    } finally {
      if (version === detailVersion) detailLoading.value = false
    }
  }
  const close = () => {
    if (revoking.value) return
    detailVersion++
    target.value = ''
    detail.value = null
    detailLoading.value = false
  }
  const revoke = async () => {
    if (!detail.value || !canRevoke.value || revoking.value) return
    const { id, code, member_count: count } = detail.value
    if (!window.confirm(t('operations.collections.confirm', { code, count }))) return
    revoking.value = true
    try {
      const response = await AdminCollectionService.revoke(id)
      if (!response.detail) throw new Error('Missing revoke result')
      detail.value = response.detail
      alerts.showAlert(
        t(
          response.detail.cleanup_pending
            ? 'operations.collections.revokedPending'
            : 'operations.collections.revoked'
        ),
        response.detail.cleanup_pending ? 'warning' : 'success'
      )
      await load()
      onChanged()
    } catch {
      detailError.value = t('operations.collections.revokeFailed')
    } finally {
      revoking.value = false
    }
  }
  const copyLink = () =>
    copyToClipboard(link.value, {
      notify: (message, type) => alerts.showAlert(message, type),
      successMsg: t('operations.collections.copied'),
      errorMsg: t('operations.collections.copyFailed')
    })
  const date = (value: string | null) => (value ? new Date(value).toLocaleString() : '—')
  return {
    items,
    total,
    page,
    keyword,
    state,
    loading,
    error,
    detailError,
    detailLoading,
    revoking,
    target,
    detail,
    events,
    link,
    canRevoke,
    load,
    open,
    close,
    revoke,
    copyLink,
    date,
    formatSize: formatFileSize
  }
}
