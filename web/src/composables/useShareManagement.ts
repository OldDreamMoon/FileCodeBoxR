import { useI18n } from 'vue-i18n'
import { useShareEvents } from './useShareEvents'
import { localDeadlineInput, shareAdjustmentRequest } from '@/utils/share-adjustment'
import { computed, ref, watch, type Ref } from 'vue'
import { apiBaseURL, ShareManagementService } from '@/services'
import { uploadScope } from '@/utils/upload-session-storage'
import type { ManagedShare, SentFileRecord } from '@/types'

export function useShareManagement(record: Ref<SentFileRecord | null>) {
  const { t } = useI18n()
  const targetDeadline = ref('')
  const targetTotal = ref(0)
  const status = ref<ManagedShare | null>(null)
  const busy = ref(false)
  const error = ref('')
  const confirming = ref(false)
  const available = computed(() => Boolean(record.value?.managementToken && /^m1\.[a-f0-9]{64}$/.test(record.value.managementToken) &&
    (!record.value.collectionId || /^[a-f0-9]{32}$/.test(record.value.collectionId)) &&
    record.value.managementScope === uploadScope(apiBaseURL)))
  const events = useShareEvents(computed(() => available.value ? `${record.value!.collectionId ?? ''}:${record.value!.managementToken}` : ''),
    before => ShareManagementService.events(record.value!.managementToken!, Boolean(record.value!.collectionId), before))
  const setStatus = (value: ManagedShare | null) => {
    status.value = value
    targetDeadline.value = localDeadlineInput(value?.expired_at ?? null)
    targetTotal.value = value ? value.used_count + Math.max(0, value.expired_count) : 0
  }
  let generation = 0
  watch(record, () => { generation++; setStatus(null); error.value = ''; confirming.value = false; busy.value = false }, { flush: 'sync' })
  const refresh = async (revoke = false) => {
    if (!available.value || busy.value || (revoke && !status.value)) return
    const version = generation
    busy.value = true
    error.value = ''
    try {
      const result = await ShareManagementService.status(record.value!.managementToken!, revoke, Boolean(record.value!.collectionId))
      if (version === generation) {
        if (record.value?.collectionId && result.detail?.id !== record.value.collectionId) throw new Error('Collection identity mismatch')
        setStatus(result.detail ?? null); confirming.value = false
      }
    } catch {
      if (version === generation) error.value = t('history.backup.errors.authority')
    } finally { if (version === generation) busy.value = false }
  }
  const adjust = async () => {
    if (!available.value || busy.value || !status.value?.adjustment?.enabled || record.value?.collectionId) return
    const version = generation
    busy.value = true
    error.value = ''
    try {
      const request = shareAdjustmentRequest(status.value.adjustment.mode, targetDeadline.value, Number(targetTotal.value))
      const result = await ShareManagementService.adjust(record.value!.managementToken!, request)
      if (version === generation) setStatus(result.detail ?? null)
    } catch {
      if (version === generation) error.value = t('adjustment.failure')
    } finally { if (version === generation) busy.value = false }
  }
  const setTargetDeadline = (value: string) => {
    targetDeadline.value = value
  }
  const setTargetTotal = (value: number) => {
    targetTotal.value = value
  }
  const setConfirming = (value: boolean) => {
    confirming.value = value
  }
  return {
    status,
    busy,
    error,
    confirming,
    available,
    refresh,
    targetDeadline,
    targetTotal,
    setTargetDeadline,
    setTargetTotal,
    setConfirming,
    adjust,
    events
  }
}
