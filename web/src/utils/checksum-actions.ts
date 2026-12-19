import { copyToClipboard } from './clipboard'
import { trustedChecksum } from './publication-metadata'

export function copyFileChecksum(value: unknown, options: Parameters<typeof copyToClipboard>[1] = {}) {
  const checksum = trustedChecksum(value)
  return checksum ? copyToClipboard(checksum.value, options) : Promise.resolve(false)
}
