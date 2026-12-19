import { uploadPublicNote } from '@/utils/publication-metadata'
import { apiBaseURL } from './client'
import { CollectionService } from './collection'
import { uploadChunkedFile, ChunkUploadControl, detailOf, retryRequest, responseStatus } from './upload-strategy'
import { uploadPresignedFile } from './presign-strategy'
import {
  calculateCompleteFileHashWithChunks,
  canVerifyUploadChunks,
  type CompleteFileHashDigest
} from '@/utils/file-processing'
import { newUploadCapability, newManagementToken, uploadScope, forgetPendingUpload } from '@/utils/upload-session-storage'
import { readPendingCollections, savePendingCollection, forgetPendingCollection, type PendingCollection } from '@/utils/collection-storage'
import { deliveryKey } from '@/utils/delivery-storage'
import type { ApiResponse, CollectionStatus, FileUploadResponse, DeliveryBinding, UploadProgress, ChunkUploadPhase } from '@/types'

export const pendingCollections = () => readPendingCollections(uploadScope(apiBaseURL))
export const acknowledgeCollection = (record: PendingCollection) => {
  forgetPendingCollection(uploadScope(apiBaseURL), record.capability)
  record.members.forEach(member => forgetPendingUpload(uploadScope(apiBaseURL), member.capability))
}
export const collectionResult = (status: CollectionStatus): ApiResponse<FileUploadResponse> => ({ code: 200, detail: {
  code: status.code, name: `${status.members.length} files`, expired_at: status.expired_at, expired_count: -1,
  collection_id: status.id
} })

export async function uploadCollection(files: File[], options: {
  publicNote?: string;
  delivery?: DeliveryBinding; expireValue: number; expire_style: string; enable_chunk: boolean;
  control: ChunkUploadControl; onSession?: () => void; onNotice?: (message: string) => void;
  onProgress?: (progress: UploadProgress) => void; onPhase?: (phase: ChunkUploadPhase) => void
}): Promise<ApiResponse<FileUploadResponse>> {
  if (files.length < 2 || files.length > 50 || !['day', 'hour', 'minute'].includes(options.expire_style)) throw new Error('集合需要 2–50 个文件，且仅支持按时间保存。')
  const control = options.control
  const signal = control.signal
  const retrying = () => options.onPhase?.('retrying')
  const scope = uploadScope(apiBaseURL)
  options.onPhase?.('hashing')
  const fingerprints: string[] = []
  const chunkDigests: Array<CompleteFileHashDigest | undefined> = []
  for (const file of files) {
    if (signal.aborted) throw new Error('上传已暂停')
    if (canVerifyUploadChunks()) {
      const digest = await calculateCompleteFileHashWithChunks(file, signal)
      fingerprints.push(digest.fingerprint)
      chunkDigests.push(digest)
    } else {
      fingerprints.push('')
      chunkDigests.push(undefined)
    }
  }
  const matches = (record: PendingCollection) => deliveryKey(record.delivery) === deliveryKey(options.delivery) &&
    record.members.length === files.length && record.members.every((member, i) => member.fileName === files[i].name && member.fileSize === files[i].size && member.fingerprint !== '' && member.fingerprint === fingerprints[i])
  const sameSelection = control.collectionFiles === files
  if (control.collection && !matches(control.collection) && !sameSelection) {
    throw new Error('集合成员内容不同或无法可靠校验，请重新选择原文件；刷新恢复需要 HTTPS。')
  }
  const saved = control.collection ?? pendingCollections().reverse().find(matches)
  const publicNote = uploadPublicNote(options.publicNote, saved)
  const record: PendingCollection = saved ?? { publicNote, capability: newUploadCapability(), managementToken: newManagementToken(), delivery: options.delivery,
    createdAt: Date.now(), expireValue: options.expireValue, expireStyle: options.expire_style,
    members: files.map((file, i) => ({ kind: options.enable_chunk && file.size > 0 ? 'chunk' : 'presign', collectionID: 'pending',
      capability: newUploadCapability(), delivery: options.delivery, fileName: file.name, fileSize: file.size, fingerprint: fingerprints[i],
      requestedChunkSize: options.enable_chunk && file.size > 0 ? 5*1024*1024 : 0, createdAt: Date.now(), expireValue: options.expireValue, expireStyle: options.expire_style })) }
  control.collection = record
  control.collectionFiles = files
  const save = () => { if (!savePendingCollection(scope, record)) options.onNotice?.('浏览器无法保存集合凭证，刷新后可能无法恢复。'); options.onSession?.() }
  save()
  let status: CollectionStatus | undefined
  if (saved) {
    try {
      status = detailOf(await retryRequest(() => CollectionService.current(record, false, signal), signal, retrying))
    } catch (error) {
      if (responseStatus(error) !== 404) throw error
    }
  }
  if (!status) status = detailOf(await retryRequest(() => CollectionService.init(record, signal), signal, retrying))
  if (status.state === 'ready') return collectionResult(status)
  if (status.state !== 'uploading') throw new Error('集合已终止，请取消本地恢复记录后重新发送。')
  record.id = status.id; record.code = status.code; save()
  const total = files.reduce((sum, file) => sum+file.size, 0)
  let confirmed = 0
  for (let i = 0; i < files.length; i++) {
    if (signal.aborted) throw new Error('上传已暂停')
    const member = status.members[i]
    if (!member || member.position !== i || member.size !== files[i].size || !member.upload_id) throw new Error('集合清单不匹配')
    const child = record.members[i]
    child.uploadId = member.upload_id; child.collectionID = status.id; child.kind = member.kind
    // Both modes use the complete fingerprint for collections: ready members
    // are skipped, so sampling only the first/last chunks is insufficient.
    child.fingerprint = fingerprints[i]
    control.record = child; control.file = files[i]; save()
    if (member.state !== 'ready') {
      const digest = chunkDigests[i]
      const uploadOptions = {
        ...options,
        publicNote: '',
        collectionID: status.id,
        expireValue: record.expireValue,
        expire_style: record.expireStyle,
        precomputedFingerprint: fingerprints[i],
        precomputedChunkHashes: digest
          ? { chunkSize: digest.chunkSize, hashes: digest.chunkHashes }
          : undefined,
        onSession: () => { if (control.record) record.members[i] = control.record; save() },
        onProgress: (progress: UploadProgress) => options.onProgress?.({ loaded: confirmed+progress.loaded, total, percentage: total ? (confirmed+progress.loaded)/total*100 : 100 })
      }
      if (member.kind === 'chunk') await uploadChunkedFile(files[i], uploadOptions)
      else await uploadPresignedFile(files[i], uploadOptions)
    }
    confirmed += files[i].size
    forgetPendingUpload(scope, child.capability)
  }
  options.onPhase?.('verifying')
  const result = detailOf(await retryRequest(() => CollectionService.publish(record, signal), signal, retrying))
  return collectionResult(result)
}

export async function cancelCollection(record: PendingCollection) {
  let status: CollectionStatus
  try { status = detailOf(await retryRequest(() => CollectionService.current(record, true))) }
  catch (error) {
    status = detailOf(await retryRequest(() => CollectionService.current(record)))
    if (status.state === 'uploading') throw error
  }
  if (!['ready', 'cancelled', 'expired', 'failed', 'revoked'].includes(status.state)) throw new Error('取消结果尚未确认，已保留集合凭证。')
  if (status.state !== 'ready') {
    acknowledgeCollection(record)
  }
  return status
}
