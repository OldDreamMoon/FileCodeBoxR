import { parseDeliveryFileRules } from '@/utils/delivery-file-policy'
import { useConfigStore } from '@/stores/configStore'
import { getStorageUnit } from '@/utils/convert'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { DeliveryService, apiBaseURL } from '@/services'
import { uploadScope } from '@/utils/upload-session-storage'
import { newDeliveryBatchKey, readDeliveryBatchDraft, writeDeliveryBatchDraft } from '@/utils/delivery-batch-storage'
import type { DeliveryBatchActionResult, DeliveryBatchInput } from '@/types/delivery'
import { useAlertStore } from '@/stores/alertStore'
import { copyToClipboard } from '@/utils/clipboard'
import { buildDeliveryUrl } from '@/utils/share-url'
import { deliveryErrorMessage } from '@/utils/delivery-errors'
import type { DeliveryCode } from '@/types'

const localDateTime = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

export function useDeliveryAdmin() {
  const { t } = useI18n()
  const alerts = useAlertStore()
  const configStore = useConfigStore()
  const globalFileLimit = computed(() => getStorageUnit(configStore.config.upload_size))
  const maxFileSizeMiB = ref(0)
  const fileTypes = ref('')
  const items = ref<DeliveryCode[]>([])
  const total = ref(0)
  const page = ref(1)
  const archived = ref(false)
  const loading = ref(false)
  const busy = ref(false)
  const loadError = ref('')
  const editing = ref<DeliveryCode>()
  const formOpen = ref(false)
  const remark = ref('')
  const expiresAt = ref('')
  const maxCount = ref(1)
  const shared = ref<DeliveryCode>()
  const shareCode = ref('')
  const shareLink = computed(() => (shareCode.value ? buildDeliveryUrl(shareCode.value) : ''))
  const formError = ref('')
  const keyword = ref('')
  const stateFilter = ref('')
  const selected = ref<number[]>([])
  const batchResults = ref<DeliveryBatchActionResult[]>([])
  const batchMode = ref(false)
  const batchCount = ref(10)
  const batchScope = uploadScope(apiBaseURL)
  const pendingBatch = ref<DeliveryBatchInput | undefined>(readDeliveryBatchDraft(batchScope))
  const createdBatch = ref<DeliveryCode[]>([])
  let listGeneration = 0
  watch([keyword, stateFilter, archived], () => { listGeneration++; loading.value = false; selected.value = []; batchResults.value = [] }, { flush: 'sync' })

  const load = async () => {
    const generation = ++listGeneration
    loading.value = true
    loadError.value = ''
    try {
      const result = (await DeliveryService.list(page.value, archived.value, keyword.value, stateFilter.value)).detail
      if (generation !== listGeneration) return
      if (!result) throw new Error(t('delivery.loadFailed'))
      items.value = result.items
      total.value = result.total
    } catch (cause) {
      if (generation === listGeneration) loadError.value = deliveryErrorMessage(cause, t, t('delivery.loadFailed'))
    } finally {
      if (generation === listGeneration) loading.value = false
    }
  }
  const openForm = (item?: DeliveryCode, batch = false) => {
    batchMode.value = batch
    const draft = batch ? pendingBatch.value : undefined
    editing.value = item
    remark.value = draft?.remark ?? item?.remark ?? ''
    expiresAt.value = localDateTime(
      draft ? new Date(draft.expires_at) : item ? new Date(item.expires_at) : new Date(Date.now() + 86_400_000)
    )
    maxCount.value = draft?.max_count ?? item?.max_count ?? 1
    batchCount.value = draft?.count ?? 10
    maxFileSizeMiB.value = (draft?.max_file_size ?? item?.max_file_size ?? 0) / 1048576
    fileTypes.value = (draft?.allowed_file_types ?? item?.allowed_file_types ?? []).join(', ')
    formError.value = ''
    formOpen.value = true
  }
  const share = async (item: DeliveryCode) => {
    if (busy.value) return
    busy.value = true
    try {
      const result = (await DeliveryService.secret(item.id)).detail
      if (!result?.code) throw new Error(t('delivery.shareFailed'))
      shareCode.value = result.code
      shared.value = item
    } catch (cause) {
      alerts.showAlert(deliveryErrorMessage(cause, t, t('delivery.shareFailed')), 'error')
    } finally {
      busy.value = false
    }
  }
  const save = async () => {
    if (busy.value) return
    busy.value = true
    formError.value = ''
    let created: DeliveryCode | undefined
    try {
      const maximum = Number(maxFileSizeMiB.value) * 1048576
      if (!pendingBatch.value || !batchMode.value) {
        if (!Number.isSafeInteger(maximum) || maximum < 0 || maximum > configStore.config.upload_size) throw new Error(t('delivery.errors.DELIVERY_FILE_POLICY_INVALID'))
      }
      let rules: string[]
      try { rules = parseDeliveryFileRules(fileTypes.value) } catch { throw new Error(t('delivery.errors.DELIVERY_FILE_POLICY_INVALID')) }
      const input = {
        max_file_size: maximum,
        allowed_file_types: rules,
        remark: remark.value,
        expires_at: new Date(expiresAt.value).toISOString(),
        max_count: Number(maxCount.value)
      }
      if (batchMode.value) {
        const draft = pendingBatch.value ?? { ...input, key: newDeliveryBatchKey(), count: Number(batchCount.value) }
        // Save before I/O, so a lost response or page reload retries the same
        // durable operation. Storage failure must not start a fresh batch.
        if (!writeDeliveryBatchDraft(batchScope, draft)) throw new Error(t('delivery.batchStorageFailed'))
        pendingBatch.value = draft
        const result = await DeliveryService.createBatch(draft)
        if (!result.detail) throw new Error(t('delivery.saveFailed'))
        createdBatch.value = result.detail.items
        if (writeDeliveryBatchDraft(batchScope)) pendingBatch.value = undefined
        formOpen.value = false
        alerts.showAlert(t('delivery.saved'), 'success')
        await load()
        return
      }
      const result = await (editing.value
        ? DeliveryService.update(editing.value.id, input)
        : DeliveryService.create(input))
      if (!result.detail) throw new Error(t('delivery.saveFailed'))
      if (!editing.value) created = result.detail
      formOpen.value = false
      alerts.showAlert(t('delivery.saved'), 'success')
      await load()
    } catch (cause) {
      formError.value = deliveryErrorMessage(cause, t, t('delivery.saveFailed'))
    } finally {
      busy.value = false
    }
    if (created) await share(created)
  }
  const act = async (item: DeliveryCode, action: 'enable' | 'disable' | 'reset' | 'archive') => {
    if (busy.value) return
    if (
      ['disable', 'reset', 'archive'].includes(action) &&
      !window.confirm(t(`delivery.confirm.${action}`))
    )
      return
    busy.value = true
    try {
      await DeliveryService.action(item.id, action)
      if (shared.value?.id === item.id) {
        shared.value = undefined
        shareCode.value = ''
      }
      alerts.showAlert(t('delivery.saved'), 'success')
      await load()
    } catch (cause) {
      alerts.showAlert(deliveryErrorMessage(cause, t, t('delivery.saveFailed')), 'error')
    } finally {
      busy.value = false
    }
  }
  const copy = (value: string) =>
    copyToClipboard(value, {
      successMsg: t('delivery.copied'),
      errorMsg: t('delivery.copyFailed'),
      notify: (message, type) => alerts.showAlert(message, type)
    })
  const closeShare = () => {
    shared.value = undefined
    shareCode.value = ''
  }
  const changePage = async (value: number) => {
    page.value = value
    await load()
  }
  const changeArchive = async () => {
    archived.value = !archived.value
    page.value = 1
    await load()
  }
  const search = async () => { page.value = 1; await load() }
  const toggleSelected = (id: number) => {
    if (busy.value) return
    selected.value = selected.value.includes(id) ? selected.value.filter(value => value !== id) : selected.value.length < 100 ? [...selected.value, id] : selected.value
  }
  const actBatch = async (action: 'disable' | 'archive') => {
    if (busy.value || !selected.value.length) return
    const ids = [...selected.value]
    if (!window.confirm(t('delivery.batchConfirm', { action: t(`delivery.${action}`), count: ids.length, ids: ids.join(', ') }))) return
    busy.value = true
    batchResults.value = []
    try {
      const result = await DeliveryService.batchAction(ids, action)
      if (!result.detail) throw new Error(t('delivery.saveFailed'))
      batchResults.value = result.detail.results
      const succeeded = new Set(batchResults.value.filter(item => item.success).map(item => item.id))
      selected.value = selected.value.filter(id => !succeeded.has(id))
      if (shared.value && ids.includes(shared.value.id)) closeShare()
      await load()
    } catch (cause) {
      alerts.showAlert(deliveryErrorMessage(cause, t, t('delivery.saveFailed')), 'error')
    } finally { busy.value = false }
  }
  const forgetBatch = () => {
    if (busy.value || !window.confirm(t('delivery.forgetBatchConfirm'))) return
    if (!writeDeliveryBatchDraft(batchScope)) { formError.value = t('delivery.batchStorageFailed'); return }
    pendingBatch.value = undefined
    openForm(undefined, true)
  }
  const formatDate = (value: string) => new Date(value).toLocaleString()
  return {
    maxFileSizeMiB, fileTypes, globalFileLimit,
    keyword, stateFilter, selected, batchResults, batchMode, batchCount, pendingBatch, createdBatch,
    search, toggleSelected, actBatch, forgetBatch,
    items,
    total,
    page,
    archived,
    loading,
    busy,
    loadError,
    editing,
    formOpen,
    remark,
    expiresAt,
    maxCount,
    shared,
    shareCode,
    shareLink,
    formError,
    load,
    openForm,
    share,
    save,
    act,
    copy,
    closeShare,
    changePage,
    changeArchive,
    formatDate
  }
}
