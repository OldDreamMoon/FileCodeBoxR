import { validDeliveryFilePolicy } from './delivery-file-policy'
import type { DeliveryBatchInput } from '@/types/delivery'
import { readStoredRecords, writeStoredRecords } from './record-storage'
import { newUploadCapability } from './upload-session-storage'

const storageKey = (scope: string) => `filecodebox:delivery-batch:v1:${scope}`
export const newDeliveryBatchKey = () => newUploadCapability().replace(/^v2\./, 'b1.')
export function readDeliveryBatchDraft(scope: string): DeliveryBatchInput | undefined {
  const values = readStoredRecords<DeliveryBatchInput>(storageKey(scope))
  const value = values[0]
  if (!value || !validDeliveryFilePolicy(value) || values.length !== 1 || !value || !/^b1\.\d{13}\.[a-f0-9]{64}$/.test(value.key) ||
    !Number.isSafeInteger(value.count) || value.count < 1 || value.count > 100 ||
    typeof value.remark !== 'string' || Array.from(value.remark).length > 240 ||
    typeof value.expires_at !== 'string' || value.expires_at.length > 40 || !Number.isFinite(Date.parse(value.expires_at)) || !Number.isSafeInteger(value.max_count) || value.max_count < 1 || value.max_count > 1000000000) return undefined
  return { key: value.key, count: value.count, remark: value.remark, expires_at: value.expires_at, max_count: value.max_count,
    ...(value.max_file_size !== undefined ? { max_file_size: value.max_file_size } : {}),
    ...(value.allowed_file_types !== undefined ? { allowed_file_types: [...value.allowed_file_types] } : {})
  }
}
export const writeDeliveryBatchDraft = (scope: string, value?: DeliveryBatchInput) =>
  writeStoredRecords(storageKey(scope), value ? [value] : [])
