import { validPublicNote } from './publication-metadata'
import { readStoredRecords, writeStoredRecords } from './record-storage'
import type { PendingChunkUpload } from './upload-session-storage'
import type { DeliveryBinding } from '@/types'
import { validDeliveryBinding } from './delivery-storage'

export interface PendingCollection {
  publicNote?: string
  capability: string
  managementToken: string
  delivery?: DeliveryBinding
  createdAt: number
  expireValue: number
  expireStyle: string
  id?: string
  code?: string
  members: PendingChunkUpload[]
}
export const readPendingCollections = (scope: string): PendingCollection[] =>
  readStoredRecords<PendingCollection>(`filecodebox:collections:v1:${scope}`).filter(record =>
    record && validPublicNote(record.publicNote) && /^v2\.\d{13}\.[a-f0-9]{64}$/.test(record.capability) &&
    /^m1\.[a-f0-9]{64}$/.test(record.managementToken) && validDeliveryBinding(record.delivery) &&
    record.createdAt > Date.now() - 10 * 86400_000 && Array.isArray(record.members) &&
    record.members.length >= 2 && record.members.length <= 50 && record.members.every(member =>
      member && /^v2\.\d{13}\.[a-f0-9]{64}$/.test(member.capability) && typeof member.fileName === 'string' &&
      typeof member.fingerprint === 'string' && Number.isSafeInteger(member.fileSize) && member.fileSize >= 0)
  ).slice(-10)
export const savePendingCollection = (scope: string, record: PendingCollection) => {
  const records = readPendingCollections(scope).filter(item => item.capability !== record.capability)
  if (records.length >= 10) return false
  return writeStoredRecords(`filecodebox:collections:v1:${scope}`, [...records, record])
}
export const forgetPendingCollection = (scope: string, capability: string) =>
  writeStoredRecords(`filecodebox:collections:v1:${scope}`, readPendingCollections(scope).filter(item => item.capability !== capability))
