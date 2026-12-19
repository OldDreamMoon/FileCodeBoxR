import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AxiosError } from 'axios'
import { originalCrypto, mockMethod } from './browser-env'
import api, { apiBaseURL, capabilityApiClient } from '../src/services/client'
import { PresignUploadService as service } from '../src/services/presign-upload'
import { uploadPresignedFile } from '../src/services/presign-strategy'
import { ChunkUploadControl } from '../src/services/upload-strategy'
import { FileService } from '../src/services/file'
import { useSendSubmit } from '../src/composables/useSendSubmit'
import { calculateCompleteFileHash } from '../src/utils/file-processing'
import {
  readPendingUploads,
  uploadScope,
  savePendingUpload,
  newUploadCapability
} from '../src/utils/upload-session-storage'
import type { PresignStatusResponse } from '../src/types'

const file = () => new File(['abcdef'], 'resume.txt', { lastModified: 1234 })
const scope = () => uploadScope(apiBaseURL)
const ok = <T>(detail: T) => ({ code: 200, detail })
const status = (extra: Partial<PresignStatusResponse> = {}): PresignStatusResponse => ({
  protocol_version: 2,
  upload_id: 'presign-session',
  state: 'uploading',
  file_name: 'resume.txt',
  file_size: 6,
  mode: 'proxy',
  direct_upload_supported: false,
  upload_url: 'https://untrusted.example/upload',
  expires_in: 900,
  created_at: '2030-01-01T00:00:00Z',
  expires_at: '2030-01-01T00:15:00Z',
  idle_expires_at: '2030-01-01T00:15:00Z',
  absolute_expires_at: '2030-01-01T00:15:00Z',
  retain_until: '2030-01-08T00:15:00Z',
  is_expired: false,
  cleanup_pending: false,
  ...extra
})
const ready = () =>
  status({
    state: 'ready',
    code: 'ORIGINAL-CODE',
    name: 'resume.txt',
    expired_at: '2030-01-02T00:00:00Z',
    expired_count: -1
  })
const options = (control = new ChunkUploadControl()) => ({
  expireValue: 1,
  expire_style: 'day',
  control
})
const lost = () => new AxiosError('simulated response loss', 'ERR_NETWORK')
const denied = () =>
  new AxiosError('policy denied', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 403,
    data: { error: 'UPLOAD_POLICY_DENIED' },
    headers: {}
  } as never)

test('presign init persists one capability and original parameters before every attempt', async () => {
  const tokens: string[] = []
  mockMethod(service, 'initUpload', async (request, token) => {
    assert.equal(readPendingUploads(scope())[0].capability, token)
    assert.deepEqual(request, {
      public_note: '',
      file_name: 'resume.txt',
      file_size: 6,
      expire_value: 1,
      expire_style: 'day'
    })
    tokens.push(token)
    if (tokens.length === 1) throw lost()
    return ok(status())
  })
  mockMethod(service, 'proxyUpload', async (_id, body, token) => {
    assert.equal(token, tokens[0])
    assert.equal(await body.text(), 'abcdef')
    return ok(ready())
  })
  const control = new ChunkUploadControl()
  const result = await uploadPresignedFile(file(), options(control))
  assert.equal(new Set(tokens).size, 1)
  assert.equal(result.detail?.expired_at, ready().expired_at)
  assert.equal(readPendingUploads(scope()).length, 1)
  control.acknowledge()
  assert.equal(readPendingUploads(scope()).length, 0)
})

test('presign lost body response queries ready before resending any bytes', async () => {
  mockMethod(service, 'initUpload', async () => ok(status()))
  const put = mockMethod(service, 'proxyUpload', async () => {
    throw lost()
  })
  const query = mockMethod(service, 'getUploadStatus', async () => ok(ready()))
  const result = await uploadPresignedFile(file(), options())
  assert.equal(result.detail?.code, 'ORIGINAL-CODE')
  assert.equal(put.mock.callCount(), 1)
  assert.equal(query.mock.callCount(), 1)
})

test('presign refresh uses the saved capability and does not change expiry settings', async () => {
  mockMethod(service, 'initUpload', async () => ok(status()))
  mockMethod(service, 'proxyUpload', async () => ok(ready()))
  await uploadPresignedFile(file(), options())
  const previous = readPendingUploads(scope())[0]
  const init = mockMethod(service, 'initUpload', async () => {
    throw new Error('must not initialize')
  })
  const put = mockMethod(service, 'proxyUpload', async () => {
    throw new Error('must not resend')
  })
  mockMethod(service, 'getUploadStatus', async (token) => {
    assert.equal(token, previous.capability)
    return ok(ready())
  })
  const result = await uploadPresignedFile(file(), { ...options(), expireValue: 7 })
  assert.equal(result.detail?.expired_at, ready().expired_at)
  assert.equal(readPendingUploads(scope())[0].expireValue, 1)
  assert.equal(init.mock.callCount() + put.mock.callCount(), 0)
})

test('full fingerprint detects a changed middle while reading at most 5 MiB at a time', async () => {
  const pad = new Uint8Array(5 * 1024 * 1024)
  const first = new File([pad, 'A', pad], 'large.bin')
  const second = new File([pad, 'B', pad], 'large.bin')
  mockMethod(first, 'arrayBuffer', () => {
    throw new Error('whole-file allocation')
  })
  const slice = first.slice.bind(first)
  mockMethod(first, 'slice', (start, end) => {
    assert.ok(end - start <= 5 * 1024 * 1024)
    return slice(start, end)
  })
  assert.notEqual(await calculateCompleteFileHash(first), await calculateCompleteFileHash(second))
})

test('presign same-name same-size content changes never claim the old ready result', async () => {
  mockMethod(service, 'initUpload', async () => ok(status()))
  mockMethod(service, 'proxyUpload', async () => ok(ready()))
  await uploadPresignedFile(file(), options())
  const old = readPendingUploads(scope())[0]
  const lookup = mockMethod(service, 'getUploadStatus', async () => {
    throw new Error('wrong file lookup')
  })
  mockMethod(service, 'initUpload', async (_request, token) => {
    assert.notEqual(token, old.capability)
    return ok(status())
  })
  await uploadPresignedFile(new File(['abcXYZ'], 'resume.txt', { lastModified: 1234 }), options())
  assert.equal(lookup.mock.callCount(), 0)
  assert.equal(readPendingUploads(scope()).length, 2)
})

test('presign policy denial and unsupported direct mode do not retry or fall back', async () => {
  const init = mockMethod(service, 'initUpload', async () => {
    throw denied()
  })
  mockMethod(service, 'getUploadStatus', async () => {
    throw denied()
  })
  const put = mockMethod(service, 'proxyUpload', async () => {
    throw new Error('unexpected body')
  })
  await assert.rejects(uploadPresignedFile(file(), options()), /policy denied/)
  assert.equal(init.mock.callCount(), 1)
  mockMethod(service, 'getUploadStatus', async () =>
    ok(status({ mode: 'direct', direct_upload_supported: true }))
  )
  await assert.rejects(uploadPresignedFile(file(), options()), /不兼容/)
  assert.equal(put.mock.callCount(), 0)
})

test('presign pause aborts I/O and keeps the capability until a later ready lookup', async () => {
  const control = new ChunkUploadControl()
  mockMethod(service, 'initUpload', async () => ok(status()))
  mockMethod(service, 'proxyUpload', async (_id, _file, _token, _progress, signal) => {
    const aborted = new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(lost()), { once: true })
    )
    control.pause()
    return aborted
  })
  await assert.rejects(uploadPresignedFile(file(), options(control)), { code: 'UPLOAD_STOPPED' })
  const token = control.record?.capability
  mockMethod(service, 'getUploadStatus', async (credential) => {
    assert.equal(credential, token)
    return ok(ready())
  })
  control.resume()
  const result = await uploadPresignedFile(file(), options(control))
  assert.equal(result.detail?.code, 'ORIGINAL-CODE')
})

test('presign unknown-ID cancellation and publication races use the right service', async () => {
  const record = {
    kind: 'presign' as const,
    capability: newUploadCapability(),
    fileName: 'resume.txt',
    fileSize: 6,
    fingerprint: '',
    requestedChunkSize: 0,
    createdAt: Date.now(),
    expireValue: 1,
    expireStyle: 'day'
  }
  savePendingUpload(scope(), record)
  const control = new ChunkUploadControl()
  control.record = record
  mockMethod(service, 'cancelUpload', async (token, id) => {
    assert.equal(token, record.capability)
    assert.equal(id, undefined)
    throw new Error('publication won')
  })
  mockMethod(service, 'getUploadStatus', async () => ok(ready()))
  assert.equal((await control.cancel()).result?.code, 'ORIGINAL-CODE')
  assert.equal(readPendingUploads(scope()).length, 1)
  mockMethod(service, 'cancelUpload', async () =>
    ok(status({ state: 'cancelled', cleanup_pending: true }))
  )
  const cancelled = await control.cancel()
  assert.equal(cancelled.cleanupPending, true)
  assert.equal(readPendingUploads(scope()).length, 0)
})

test('presign unconfirmed cancellation and expired states preserve credentials', async () => {
  mockMethod(service, 'initUpload', async () => ok(status()))
  mockMethod(service, 'proxyUpload', async () => ok(ready()))
  const control = new ChunkUploadControl()
  await uploadPresignedFile(file(), options(control))
  mockMethod(service, 'cancelUpload', async () => {
    throw denied()
  })
  mockMethod(service, 'getUploadStatus', async () => {
    throw denied()
  })
  await assert.rejects(control.cancel(), /尚未确认/)
  assert.equal(readPendingUploads(scope()).length, 1)
  control.resume()
  mockMethod(service, 'getUploadStatus', async () => ok(status({ state: 'expired' })))
  const init = mockMethod(service, 'initUpload', async () => {
    throw new Error('no new session')
  })
  await assert.rejects(uploadPresignedFile(file(), options(control)), /上次上传已结束/)
  assert.equal(init.mock.callCount(), 0)
})

test('without WebCrypto only the same in-page File object can reuse a presign session', async () => {
  Object.defineProperty(globalThis, 'crypto', {
    value: { getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto) },
    configurable: true
  })
  const localFile = file()
  const control = new ChunkUploadControl()
  mockMethod(service, 'initUpload', async () => ok(status()))
  mockMethod(service, 'proxyUpload', async () => ok(ready()))
  await uploadPresignedFile(localFile, options(control))
  const token = control.record?.capability
  mockMethod(service, 'getUploadStatus', async (credential) => {
    assert.equal(credential, token)
    return ok(ready())
  })
  await uploadPresignedFile(localFile, options(control))
  const lookup = mockMethod(service, 'getUploadStatus', async () => {
    throw new Error('weak matching')
  })
  await uploadPresignedFile(file(), options())
  assert.equal(lookup.mock.callCount(), 0)
  assert.equal(readPendingUploads(scope()).length, 2)
})

test('presign credentials reach only constructed API routes including zero-byte uploads', async (t) => {
  const token = newUploadCapability()
  const calls: string[] = []
  const originalAdapter = api.defaults.adapter
  const originalCapabilityAdapter = capabilityApiClient.defaults.adapter
  t.after(() => {
    api.defaults.adapter = originalAdapter
    capabilityApiClient.defaults.adapter = originalCapabilityAdapter
  })
  api.defaults.adapter = async (config) => {
    assert.equal(config.headers['X-Upload-Protocol'], '2')
    assert.equal(config.headers['X-Upload-Token'], token)
    assert.equal(config.baseURL, apiBaseURL)
    assert.ok(config.url.startsWith('/'))
    calls.push(config.url)
    return { data: ok(ready()), status: 200, statusText: 'OK', headers: {}, config }
  }
  capabilityApiClient.defaults.adapter = api.defaults.adapter
  await service.initUpload({ file_name: 'empty', file_size: 0 }, token)
  await service.proxyUpload('https://evil.example/path', new File([], 'empty'), token)
  await service.confirmUpload('id', token)
  await service.getUploadStatus(token)
  await service.cancelUpload(token)
  assert.deepEqual(calls, [
    '/presign/upload/init',
    '/presign/upload/proxy/https%3A%2F%2Fevil.example%2Fpath',
    '/presign/upload/confirm/id',
    '/api/ext/presign-uploads/current',
    '/api/ext/presign-uploads/current'
  ])
})

test('the actual send entrypoint uses durable presign when chunks are off and restores it when enabled', async () => {
  const sender = useSendSubmit({
    getMaxFileSize: () => 1024,
    notify() {},
    translate: (key) => key,
    onProgress() {},
    onHashCalculated() {},
    onPhase() {},
    onSession() {}
  })
  const chunk = mockMethod(FileService, 'initChunkUpload', async () => {
    throw new Error('wrong strategy')
  })
  mockMethod(service, 'initUpload', async () => ok(status()))
  const put = mockMethod(service, 'proxyUpload', async () => ok(ready()))
  const request = {
    selectedFile: file(),
    selectedFiles: [],
    expireValue: 1,
    expire_style: 'day',
    enable_chunk: false,
    validateFileSize: () => true
  }
  const sent = await sender.submitFile(request)
  assert.equal((sent?.detail as { code: string }).code, 'ORIGINAL-CODE')
  assert.equal(sender.chunkControl.record?.kind, 'presign')
  mockMethod(service, 'getUploadStatus', async () => ok(ready()))
  await sender.submitFile({ ...request, enable_chunk: true })
  assert.equal(put.mock.callCount(), 1)
  assert.equal(chunk.mock.callCount(), 0)
  sender.chunkControl.acknowledge()
  mockMethod(service, 'initUpload', async () => ok(status({ file_size: 0 })))
  await sender.submitFile({ ...request, selectedFile: new File([], 'empty'), enable_chunk: true })
  assert.equal(readPendingUploads(scope())[0].fileSize, 0)
})

test('presign failed body retries are bounded and each resend follows a state query', async () => {
  mockMethod(service, 'initUpload', async () => ok(status()))
  const events: string[] = []
  const put = mockMethod(service, 'proxyUpload', async () => {
    events.push('put')
    throw lost()
  })
  mockMethod(service, 'getUploadStatus', async () => {
    events.push('status')
    return ok(status())
  })
  await assert.rejects(uploadPresignedFile(file(), options()), /simulated response loss/)
  assert.equal(put.mock.callCount(), 4)
  for (let index = 1; index < events.length; index++) {
    if (events[index] === 'put') assert.equal(events[index - 1], 'status')
  }
  assert.equal(readPendingUploads(scope()).length, 1)
})
