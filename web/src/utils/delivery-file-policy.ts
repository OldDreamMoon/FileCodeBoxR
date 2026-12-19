import type { DeliveryAccess } from '@/types/delivery'

const rulePattern = /^(\*|\*\/\*|\.?[a-z0-9][a-z0-9._+-]*|[a-z0-9][a-z0-9!#$&^_.+-]*\/(\*|[a-z0-9][a-z0-9!#$&^_.+-]*))$/
export const validFileRuleList = (value: unknown, maximum = 64): value is string[] =>
  Array.isArray(value) && value.length <= maximum && value.every(rule => typeof rule === 'string' && rule.length <= 128 && rulePattern.test(rule.trim().toLowerCase()))
export function parseDeliveryFileRules(value: string): string[] {
  if (!value.trim()) return []
  const rules = value.trim().toLowerCase().split(/[,\s]+/)
  if (!validFileRuleList(rules)) throw new Error('DELIVERY_FILE_POLICY_INVALID')
  return [...new Set(rules.map(rule => rule.includes('/') || rule === '*' || rule.startsWith('.') ? rule : `.${rule}`))].sort()
}
export const validDeliveryFilePolicy = (value: { max_file_size?: unknown; allowed_file_types?: unknown; global_allowed_file_types?: unknown }) =>
  (value.max_file_size === undefined || (typeof value.max_file_size === 'number' && Number.isSafeInteger(value.max_file_size) && value.max_file_size >= 0)) &&
  (value.allowed_file_types === undefined || validFileRuleList(value.allowed_file_types)) &&
  (value.global_allowed_file_types === undefined || validFileRuleList(value.global_allowed_file_types, 1024))

export function effectiveFilePolicy(globalSize: number, globalTypes: string[], access?: DeliveryAccess) {
  return {
    maximum: access?.max_file_size === undefined ? globalSize : Math.min(globalSize, access.max_file_size),
    groups: [globalTypes, access?.global_allowed_file_types ?? [], access?.allowed_file_types ?? []]
  }
}

// Browser File.type can be empty. Cover the common declared MIME types; the
// server remains authoritative and also checks supported magic signatures.
const declaredMimes: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', json: 'application/json', html: 'text/html', xml: 'application/xml',
  zip: 'application/zip', gz: 'application/gzip', tgz: 'application/gzip', '7z': 'application/x-7z-compressed',
  mp3: 'audio/mpeg', mp4: 'video/mp4', m4a: 'audio/mp4', mov: 'video/quicktime',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
}
export function fileMatchesTypeRules(file: Pick<File, 'name' | 'type'>, rules: string[]) {
  if (!rules.length) return true
  const name = file.name.toLowerCase()
  const mime = file.type.toLowerCase().split(';')[0] || declaredMimes[name.split('.').pop() ?? ''] || ''
  return rules.some(value => {
    const rule = value.trim().toLowerCase()
    if (rule === '*' || rule === '*/*') return true
    if (rule.includes('/')) return rule.endsWith('/*') ? mime.startsWith(rule.slice(0, -1)) : mime === rule
    return name.endsWith(rule.startsWith('.') ? rule : `.${rule}`)
  })
}
