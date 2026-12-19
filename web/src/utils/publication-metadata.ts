import type { FileChecksum } from '@/types/file'

export const MAX_PUBLIC_NOTE_CHARACTERS = 1000
export const normalizePublicNote = (value: string) => value.replace(/\r\n?/g, '\n')
export const publicNoteLength = (value: string) => [...normalizePublicNote(value)].length
export const validPublicNote = (value: unknown) => value === undefined || (
  typeof value === 'string' && publicNoteLength(value) <= MAX_PUBLIC_NOTE_CHARACTERS &&
  [...value].every(char => !/^[\uD800-\uDFFF]$/.test(char))
)

export function uploadPublicNote(value = '', saved?: { publicNote?: string }): string {
  if (!validPublicNote(value)) throw Object.assign(new Error('Invalid public note'), { code: 'PUBLIC_NOTE_INVALID' })
  const note = normalizePublicNote(value)
  if (saved && note !== normalizePublicNote(saved.publicNote ?? '')) {
    throw Object.assign(new Error('Restore the original public note or cancel the pending upload'), { code: 'PUBLIC_NOTE_CONFLICT' })
  }
  return note
}

export function trustedChecksum(value: unknown): FileChecksum | null {
  const checksum = value as Partial<FileChecksum> | null | undefined
  return checksum?.algorithm === 'SHA-256' && typeof checksum.value === 'string' && /^[a-f0-9]{64}$/.test(checksum.value)
    ? { algorithm: 'SHA-256', value: checksum.value } : null
}
