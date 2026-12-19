import assert from 'node:assert/strict'
import { test } from 'node:test'
import { originalCrypto, mockMethod } from './browser-env'
import { AxiosError } from 'axios'
import { FileService } from '../src/services/file'
import { apiBaseURL } from '../src/services/client'
import { ChunkUploadControl, uploadChunkedFile } from '../src/services/upload-strategy'
import { calculateChunkSHA256, calculateFileHash } from '../src/utils/file-processing'
import {
  newUploadCapability,
  readPendingUploads,
  savePendingUpload,
  uploadScope
} from '../src/utils/upload-session-storage'
import type { ChunkUploadInitResponse } from '../src/types'

const file = () => new File(['abcdef'], 'resume.txt', { lastModified: 1234 })
const ok = <T>(detail: T) => ({ code: 200, detail })
const status = (extra: Partial<ChunkUploadInitResponse> = {}): ChunkUploadInitResponse => ({
  protocol_version: 2,
  upload_id: 'own-session',
  state: 'uploading',
  file_name: 'resume.txt',
  file_size: 6,
  chunk_size: 4,
  total_chunks: 2,
  max_parallelism: 1,
  uploaded_chunks: [],
  confirmed_chunks: [],
  progress: 0,
  idle_expires_at: '2030-01-01T00:00:00Z',
  absolute_expires_at: '2030-01-03T00:00:00Z',
  retain_until: '2030-01-10T00:00:00Z',
  cleanup_pending: false,
  ...extra
})
const scope = () => uploadScope(apiBaseURL)
const options = (control = new ChunkUploadControl()) => ({
  expireValue: 1,
  expire_style: 'day',
  control
})
const networkError = () => new AxiosError('simulated lost response', 'ERR_NETWORK')
const ready = () =>
  status({
    state: 'ready',
    code: 'ORIGINAL-CODE',
    name: 'resume.txt',
    expired_at: '2030-01-04T00:00:00Z',
    expired_count: -1
  })

async function savedUpload(uploadFile = file(), overrides: Record<string, unknown> = {}) {
  const record = {
    capability: newUploadCapability(),
    fileName: uploadFile.name,
    fileSize: uploadFile.size,
    fingerprint: await calculateFileHash(uploadFile),
    requestedChunkSize: 5 * 1024 * 1024,
    createdAt: Date.now(),
    uploadId: 'own-session',
    ...overrides
  }
  assert.equal(savePendingUpload(scope(), record), true)
  return record
}

function successfulWrites(indices: number[]) {
  mockMethod(FileService, 'uploadChunk', async (id, index, blob, credential) => {
    assert.equal(id, 'own-session')
    assert.match(credential, /^v2\.\d{13}\.[a-f0-9]{64}$/)
    assert.equal(await blob.text(), index === 0 ? 'abcd' : 'ef')
    indices.push(index)
    return ok({ chunk_hash: await calculateChunkSHA256(blob) })
  })
  mockMethod(FileService, 'completeChunkUpload', async () =>
    ok({ code: 'ORIGINAL-CODE', name: 'resume.txt' })
  )
}

test('initialization persists one capability before I/O and retries with the negotiated plan', async () => {
  const credentials: string[] = []
  const indices: number[] = []
  mockMethod(FileService, 'initChunkUpload', async (request, credential) => {
    assert.equal(readPendingUploads(scope())[0].capability, credential)
    assert.equal(request.chunk_size, 5 * 1024 * 1024)
    credentials.push(credential)
    if (credentials.length === 1) throw networkError()
    return ok(status())
  })
  successfulWrites(indices)
  const control = new ChunkUploadControl()
  const result = await uploadChunkedFile(file(), options(control))
  assert.equal(result.detail?.code, 'ORIGINAL-CODE')
  assert.equal(new Set(credentials).size, 1)
  assert.deepEqual(indices, [0, 1])
  assert.equal(
    readPendingUploads(scope()).length,
    1,
    'keep recovery until the UI has saved its result'
  )
  control.acknowledge()
  assert.equal(readPendingUploads(scope()).length, 0)
})

test('a lost completion response is recovered without reuploading or changing the original expiry', async () => {
  const indices: number[] = []
  mockMethod(FileService, 'initChunkUpload', async () => ok(status()))
  successfulWrites(indices)
  let completions = 0
  mockMethod(FileService, 'completeChunkUpload', async () => {
    completions++
    throw networkError()
  })
  mockMethod(FileService, 'getChunkStatus', async () => ok(ready()))
  const result = await uploadChunkedFile(file(), options())
  assert.equal(completions, 4)
  assert.deepEqual(indices, [0, 1])
  assert.equal(result.detail?.code, 'ORIGINAL-CODE')
  assert.equal(result.detail?.expired_at, ready().expired_at)
})

test('refresh recovery verifies each confirmed slice before skipping it', async () => {
  await savedUpload()
  const indices: number[] = []
  const hash = await calculateChunkSHA256(new Blob(['abcd']))
  mockMethod(FileService, 'getChunkStatus', async () =>
    ok(status({ confirmed_chunks: [{ index: 0, size: 4, sha256: hash }] }))
  )
  const init = mockMethod(FileService, 'initChunkUpload', () => {
    throw new Error('should not initialize')
  })
  successfulWrites(indices)
  await uploadChunkedFile(file(), options())
  assert.deepEqual(indices, [1])
  assert.equal(init.mock.callCount(), 0)
})

test('a fingerprint collision starts a separate session and preserves the previous capability', async () => {
  const previous = await savedUpload()
  const wrongHash = await calculateChunkSHA256(new Blob(['WXYZ']))
  mockMethod(FileService, 'getChunkStatus', async () =>
    ok(status({ confirmed_chunks: [{ index: 0, size: 4, sha256: wrongHash }] }))
  )
  let newCredential = ''
  mockMethod(FileService, 'initChunkUpload', async (_, credential) => {
    newCredential = credential
    return ok(status())
  })
  const indices: number[] = []
  successfulWrites(indices)
  await uploadChunkedFile(file(), options())
  assert.notEqual(newCredential, previous.capability)
  assert.deepEqual(indices, [0, 1])
  assert.equal(readPendingUploads(scope()).length, 2)
})

test('integrity errors are permanent and never enter the network retry loop', async () => {
  mockMethod(FileService, 'initChunkUpload', async () => ok(status({ max_parallelism: 4 })))
  const write = mockMethod(FileService, 'uploadChunk', async () =>
    ok({ chunk_hash: '0'.repeat(64) })
  )
  const complete = mockMethod(FileService, 'completeChunkUpload', () => {
    throw new Error('must not publish')
  })
  await assert.rejects(uploadChunkedFile(file(), options()), /校验失败/)
  assert.equal(write.mock.callCount(), 1)
  assert.equal(complete.mock.callCount(), 0)
})

test('policy failures do not retry initialization', async () => {
  const denied = new AxiosError('policy denied', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 403,
    data: { error: 'UPLOAD_POLICY_DENIED' },
    headers: {}
  } as never)
  const init = mockMethod(FileService, 'initChunkUpload', async () => {
    throw denied
  })
  await assert.rejects(uploadChunkedFile(file(), options()), /policy denied/)
  assert.equal(init.mock.callCount(), 1)
})

test('pause aborts the active request and continuation checks server progress', async () => {
  const control = new ChunkUploadControl()
  mockMethod(FileService, 'initChunkUpload', async () => ok(status()))
  mockMethod(
    FileService,
    'uploadChunk',
    async (_id, _index, _blob, _credential, _progress, signal) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new AxiosError('paused', 'ERR_CANCELED')), {
          once: true
        })
        control.pause()
      })
  )
  await assert.rejects(uploadChunkedFile(file(), options(control)), { code: 'UPLOAD_STOPPED' })
  assert.equal(readPendingUploads(scope()).length, 1)
  const hash = await calculateChunkSHA256(new Blob(['abcd']))
  mockMethod(FileService, 'getChunkStatus', async () =>
    ok(status({ confirmed_chunks: [{ index: 0, size: 4, sha256: hash }] }))
  )
  const indices: number[] = []
  successfulWrites(indices)
  control.resume()
  await uploadChunkedFile(file(), options(control))
  assert.deepEqual(indices, [1])
})

test('cancel resolves a publication race and keeps the completed result recoverable', async () => {
  const record = await savedUpload()
  const control = new ChunkUploadControl()
  control.record = record
  mockMethod(FileService, 'getChunkStatus', async () => ok(ready()))
  mockMethod(FileService, 'cancelChunkUpload', async () => {
    throw new Error('publication won')
  })
  const result = await control.cancel()
  assert.equal(result.state, 'ready')
  assert.equal(result.result?.code, 'ORIGINAL-CODE')
  assert.equal(readPendingUploads(scope()).length, 1)
})

test('expired sessions require an explicit new upload', async () => {
  await savedUpload()
  mockMethod(FileService, 'getChunkStatus', async () => ok(status({ state: 'expired' })))
  const init = mockMethod(FileService, 'initChunkUpload', () => {
    throw new Error('must not silently restart')
  })
  await assert.rejects(uploadChunkedFile(file(), options()), /上次上传已结束/)
  assert.equal(init.mock.callCount(), 0)
})

test('cancellation without an initialization reply creates a durable server cancellation', async () => {
  const record = await savedUpload(file(), { uploadId: undefined })
  const control = new ChunkUploadControl()
  control.record = record
  const cancel = mockMethod(FileService, 'cancelCurrentChunkUpload', async (capability) => {
    assert.equal(capability, record.capability)
    return ok(status({ state: 'cancelled' }))
  })
  const result = await control.cancel()
  assert.equal(result.state, 'cancelled')
  assert.equal(cancel.mock.callCount(), 1)
  assert.equal(readPendingUploads(scope()).length, 0)
})

test('resume is disabled without reliable hashing and credentials are isolated by API prefix', async () => {
  Object.defineProperty(globalThis, 'crypto', {
    value: { getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto) },
    configurable: true
  })
  window.isSecureContext = false
  await savedUpload()
  mockMethod(FileService, 'getChunkStatus', async () =>
    ok(status({ confirmed_chunks: [{ index: 0, size: 4, sha256: 'f'.repeat(64) }] }))
  )
  const write = mockMethod(FileService, 'uploadChunk', () => {
    throw new Error('unverifiable resume')
  })
  await assert.rejects(uploadChunkedFile(file(), options()), /无法可靠校验/)
  assert.equal(write.mock.callCount(), 0)
  assert.equal(readPendingUploads(uploadScope('https://upload.test/another/')).length, 0)
  assert.equal(readPendingUploads(uploadScope('https://another.test/box/')).length, 0)
})

test('the recovery list is bounded without evicting an existing unfinished upload', async () => {
  const first = await savedUpload()
  for (let i = 1; i < 20; i++) await savedUpload()
  assert.equal(savePendingUpload(scope(), { ...first, capability: newUploadCapability() }), false)
  assert.equal(readPendingUploads(scope()).length, 20)
  assert.equal(readPendingUploads(scope())[0].capability, first.capability)
})

test('in-page recovery retains the capability when browser storage is unavailable', async () => {
  const control = new ChunkUploadControl()
  mockMethod(localStorage, 'setItem', () => {
    throw new Error('storage denied')
  })
  mockMethod(FileService, 'initChunkUpload', async () => ok(status()))
  successfulWrites([])
  await uploadChunkedFile(file(), options(control))
  const credential = control.record?.capability
  assert.ok(credential)
  mockMethod(FileService, 'getChunkStatus', async (token) => {
    assert.equal(token, credential)
    return ok(ready())
  })
  control.resume()
  const result = await uploadChunkedFile(file(), options(control))
  assert.equal(result.detail?.code, 'ORIGINAL-CODE')
})

const parallelFile = () => new File(['abcdefghijklmnopqrstuvwx12345678'], 'parallel.txt')
const parallelPlan = (parallelism: number) => status({
  file_name: 'parallel.txt', file_size: 32, chunk_size: 4, total_chunks: 8,
  max_parallelism: parallelism
})
const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))

for (const parallelism of [1, 2, 4]) {
  test(`chunk workers use negotiated ${parallelism}-way concurrency after the first acknowledgment`, async () => {
    mockMethod(FileService, 'initChunkUpload', async () => ok(parallelPlan(parallelism)))
    let firstConfirmed = false
    let active = 0
    let peak = 0
    const confirmed: number[] = []
    const progress: number[] = []
    mockMethod(FileService, 'uploadChunk', async (_id, index, blob, _token, report) => {
      if (index !== 0) assert.equal(firstConfirmed, true)
      active++
      peak = Math.max(peak, active)
      report?.({ loaded: 2 } as never)
      await sleep(index === 0 ? 1 : (8 - index) * 5)
      report?.({ loaded: 4 } as never)
      const chunk_hash = await calculateChunkSHA256(blob)
      active--
      confirmed.push(index)
      if (index === 0) firstConfirmed = true
      return ok({ chunk_hash })
    })
    mockMethod(FileService, 'completeChunkUpload', async () => {
      assert.equal(active, 0)
      assert.equal(new Set(confirmed).size, 8)
      return ok({ code: 'PARALLEL', name: 'parallel.txt' })
    })
    await uploadChunkedFile(parallelFile(), {
      ...options(), onProgress: (event) => progress.push(event.loaded)
    })
    assert.equal(peak, parallelism)
    assert.equal(confirmed[0], 0)
    assert.equal(progress.at(-1), 32)
    assert.ok(progress.every((loaded) => loaded >= 0 && loaded <= 32))
    assert.ok(progress.every((loaded, index) => index === 0 || loaded >= progress[index - 1]))
    if (parallelism > 1) assert.notDeepEqual(confirmed, [0, 1, 2, 3, 4, 5, 6, 7])
  })
}

test('a chunk retry resets only its in-flight progress and never counts the same bytes twice', async () => {
  mockMethod(FileService, 'initChunkUpload', async () => ok(parallelPlan(2)))
  const attempts = new Map<number, number>()
  const progress: number[] = []
  mockMethod(FileService, 'uploadChunk', async (_id, index, blob, _token, report) => {
    const attempt = (attempts.get(index) ?? 0) + 1
    attempts.set(index, attempt)
    report?.({ loaded: 4 } as never)
    if (index === 1 && attempt === 1) throw networkError()
    return ok({ chunk_hash: await calculateChunkSHA256(blob) })
  })
  mockMethod(FileService, 'completeChunkUpload', async () => ok({ code: 'RETRIED', name: 'parallel.txt' }))
  await uploadChunkedFile(parallelFile(), {
    ...options(), onProgress: (event) => progress.push(event.loaded)
  })
  assert.equal(attempts.get(1), 2)
  assert.equal(attempts.size, 8)
  assert.equal(progress.at(-1), 32)
  assert.ok(progress.every((loaded) => loaded <= 32))
  assert.ok(progress.some((loaded, index) => index > 0 && loaded < progress[index - 1]))
})

test('the first permanent worker error stops dispatch and aborts siblings without reporting pause', async () => {
  mockMethod(FileService, 'initChunkUpload', async () => ok(parallelPlan(4)))
  const entered: number[] = []
  const aborted: number[] = []
  const phases: string[] = []
  let release!: () => void
  const waveEntered = new Promise<void>((resolve) => { release = resolve })
  const denied = new AxiosError('parallel policy denied', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 403, data: {}, headers: {}
  } as never)
  mockMethod(FileService, 'uploadChunk', async (_id, index, blob, _token, _report, signal) => {
    if (index === 0) return ok({ chunk_hash: await calculateChunkSHA256(blob) })
    entered.push(index)
    if (entered.length === 4) release()
    if (index === 2) { await waveEntered; throw denied }
    return new Promise((_, reject) => signal.addEventListener('abort', () => {
      aborted.push(index)
      reject(new AxiosError('sibling aborted', 'ERR_CANCELED'))
    }, { once: true }))
  })
  const complete = mockMethod(FileService, 'completeChunkUpload', () => { throw new Error('must not complete') })
  const control = new ChunkUploadControl()
  await assert.rejects(uploadChunkedFile(parallelFile(), {
    ...options(control), onPhase: (phase) => phases.push(phase)
  }), (error) => error === denied)
  assert.deepEqual([...entered].sort(), [1, 2, 3, 4])
  assert.deepEqual([...aborted].sort(), [1, 3, 4])
  assert.equal(complete.mock.callCount(), 0)
  assert.equal(control.stopped, null)
  assert.equal(phases.at(-1), 'error')
  assert.equal(readPendingUploads(scope()).length, 1)
})

for (const action of ['pause', 'cancel'] as const) {
  test(`${action} aborts every concurrent request before the upload promise settles`, async () => {
    mockMethod(FileService, 'initChunkUpload', async () => ok(parallelPlan(4)))
    mockMethod(FileService, 'cancelChunkUpload', async () => ok(status({ state: 'cancelled' })))
    const control = new ChunkUploadControl()
    let active = 0
    let entered = 0
    let cancellation: ReturnType<ChunkUploadControl['cancel']> | undefined
    mockMethod(FileService, 'uploadChunk', async (_id, index, blob, _token, _report, signal) => {
      if (index === 0) return ok({ chunk_hash: await calculateChunkSHA256(blob) })
      return new Promise((_, reject) => {
        active++
        entered++
        signal.addEventListener('abort', () => {
          active--
          reject(new AxiosError('stopped', 'ERR_CANCELED'))
        }, { once: true })
        if (entered === 4) {
          if (action === 'pause') control.pause()
          else cancellation = control.cancel()
        }
      })
    })
    await assert.rejects(uploadChunkedFile(parallelFile(), options(control)), { code: 'UPLOAD_STOPPED' })
    if (cancellation) await cancellation
    assert.equal(entered, 4)
    assert.equal(active, 0)
    assert.equal(readPendingUploads(scope()).length, action === 'pause' ? 1 : 0)
  })
}

test('unsupported parallelism is rejected before any file bytes are sent', async () => {
  mockMethod(FileService, 'initChunkUpload', async () => ok(parallelPlan(3)))
  const write = mockMethod(FileService, 'uploadChunk', () => { throw new Error('must not send') })
  await assert.rejects(uploadChunkedFile(parallelFile(), options()), /分片参数不兼容/)
  assert.equal(write.mock.callCount(), 0)
})
