import { computed, ref } from 'vue'
import { filterLocalRecords, type RecordFilter } from '@/utils/record-search'
import type { ReceivedFileRecord, SentFileRecord } from '@/types'
export function useRecordSearch<T extends ReceivedFileRecord | SentFileRecord>(records: () => T[]) {
  const query = ref(''),
    type = ref<RecordFilter>('all')
  return {
    query,
    type,
    filtered: computed(() => filterLocalRecords(records(), query.value, type.value))
  }
}
