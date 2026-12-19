import { computed, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useFileDataStore } from '@/stores/fileData'
import { apiBaseURL } from '@/services'
import { uploadScope } from '@/utils/upload-session-storage'
import {
  BackupError,
  decodeRecordBackup,
  encodeRecordBackup,
  MAX_BACKUP_BYTES,
  previewRecordImport
} from '@/utils/sent-record-backup'
import { saveRecordBackup } from '@/utils/download-action'

export function useRecordBackup() {
  const { t } = useI18n(),
    store = useFileDataStore()
  const encrypted = ref(true),
    acknowledged = ref(false),
    password = ref(''),
    confirmation = ref(''),
    importPassword = ref('')
  const selectedFile = shallowRef<File | null>(null),
    decoded = shallowRef<unknown[] | null>(null)
  const fileInput = shallowRef<HTMLInputElement | null>(null)
  const busy = ref(false),
    error = ref(''),
    message = ref('')
  let generation = 0
  const scope = () => uploadScope(apiBaseURL)
  const preview = computed(() =>
    decoded.value ? previewRecordImport(decoded.value, store.shareData, scope()) : null
  )
  const records = computed(() => store.shareData)
  const managedCount = computed(
    () => store.shareData.filter((record) => !!record.managementToken).length
  )
  const fail = (cause: unknown) => {
    error.value = t(
      `history.backup.errors.${cause instanceof BackupError ? cause.code : 'operation'}`
    )
  }
  const exportBackup = async () => {
    if (busy.value || !acknowledged.value || !records.value.length) return
    error.value = ''
    message.value = ''
    if (encrypted.value && password.value !== confirmation.value) {
      error.value = t('history.backup.errors.confirmation')
      return
    }
    busy.value = true
    try {
      const data = await encodeRecordBackup(
        records.value.map((record) => ({ ...record })),
        encrypted.value ? password.value : null
      )
      await saveRecordBackup(data)
      password.value = ''
      confirmation.value = ''
      acknowledged.value = false
      message.value = t('history.backup.exported')
    } catch (cause) {
      fail(cause)
    } finally {
      busy.value = false
    }
  }
  const chooseFile = (event: Event) => {
    generation++
    decoded.value = null
    error.value = ''
    message.value = ''
    importPassword.value = ''
    selectedFile.value = (event.target as HTMLInputElement).files?.[0] ?? null
  }
  const inspectBackup = async () => {
    if (busy.value || !selectedFile.value) return
    const file = selectedFile.value,
      version = ++generation
    busy.value = true
    error.value = ''
    message.value = ''
    decoded.value = null
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new BackupError('size')
      const text = await file.text()
      const values = await decodeRecordBackup(text, importPassword.value)
      if (version === generation) {
        decoded.value = values
        importPassword.value = ''
      }
    } catch (cause) {
      if (version === generation) fail(cause)
    } finally {
      busy.value = false
    }
  }
  const restore = () => {
    if (busy.value || !decoded.value || !preview.value?.added || preview.value.overflow) return
    const result = store.importShareRecords(decoded.value, scope())
    if (result === 'imported') {
      message.value = t('history.backup.imported')
      error.value = ''
      decoded.value = null
      selectedFile.value = null
      // Keep the native selection in sync so choosing this file again emits change.
      if (fileInput.value) fileInput.value.value = ''
    } else error.value = t(`history.backup.errors.${result}`)
  }
  return {
    records,
    managedCount,
    encrypted,
    acknowledged,
    password,
    confirmation,
    importPassword,
    selectedFile,
    fileInput,
    preview,
    busy,
    error,
    message,
    exportBackup,
    chooseFile,
    inspectBackup,
    restore
  }
}
