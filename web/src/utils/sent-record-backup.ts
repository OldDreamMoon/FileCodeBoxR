import type { SentFileRecord } from '@/types'
import { normalizeBasePath } from './deployment-url'

export const MAX_SENT_RECORDS = 200
export const MAX_BACKUP_BYTES = 2 * 1024 * 1024
const FORMAT = 'filecodebox-sent-records'
const ITERATIONS = 210000
const recordFields = [
  'id',
  'filename',
  'date',
  'size',
  'expiration',
  'retrieveCode',
  'type',
  'collectionId',
  'publicationId',
  'managementScope',
  'managementToken'
] as const
export type ImportOutcome =
  | 'importable'
  | 'duplicate'
  | 'conflict'
  | 'foreign'
  | 'unknownSite'
  | 'invalid'
export interface ImportRow {
  index: number
  filename: string
  outcome: ImportOutcome
}
export interface ImportPreview {
  rows: ImportRow[]
  merged: SentFileRecord[]
  added: number
  overflow: boolean
}
export class BackupError extends Error {
  constructor(readonly code: 'format' | 'size' | 'password' | 'crypto' | 'decrypt') {
    super(code)
  }
}
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const onlyKeys = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).every((key) => keys.includes(key))
const hasDisallowedControlChar = (value: string): boolean => {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code <= 0x08 || code === 0x0b || code === 0x0c || (code >= 0x0e && code <= 0x1f)) {
      return true
    }
  }
  return false
}
const boundedString = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length <= limit && !hasDisallowedControlChar(value)
export const validRecordScope = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 2048 || /[\\%\s?#]/.test(value)) return false
  try {
    const url = new URL(value)
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      value === `${url.origin}${normalizeBasePath(url.pathname)}`
    )
  } catch {
    return false
  }
}
const publicationPattern = /^[a-f0-9]{32}$/
// Explicit projection: no body, administrator token, delivery or upload secret,
// arbitrary URL or unknown property can become part of an exported record.
export function exportRecord(record: SentFileRecord): Record<string, unknown> {
  const result: Record<string, unknown> = { id: record.sourceId ?? record.id }
  for (const key of recordFields)
    if (key !== 'id' && record[key] !== undefined) result[key] = record[key]
  return result
}
export function parseBackupRecord(value: unknown): SentFileRecord | undefined {
  if (
    !object(value) ||
    !onlyKeys(value, recordFields) ||
    !Number.isSafeInteger(value.id) ||
    Number(value.id) <= 0 ||
    !boundedString(value.filename, 1024) ||
    !boundedString(value.date, 128) ||
    !boundedString(value.size, 64) ||
    !boundedString(value.expiration, 256) ||
    typeof value.retrieveCode !== 'string' ||
    !/^[a-zA-Z0-9]{5}$/.test(value.retrieveCode)
  )
    return
  if (value.type !== undefined && (typeof value.type !== 'string' || !['file', 'text', 'collection'].includes(value.type)))
    return
  if (value.managementScope !== undefined && !validRecordScope(value.managementScope)) return
  if (
    value.managementToken !== undefined &&
    (typeof value.managementToken !== 'string' || !/^m1\.[a-f0-9]{64}$/.test(value.managementToken))
  )
    return
  for (const key of ['collectionId', 'publicationId'])
    if (
      value[key] !== undefined &&
      (typeof value[key] !== 'string' || !publicationPattern.test(value[key] as string))
    )
      return
  if (
    (value.type === 'collection' && !value.collectionId) ||
    (value.collectionId && value.type !== undefined && value.type !== 'collection') ||
    (value.collectionId && value.publicationId && value.collectionId !== value.publicationId)
  )
    return
  return { ...value } as unknown as SentFileRecord
}
const fullRecordIdentity = (record: SentFileRecord) =>
  JSON.stringify(recordFields.map((key) => exportRecord(record)[key] ?? null))
export function compareSentRecords(
  a: SentFileRecord,
  b: SentFileRecord
): 'distinct' | 'duplicate' | 'conflict' {
  if (a.managementScope !== b.managementScope) return 'distinct'
  const aPublication = a.collectionId ?? a.publicationId
  const bPublication = b.collectionId ?? b.publicationId
  if (a.managementToken && a.managementToken === b.managementToken) {
    return Boolean(a.collectionId) !== Boolean(b.collectionId) ||
      (aPublication && bPublication && aPublication !== bPublication)
      ? 'conflict'
      : 'duplicate'
  }
  if (aPublication && aPublication === bPublication) {
    return a.managementToken !== b.managementToken ? 'conflict' : 'duplicate'
  }
  return fullRecordIdentity(a) === fullRecordIdentity(b) ? 'duplicate' : 'distinct'
}
export function previewRecordImport(
  values: unknown[],
  existing: SentFileRecord[],
  scope: string
): ImportPreview {
  const merged = [...existing]
  const rows: ImportRow[] = []
  const usedIds = new Set(existing.map((record) => record.id))
  let nextId = Math.max(
    Date.now(),
    ...existing.map((record) => record.id).filter(Number.isSafeInteger)
  )
  for (const [index, value] of values.entries()) {
    const record = parseBackupRecord(value)
    let outcome: ImportOutcome = 'invalid'
    if (record) {
      if (!record.managementScope) outcome = 'unknownSite'
      else if (record.managementScope !== scope) outcome = 'foreign'
      else {
        const comparisons = merged.map((item) => compareSentRecords(item, record))
        outcome = comparisons.includes('conflict')
          ? 'conflict'
          : comparisons.includes('duplicate')
            ? 'duplicate'
            : 'importable'
        if (outcome === 'importable') {
          let id = record.id
          while (usedIds.has(id)) {
            nextId = nextId >= Number.MAX_SAFE_INTEGER ? 1 : nextId + 1
            id = nextId
          }
          usedIds.add(id)
          merged.push({ ...record, id, ...(id !== record.id ? { sourceId: record.id } : {}) })
        }
      }
    }
    rows.push({ index, filename: record?.filename ?? '', outcome })
  }
  return {
    rows,
    merged,
    added: merged.length - existing.length,
    overflow: merged.length > MAX_SENT_RECORDS
  }
}

const encode = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
const decode = (value: unknown, exactLength?: number) => {
  if (
    typeof value !== 'string' ||
    value.length > MAX_BACKUP_BYTES ||
    value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)
  )
    throw new BackupError('format')
  const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
  if ((exactLength !== undefined && bytes.length !== exactLength) || encode(bytes) !== value)
    throw new BackupError('format')
  return bytes
}
const keyFor = async (password: string, salt: Uint8Array<ArrayBuffer>) => {
  if (!globalThis.crypto?.subtle) throw new BackupError('crypto')
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}
const aad = new TextEncoder().encode(`${FORMAT}:1:${ITERATIONS}`)
export async function encodeRecordBackup(
  records: SentFileRecord[],
  password: string | null
): Promise<string> {
  if (records.length > MAX_SENT_RECORDS) throw new BackupError('size')
  const values = records.map(exportRecord).filter((value) => Boolean(parseBackupRecord(value)))
  if (records.length > 0 && values.length === 0) throw new BackupError('format')
  const payload = { created_at: new Date().toISOString(), records: values }
  let envelope: Record<string, unknown>
  if (password === null) envelope = { format: FORMAT, version: 1, protection: 'none', payload }
  else {
    if (password.length < 12 || password.length > 128) throw new BackupError('password')
    if (!globalThis.crypto?.subtle) throw new BackupError('crypto')
    const salt = crypto.getRandomValues(new Uint8Array(16)),
      iv = crypto.getRandomValues(new Uint8Array(12))
    const key = await keyFor(password, salt)
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      key,
      new TextEncoder().encode(JSON.stringify(payload))
    )
    envelope = {
      format: FORMAT,
      version: 1,
      protection: 'aes-256-gcm',
      iterations: ITERATIONS,
      salt: encode(salt),
      iv: encode(iv),
      ciphertext: encode(new Uint8Array(ciphertext))
    }
  }
  const result = JSON.stringify(envelope)
  if (new TextEncoder().encode(result).length > MAX_BACKUP_BYTES) throw new BackupError('size')
  return result
}
export async function decodeRecordBackup(text: string, password = ''): Promise<unknown[]> {
  if (text.length > MAX_BACKUP_BYTES || new TextEncoder().encode(text).length > MAX_BACKUP_BYTES)
    throw new BackupError('size')
  let envelope: unknown
  try {
    envelope = JSON.parse(text)
  } catch {
    throw new BackupError('format')
  }
  if (!object(envelope) || envelope.format !== FORMAT || envelope.version !== 1)
    throw new BackupError('format')
  let payload: unknown
  if (
    envelope.protection === 'none' &&
    onlyKeys(envelope, ['format', 'version', 'protection', 'payload'])
  )
    payload = envelope.payload
  else if (
    envelope.protection === 'aes-256-gcm' &&
    onlyKeys(envelope, [
      'format',
      'version',
      'protection',
      'iterations',
      'salt',
      'iv',
      'ciphertext'
    ]) &&
    envelope.iterations === ITERATIONS
  ) {
    if (!password || password.length > 128) throw new BackupError('password')
    const salt = decode(envelope.salt, 16),
      iv = decode(envelope.iv, 12),
      ciphertext = decode(envelope.ciphertext)
    if (ciphertext.length < 16) throw new BackupError('format')
    const key = await keyFor(password, salt)
    try {
      const clear = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        key,
        ciphertext
      )
      payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(clear))
    } catch {
      throw new BackupError('decrypt')
    }
  } else throw new BackupError('format')
  if (
    !object(payload) ||
    !onlyKeys(payload, ['created_at', 'records']) ||
    typeof payload.created_at !== 'string' ||
    !Number.isFinite(Date.parse(payload.created_at)) ||
    !Array.isArray(payload.records)
  )
    throw new BackupError('format')
  if (payload.records.length > MAX_SENT_RECORDS) throw new BackupError('size')
  return payload.records
}
