import { uploadPublicNote } from '@/utils/publication-metadata'
import { CollectionService } from './collection'
import { forgetPendingCollection, type PendingCollection } from '@/utils/collection-storage'
import { FileService } from './file'
import { PresignUploadService } from './presign-upload'
import { apiBaseURL } from './client'
import { isAxiosError } from 'axios'
import { deliveryKey } from '@/utils/delivery-storage'
import type { DeliveryBinding } from '@/types/delivery'
import type {
  ApiResponse,
  ChunkUploadInitResponse,
  ChunkUploadPhase,
  FileUploadResponse,
  PresignStatusResponse,
  UploadProgress
} from '@/types'
import {
  calculateChunkSHA256,
  calculateCompleteFileHash,
  calculateFileHash,
  canVerifyUploadChunks
} from '@/utils/file-processing'
import {
  forgetPendingUpload,
  newUploadCapability,
  newManagementToken,
  readPendingUploads,
  savePendingUpload,
  uploadScope,
  type PendingChunkUpload
} from '@/utils/upload-session-storage'

const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024
const MAX_CHUNK_SIZE = 8 * 1024 * 1024
const MAX_ATTEMPTS = 4

type ChunkedUploadOptions = {
  publicNote?: string
  collectionID?: string
  delivery?: DeliveryBinding
  expireValue: number
  expire_style: string
  control?: ChunkUploadControl
  precomputedFingerprint?: string
  precomputedChunkHashes?: { chunkSize: number; hashes: string[] }
  onHashCalculated?: (hash: string) => void
  onProgress?: (progress: UploadProgress) => void
  onPhase?: (phase: ChunkUploadPhase) => void
  onNotice?: (message: string) => void
  onSession?: () => void
  messages?: {
    initFailed?: string
    chunkFailed?: (index: number) => string
    completeFailed?: string
  }
}

type UploadFailure = {
  code?: string
  response?: { status?: number; data?: { error?: string }; headers?: Record<string, string> }
}
export const responseStatus = (error: unknown) => (error as UploadFailure)?.response?.status

const waitForRetry = (milliseconds: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('请求已中止'))
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('请求已中止'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, milliseconds)
    signal?.addEventListener('abort', onAbort, { once: true })
  })

export async function retryRequest<T>(
  request: () => Promise<T>,
  signal?: AbortSignal,
  retrying?: () => void
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw new Error('请求已中止')
    try {
      return await request()
    } catch (error) {
      const status = responseStatus(error)
      if (
        !isAxiosError(error) ||
        signal?.aborted ||
        error.code === 'ERR_CANCELED' ||
        attempt >= MAX_ATTEMPTS - 1 ||
        (status !== undefined && ![408, 429, 500, 502, 503, 504].includes(status))
      )
        throw error
      retrying?.()
      const retryAfter = Number((error as UploadFailure)?.response?.headers?.['retry-after'])
      const delay =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 60_000)
          : 500 * 2 ** attempt + Math.random() * 200
      await waitForRetry(delay, signal)
    }
  }
}

export const detailOf = <T>(response: ApiResponse<T>): T => {
  if (response.code !== 200 || !response.detail)
    throw new Error('服务端上传响应不完整，请稍后重试。')
  return response.detail
}

export class ChunkUploadControl {
  private abortController = new AbortController()
  collection?: PendingCollection
  collectionFiles?: File[]
  record?: PendingChunkUpload
  file?: File
  text?: string
  stopped: 'paused' | 'cancelled' | null = null
  get signal() {
    return this.abortController.signal
  }
  pause() {
    this.stopped = 'paused'
    this.abortController.abort()
  }
  resume() {
    this.stopped = null
    this.abortController = new AbortController()
  }

  acknowledge() {
    if (this.collection) {
      forgetPendingCollection(uploadScope(apiBaseURL), this.collection.capability)
      this.collection.members.forEach(member => forgetPendingUpload(uploadScope(apiBaseURL), member.capability))
      this.collection = undefined; this.collectionFiles = undefined
    }
    if (this.record) forgetPendingUpload(uploadScope(apiBaseURL), this.record.capability)
    this.record = undefined
    this.file = undefined
    this.text = undefined
  }

  async cancel(): Promise<{
    state: string
    cleanupPending?: boolean
    result?: FileUploadResponse
  }> {
    this.stopped = 'cancelled'
    this.abortController.abort()
    if (this.collection) {
      let state
      try { state = detailOf(await retryRequest(() => CollectionService.current(this.collection!, true))) }
      catch (error) { state = detailOf(await retryRequest(() => CollectionService.current(this.collection!))); if (state.state === 'uploading') throw error }
      if (!['ready', 'cancelled', 'expired', 'failed', 'revoked'].includes(state.state)) throw new Error('取消结果尚未确认，已保留集合凭证。')
      const result = state.state === 'ready' ? { code: state.code, name: `${state.members.length} files`, collection_id: state.id, expired_at: state.expired_at, expired_count: -1 } : undefined
      if (state.state !== 'ready') this.acknowledge()
      return { state: state.state, cleanupPending: state.cleanup_pending, result }
    }
    const record = this.record
    if (!record) return { state: 'cancelled', cleanupPending: false }
    const cancel = () =>
      record.kind === 'text'
        ? FileService.currentTextUpload(record.capability, true)
        : record.kind === 'presign'
          ? PresignUploadService.cancelUpload(record.capability, record.uploadId)
          : record.uploadId
            ? FileService.cancelChunkUpload(record.uploadId, record.capability)
            : FileService.cancelCurrentChunkUpload(record.capability)
    const lookup = () =>
      record.kind === 'text'
        ? FileService.currentTextUpload(record.capability)
        : record.kind === 'presign'
          ? PresignUploadService.getUploadStatus(record.capability, record.uploadId)
          : FileService.getChunkStatus(record.capability, record.uploadId)
    let status: ChunkUploadInitResponse | PresignStatusResponse
    try {
      status = detailOf(
        await retryRequest<ApiResponse<ChunkUploadInitResponse | PresignStatusResponse>>(cancel)
      )
    } catch (error) {
      // Query the durable outcome after response loss or a publication race.
      try {
        status = detailOf(
          await retryRequest<ApiResponse<ChunkUploadInitResponse | PresignStatusResponse>>(lookup)
        )
      } catch (lookupError) {
        if (responseStatus(lookupError) === 410) {
          this.acknowledge()
          return { state: 'expired' }
        }
        throw new Error('取消结果尚未确认，已保留续传凭证，请稍后重试取消。')
      }
      if (status.state === 'uploading' || status.state === 'verifying') throw error
    }
    if (
      status.protocol_version !== 2 ||
      !['ready', 'cancelled', 'expired', 'failed'].includes(status.state)
    ) {
      throw new Error('取消结果尚未确认，已保留续传凭证，请稍后重试取消。')
    }
    if (status.state !== 'ready') this.acknowledge()
    return {
      state: status.state,
      cleanupPending: status.cleanup_pending,
      result: status.state === 'ready' ? detailOf(completedResult(status)) : undefined
    }
  }
}

export const pendingChunkUploads = () => readPendingUploads(uploadScope(apiBaseURL)).filter(record => !record.collectionID)

export const completedResult = (
  status: Pick<
    ChunkUploadInitResponse,
    'code' | 'name' | 'upload_id' | 'expired_at' | 'expired_count' | 'publication_id'
  >
): ApiResponse<FileUploadResponse> => {
  if (!status.code || !status.name) throw new Error('上传结果不完整，请稍后重新查询。')
  return {
    code: 200,
    detail: {
      code: status.code,
      name: status.name,
      upload_id: status.upload_id,
      ...(status.publication_id ? { publication_id: status.publication_id } : {}),
      expired_at: status.expired_at,
      expired_count: status.expired_count
    }
  }
}

const validChunkPlan = (status: ChunkUploadInitResponse, file: File) => {
  const size = status.chunk_size
  if (
    status.protocol_version !== 2 ||
    !size ||
    !Number.isSafeInteger(size) ||
    size > MAX_CHUNK_SIZE ||
    size <= 0 ||
    !status.total_chunks ||
    status.total_chunks > 10000 ||
    status.total_chunks !== Math.ceil(file.size / size) ||
    status.file_size !== file.size ||
    ![1, 2, 4].includes(status.max_parallelism)
  ) {
    throw new Error('服务端分片参数不兼容，请刷新页面后重试。')
  }
  return size
}

export const uploadChunkedFile = async (
  file: File,
  options: ChunkedUploadOptions
): Promise<ApiResponse<FileUploadResponse>> => {
  const control = options.control ?? new ChunkUploadControl()
  const signal = control.signal
  const scope = uploadScope(apiBaseURL)
  const retrying = () => options.onPhase?.('retrying')
  const save = (record: PendingChunkUpload) => {
    control.record = record
    if (!savePendingUpload(scope, record)) {
      options.onNotice?.('浏览器无法保存续传凭证，本页内可以继续；刷新后可能无法恢复。')
    }
    options.onSession?.()
  }
  try {
    let fingerprint: string
    if (options.precomputedFingerprint !== undefined) {
      fingerprint = options.precomputedFingerprint
    } else {
      options.onPhase?.('hashing')
      fingerprint = options.collectionID
        ? (canVerifyUploadChunks() ? await calculateCompleteFileHash(file, signal) : '')
        : await calculateFileHash(file)
    }
    options.onHashCalculated?.(fingerprint)
    if (signal.aborted) throw new Error('上传已暂停')
    const matches = (record: PendingChunkUpload) =>
      record.collectionID === options.collectionID &&
      (record.kind === undefined || record.kind === 'chunk') &&
      deliveryKey(record.delivery) === deliveryKey(options.delivery) &&
      record.fileName === file.name &&
      record.fileSize === file.size &&
      (fingerprint ? record.fingerprint === fingerprint : control.file === file && record === control.record)
    const saved =
      control.record && matches(control.record)
        ? control.record
        : pendingChunkUploads().reverse().find(matches)
    const publicNote = uploadPublicNote(options.publicNote, saved)
    let record: PendingChunkUpload = saved ?? {
      publicNote,
      kind: 'chunk',
      delivery: options.delivery,
      capability: newUploadCapability(),
      managementToken: newManagementToken(),
      fileName: file.name,
      fileSize: file.size,
      fingerprint,
      requestedChunkSize: DEFAULT_CHUNK_SIZE,
      createdAt: Date.now()
    }
    // The capability is persisted before either lookup or initialization.
    save(record)
    let status: ChunkUploadInitResponse | undefined
    if (saved) {
      options.onPhase?.('resuming')
      try {
        status = detailOf(
          await retryRequest(
            () => FileService.getChunkStatus(record.capability, record.uploadId, signal),
            signal,
            retrying
          )
        )
      } catch (error) {
        if (responseStatus(error) !== 404 || record.uploadId) throw error
      }
    }
    if (!status) {
      status = detailOf(
        await retryRequest(
          () =>
            FileService.initChunkUpload(
              {
                public_note: record.publicNote ?? '',
                file_name: record.fileName,
                file_size: record.fileSize,
                chunk_size: record.requestedChunkSize,
                file_hash: record.fingerprint
              },
              record.capability,
              signal,
              record.delivery,
              record.managementToken
            ),
          signal,
          retrying
        )
      )
    }
    if (status.state === 'ready') {
      options.onNotice?.('已找回上次完成的上传结果。')
      return completedResult(status)
    }
    if (!['uploading', 'verifying'].includes(status.state)) {
      throw new Error('上次上传已结束。请点击取消移除本地恢复记录，再明确发起新的上传。')
    }
    let chunkSize = validChunkPlan(status, file)
    let mismatch = false
    if (status.confirmed_chunks.length > 0) {
      if (!canVerifyUploadChunks()) {
        throw new Error(
          '当前环境无法可靠校验已传分片，续传已停用。请使用 HTTPS 重选文件，或取消后重新上传。'
        )
      }
      options.onPhase?.('resuming')
      const seen = new Set<number>()
      for (const part of status.confirmed_chunks) {
        if (signal.aborted) throw new Error('上传已暂停')
        const start = part.index * chunkSize
        const expected = Math.min(chunkSize, file.size - start)
        if (
          !Number.isSafeInteger(part.index) ||
          part.index < 0 ||
          part.index >= status.total_chunks! ||
          seen.has(part.index) ||
          part.size !== expected ||
          !/^[a-f0-9]{64}$/.test(part.sha256)
        ) {
          throw new Error('服务端返回了无效的分片校验记录。')
        }
        seen.add(part.index)
        if ((await calculateChunkSHA256(file.slice(start, start + expected))) !== part.sha256) {
          mismatch = true
          break
        }
      }
    } else if (!canVerifyUploadChunks()) {
      options.onNotice?.('当前环境不支持可靠分片校验，可以上传；刷新后的续传需要 HTTPS。')
    }
    if (mismatch && options.collectionID) throw new Error('集合成员内容不同，请重新选择原文件，或取消整个集合后重建。')
    if (mismatch) {
      options.onNotice?.('所选文件与已传分片不同，原会话已保留，本次将新建上传。')
      record = {
        ...record,
        capability: newUploadCapability(),
      managementToken: newManagementToken(),
        uploadId: undefined,
        createdAt: Date.now(),
        requestedChunkSize: DEFAULT_CHUNK_SIZE,
        idleExpiresAt: undefined,
        absoluteExpiresAt: undefined
      }
      save(record)
      status = detailOf(
        await retryRequest(
          () =>
            FileService.initChunkUpload(
              {
                public_note: record.publicNote ?? '',
                file_name: record.fileName,
                file_size: record.fileSize,
                chunk_size: record.requestedChunkSize,
                file_hash: record.fingerprint
              },
              record.capability,
              signal,
              record.delivery,
              record.managementToken
            ),
          signal,
          retrying
        )
      )
      chunkSize = validChunkPlan(status, file)
    }
    record = {
      ...record,
      reservedCode: status.reserved_code,
      publicationID: status.publication_id,
      uploadId: status.upload_id,
      idleExpiresAt: status.idle_expires_at,
      absoluteExpiresAt: status.absolute_expires_at
    }
    save(record)
    const uploadId = status.upload_id
    const uploaded = new Set(status.confirmed_chunks.map((part) => part.index))
    let confirmedBytes = status.confirmed_chunks.reduce((total, part) => total + part.size, 0)
    const inFlight = new Map<number, number>()
    const progress = () => {
      const loaded =
        confirmedBytes + [...inFlight.values()].reduce((total, sent) => total + sent, 0)
      options.onProgress?.({
        loaded,
        total: file.size,
        percentage: Math.min(99, Math.floor((loaded * 100) / file.size))
      })
    }
    progress()
    const batch = new AbortController()
    const abortBatch = () => batch.abort()
    signal.addEventListener('abort', abortBatch, { once: true })
    if (signal.aborted) batch.abort()
    const sendPart = async (index: number) => {
      if (batch.signal.aborted) throw new Error('请求已中止')
      const start = index * chunkSize
      const part = file.slice(start, Math.min(start + chunkSize, file.size))
      const cachedHash =
        options.precomputedChunkHashes?.chunkSize === chunkSize
          ? options.precomputedChunkHashes.hashes[index]
          : undefined
      const expectedHash = canVerifyUploadChunks()
        ? (cachedHash ?? await calculateChunkSHA256(part))
        : undefined
      await retryRequest(
        async () => {
          options.onPhase?.('uploading')
          inFlight.set(index, 0)
          progress()
          const response = await FileService.uploadChunk(
            uploadId,
            index,
            part,
            record.capability,
            (event) => {
              if (batch.signal.aborted) return
              inFlight.set(index, Math.max(0, Math.min(part.size, event.loaded)))
              progress()
            },
            batch.signal,
            record.delivery
          )
          const partResult = detailOf(response)
          if (expectedHash && partResult.chunk_hash !== expectedHash) {
            throw new Error(options.messages?.chunkFailed?.(index) || '分片校验失败，已保留会话。')
          }
        },
        batch.signal,
        () => {
          inFlight.set(index, 0)
          progress()
          retrying()
        }
      )
      if (batch.signal.aborted) throw new Error('请求已中止')
      uploaded.add(index)
      confirmedBytes += part.size
      inFlight.delete(index)
      progress()
    }
    try {
      // The server validates magic in the first chunk. No worker starts before
      // that acknowledgment, including when a fresh plan replaces a mismatch.
      if (!uploaded.has(0)) await sendPart(0)
      let next = 1
      let failed = false
      let failure: unknown
      const worker = async () => {
        while (!batch.signal.aborted) {
          const index = next++
          if (index >= status.total_chunks!) return
          if (uploaded.has(index)) continue
          try {
            await sendPart(index)
          } catch (error) {
            if (!failed) {
              failed = true
              failure = error
              batch.abort()
            }
            return
          }
        }
      }
      await Promise.allSettled(Array.from({ length: status.max_parallelism }, worker))
      if (failed) throw failure
      if (signal.aborted) throw new Error('请求已中止')
    } finally {
      signal.removeEventListener('abort', abortBatch)
    }
    options.onPhase?.('verifying')
    try {
      const response = await retryRequest(
        () =>
          FileService.completeChunkUpload(
            uploadId,
            {
              public_note: record.publicNote ?? '',
              expire_value: options.expireValue,
              expire_style: options.expire_style
            },
            record.capability,
            signal,
            record.delivery
          ),
        signal,
        retrying
      )
      if (response.code !== 200) throw new Error(options.messages?.completeFailed || '完成上传失败')
      if (signal.aborted) throw new Error('上传已暂停')
      return { ...response, detail: { ...detailOf(response), upload_id: uploadId } }
    } catch (error) {
      if (signal.aborted) throw error
      const final = detailOf(
        await retryRequest(
          () => FileService.getChunkStatus(record.capability, uploadId, signal),
          signal
        )
      )
      if (final.state === 'ready') return completedResult(final)
      throw error
    }
  } catch (error) {
    if (signal.aborted) {
      options.onPhase?.(control.stopped || 'paused')
      const stopped = new Error(
        control.stopped === 'cancelled'
          ? '已停止发送，正在确认取消结果。'
          : '已暂停发送，已确认分片保留。'
      )
      Object.assign(stopped, { code: 'UPLOAD_STOPPED' })
      throw stopped
    }
    options.onPhase?.('error')
    throw error
  }
}
