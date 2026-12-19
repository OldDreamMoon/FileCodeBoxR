import { validPublicNote } from './publication-metadata'
import { readStoredRecords, writeStoredRecords } from './record-storage'
import { validDeliveryBinding } from './delivery-storage'
import type { DeliveryBinding } from '@/types/delivery'

export interface PendingChunkUpload {
  collectionID?: string
  kind?: 'chunk' | 'presign' | 'text'
  delivery?: DeliveryBinding
  reservedCode?: string
  publicationID?: string
  managementToken?: string
  publicNote?: string
  capability: string
  fileName: string
  fileSize: number
  fingerprint: string
  requestedChunkSize: number
  createdAt: number
  uploadId?: string
  idleExpiresAt?: string
  absoluteExpiresAt?: string
  expireValue?: number
  expireStyle?: string
}

const MAX_RECORDS = 20
const RETENTION = 10 * 24 * 60 * 60 * 1000

export const uploadScope = (apiBaseURL: string) => {
  const url = new URL(apiBaseURL || './', document.baseURI)
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}/`
}

export const newUploadCapability = () => {
  const bytes = new Uint8Array(32)
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('当前环境无法生成安全上传凭证，请使用支持安全随机数的浏览器。')
  }
  globalThis.crypto.getRandomValues(bytes)
  const secret = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `v2.${Date.now()}.${secret}`
}

export const newManagementToken = () => `m1.${newUploadCapability().split('.')[2]}`

export const readPendingUploads = (scope: string): PendingChunkUpload[] =>
  readStoredRecords<PendingChunkUpload>(`filecodebox:uploads:v2:${scope}`)
    .filter(
      (record) =>
        record && validPublicNote(record.publicNote) &&
        /^v2\.\d{13}\.[a-f0-9]{64}$/.test(record.capability) &&
        (record.managementToken === undefined || /^m1\.[a-f0-9]{64}$/.test(record.managementToken)) &&
        typeof record.fileName === 'string' &&
        typeof record.fingerprint === 'string' &&
        Number.isSafeInteger(record.fileSize) &&
        (record.kind === 'presign' ? record.fileSize >= 0 : record.fileSize > 0) &&
        validDeliveryBinding(record.delivery) &&
        (record.kind === undefined ||
          record.kind === 'chunk' ||
          record.kind === 'presign' ||
          record.kind === 'text') &&
        Number.isSafeInteger(record.requestedChunkSize) &&
        (record.kind === 'presign' || record.kind === 'text'
          ? record.requestedChunkSize === 0 &&
            Number.isSafeInteger(record.expireValue) &&
            record.expireValue! > 0 &&
            ['day', 'hour', 'minute', 'forever', 'count'].includes(record.expireStyle || '')
          : record.requestedChunkSize > 0) &&
        Number.isFinite(record.createdAt) &&
        record.createdAt > Date.now() - RETENTION
    )
    .slice(-MAX_RECORDS)

export const savePendingUpload = (scope: string, record: PendingChunkUpload) => {
  const records = readPendingUploads(scope).filter((item) => item.capability !== record.capability)
  if (records.length >= MAX_RECORDS) return false
  records.push(record)
  return writeStoredRecords(`filecodebox:uploads:v2:${scope}`, records.slice(-MAX_RECORDS))
}

export const forgetPendingUpload = (scope: string, capability: string) =>
  writeStoredRecords(
    `filecodebox:uploads:v2:${scope}`,
    readPendingUploads(scope).filter((record) => record.capability !== capability)
  )
