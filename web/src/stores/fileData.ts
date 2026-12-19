import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { ReceivedFileRecord, SentFileRecord } from '@/types'
import { compareStoredRecords, readStoredRecords, writeStoredRecords } from '@/utils/record-storage'
import { compareSentRecords, MAX_SENT_RECORDS, previewRecordImport } from '@/utils/sent-record-backup'

const SENT_RECORDS_KEY = 'filecodebox:sent:v1'

export const useFileDataStore = defineStore('fileData', () => {
  const receiveData = ref<ReceivedFileRecord[]>([])
  const shareData = ref<SentFileRecord[]>(
    readStoredRecords<SentFileRecord>(SENT_RECORDS_KEY)
      .filter(
        (record) =>
          record && typeof record.retrieveCode === 'string' && typeof record.filename === 'string'
      )
      .slice(-MAX_SENT_RECORDS)
  )

  const addReceiveData = (record: ReceivedFileRecord) => {
    receiveData.value.push(record)
  }

  const removeReceiveData = (id: number) => {
    const index = receiveData.value.findIndex((record) => record.id === id)
    if (index !== -1) {
      receiveData.value.splice(index, 1)
    }
  }

  const deleteReceiveData = (index: number) => {
    if (index >= 0 && index < receiveData.value.length) {
      receiveData.value.splice(index, 1)
    }
  }

  const clearReceiveData = () => {
    receiveData.value = []
  }

  const addShareDataRecord = (record: SentFileRecord) => {
    shareData.value = shareData.value.filter((item) => compareSentRecords(item, record) !== 'duplicate')
    const ids = new Set(shareData.value.map(item => item.id))
    while (ids.has(record.id)) record.id = record.id >= Number.MAX_SAFE_INTEGER ? 1 : record.id + 1
    shareData.value.push(record)
    shareData.value = shareData.value.slice(-MAX_SENT_RECORDS)
    return writeStoredRecords(SENT_RECORDS_KEY, shareData.value)
  }

  const importShareRecords = (values: unknown[], scope: string) => {
    // Preview can outlive uploads, deletions or writes in another tab. Rebuild
    // against current memory and reject a changed disk snapshot before writing.
    const comparison = compareStoredRecords(SENT_RECORDS_KEY, shareData.value)
    if (comparison !== 'match') return comparison === 'changed' ? 'changed' as const : 'storage' as const
    const preview = previewRecordImport(values, shareData.value, scope)
    if (preview.overflow) return 'full' as const
    if (!preview.added) return 'empty' as const
    if (!writeStoredRecords(SENT_RECORDS_KEY, preview.merged)) return 'storage' as const
    shareData.value = preview.merged
    return 'imported' as const
  }

  const deleteShareData = (index: number) => {
    if (index >= 0 && index < shareData.value.length) {
      shareData.value.splice(index, 1)
      writeStoredRecords(SENT_RECORDS_KEY, shareData.value)
    }
  }

  const clearShareData = () => {
    shareData.value = []
    writeStoredRecords(SENT_RECORDS_KEY, shareData.value)
  }

  return {
    receiveData,
    shareData,
    addReceiveData,
    removeReceiveData,
    deleteReceiveData,
    clearReceiveData,
    addShareDataRecord,
    importShareRecords,
    deleteShareData,
    clearShareData
  }
})
