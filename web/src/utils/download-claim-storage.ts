import { readStoredRecords, writeStoredRecords } from './record-storage'

export interface PendingDownloadClaim {
  publicationID?: string
  code: string
  capability: string
  createdAt: number
  expiresAt?: string
}

const MAX_CLAIMS = 64
export const newDownloadClaim = (code: string, publicationID?: string): PendingDownloadClaim => {
  if (!globalThis.crypto?.getRandomValues) throw new Error('当前浏览器无法生成安全领取凭证。')
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32))
  const secret = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  const createdAt = Date.now()
  return { code, capability: `c1.${createdAt}.${secret}`, createdAt, ...(publicationID ? { publicationID } : {}) }
}

export const claimDeadline = (claim: PendingDownloadClaim) =>
  // An initialization may arrive near the end of its 15-minute window and
  // then grant a 30-minute claim. Keep an unanswered credential for both.
  claim.expiresAt ? Date.parse(claim.expiresAt) : claim.createdAt + 45 * 60_000

export const readDownloadClaims = (scope: string): PendingDownloadClaim[] =>
  readStoredRecords<PendingDownloadClaim>(`filecodebox:claims:v1:${scope}`)
    .filter(
      (claim) =>
        claim &&
        typeof claim.code === 'string' &&
        claim.code.length > 0 &&
        claim.code.length <= 255 &&
        (claim.publicationID === undefined || /^[a-f0-9]{32}$/.test(claim.publicationID)) &&
        /^c1\.\d{13}\.[a-f0-9]{64}$/.test(claim.capability) &&
        Number.isFinite(claim.createdAt) &&
        claim.createdAt <= Date.now() + 5 * 60_000 &&
        claim.createdAt > Date.now() - 50 * 60_000 &&
        claimDeadline(claim) > Date.now()
    )
    .slice(-MAX_CLAIMS)

export const saveDownloadClaim = (scope: string, claim: PendingDownloadClaim) => {
  const claims = readDownloadClaims(scope).filter((item) => item.code !== claim.code || item.publicationID !== claim.publicationID)
  if (claims.length >= MAX_CLAIMS) return false
  return writeStoredRecords(`filecodebox:claims:v1:${scope}`, [...claims, claim])
}
