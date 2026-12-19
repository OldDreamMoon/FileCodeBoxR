import type { ReceivedFileRecord, SentFileRecord } from '@/types'
export type RecordKind = 'file' | 'text' | 'collection' | 'unknown'
export type RecordFilter = 'all' | RecordKind
type RecordItem = ReceivedFileRecord | SentFileRecord
export function recordKind(record: RecordItem): RecordKind {
  if ('collectionId' in record && record.collectionId) return 'collection'
  if (record.type === 'file' || record.type === 'text' || record.type === 'collection')
    return record.type
  if ('content' in record) return record.content !== null ? 'text' : 'file'
  return 'unknown'
}
export function filterLocalRecords<T extends RecordItem>(
  records: T[],
  query: string,
  type: RecordFilter
): T[] {
  const keyword = query.trim().toLocaleLowerCase()
  return records.filter(
    (record) =>
      (type === 'all' || recordKind(record) === type) &&
      (!keyword ||
        record.filename.toLocaleLowerCase().includes(keyword) ||
        ('retrieveCode' in record ? record.retrieveCode : record.code)
          .toLocaleLowerCase()
          .includes(keyword))
  )
}
