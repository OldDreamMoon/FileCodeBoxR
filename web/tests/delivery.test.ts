import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mockMethod } from './browser-env'
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import api, { apiBaseURL, capabilityApiClient } from '../src/services/client'
import { authorizeDelivery, uploadRequest } from '../src/services/delivery-client'
import { FileService } from '../src/services/file'
import { ChunkUploadControl, uploadChunkedFile } from '../src/services/upload-strategy'
import { uploadDeliveryText } from '../src/services/text-strategy'
import {
  deliveryBinding,
  deliveryGrantActive,
  deliveryKey,
  readDeliveryAccess,
  saveDeliveryAccess
} from '../src/utils/delivery-storage'
import { readStoredToken, writeStoredToken } from '../src/utils/auth-storage'
import { buildDeliveryUrl, buildRetrieveUrl, setShareConfigSource } from '../src/utils/share-url'
import { calculateChunkSHA256, calculateFileHash } from '../src/utils/file-processing'
import {
  newUploadCapability,
  readPendingUploads,
  savePendingUpload,
  uploadScope
} from '../src/utils/upload-session-storage'
import type { DeliveryAccess } from '../src/types'

let nextID = 100
const grant = (expiresIn = 240_000): DeliveryAccess => ({
  delivery_id: nextID++,
  auth_version: 1,
  grant_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  access_token: `private-token-${nextID}`,
  access_expires_at: new Date(Date.now() + expiresIn).toISOString(),
  remaining: 0
})
const scope = () => uploadScope(apiBaseURL)
const ok = (config: InternalAxiosRequestConfig, detail: unknown) => ({
  status: 200,
  statusText: 'OK',
  headers: {},
  config,
  data: { code: 200, detail }
})
const fail = (config: InternalAxiosRequestConfig, status: number, error: string): never => {
  throw new AxiosError(
    'test API error',
    'ERR_BAD_REQUEST',
    config,
    {},
    {
      status,
      statusText: 'error',
      headers: {},
      config,
      data: { code: status, error }
    }
  )
}
const adapters = (t: { after: (fn: () => void) => void }, adapter: AxiosAdapter) => {
  const previous = capabilityApiClient.defaults.adapter
  const previousAdmin = api.defaults.adapter
  capabilityApiClient.defaults.adapter = adapter
  api.defaults.adapter = async () => {
    assert.fail('delivery silently fell back to administrator/guest client')
  }
  t.after(() => {
    capabilityApiClient.defaults.adapter = previous
    api.defaults.adapter = previousAdmin
  })
}

test('four concurrent delivery workers share one renewal even when all slots are reserved', async (t) => {
  const access = grant(-10_000)
  saveDeliveryAccess(scope(), access)
  writeStoredToken('administrator-login', Date.now() / 1000 + 3600)
  let refreshes = 0
  let writes = 0
  adapters(t, async (config) => {
    assert.equal(config.headers.Authorization, undefined)
    if (config.url === '/api/ext/delivery/refresh') {
      refreshes++
      await new Promise((resolve) => setTimeout(resolve, 10))
      return ok(config, {
        ...access,
        access_token: 'renewed',
        access_expires_at: new Date(Date.now() + 240_000).toISOString()
      })
    }
    writes++
    assert.equal(config.headers['X-Delivery-Token'], 'renewed')
    return ok(config, { chunk_hash: 'test' })
  })
  await Promise.all(
    Array.from({ length: 4 }, () =>
      uploadRequest(deliveryBinding(access), { method: 'POST', url: '/chunk/upload/chunk/own/1' })
    )
  )
  assert.equal(refreshes, 1)
  assert.equal(writes, 4)
  assert.equal(readStoredToken(), 'administrator-login')
})

test('concurrent 401 replies reuse the same refreshed access token without clearing admin login', async (t) => {
  const access = grant()
  saveDeliveryAccess(scope(), access)
  writeStoredToken('administrator-login', Date.now() / 1000 + 3600)
  let refreshes = 0
  adapters(t, async (config) => {
    assert.equal(config.headers.Authorization, undefined)
    if (config.url === '/api/ext/delivery/refresh') {
      refreshes++
      await new Promise((resolve) => setTimeout(resolve, 5))
      return ok(config, {
        ...access,
        access_token: 'new-token',
        access_expires_at: new Date(Date.now() + 240_000).toISOString()
      })
    }
    if (config.headers['X-Delivery-Token'] === access.access_token)
      return fail(config, 401, 'DELIVERY_ACCESS_EXPIRED')
    assert.equal(config.headers['X-Delivery-Token'], 'new-token')
    return ok(config, {})
  })
  await Promise.all(
    Array.from({ length: 4 }, () =>
      uploadRequest(deliveryBinding(access), { method: 'POST', url: '/chunk/upload/chunk/own/1' })
    )
  )
  assert.equal(refreshes, 1)
  assert.equal(readStoredToken(), 'administrator-login')
})

test('revoked grants never downgrade to an administrator or open guest upload', async (t) => {
  const access = grant()
  saveDeliveryAccess(scope(), access)
  writeStoredToken('administrator-login', Date.now() / 1000 + 3600)
  let requests = 0
  adapters(t, async (config) => {
    requests++
    return fail(config, 403, 'DELIVERY_INVALID')
  })
  await assert.rejects(
    uploadRequest(deliveryBinding(access), { method: 'POST', url: '/presign/upload/init' })
  )
  assert.equal(requests, 1)
  assert.equal(readStoredToken(), 'administrator-login')
})

test('a shortened grant deadline stops new requests while preserving its original upload binding', async (t) => {
  const access = grant()
  const binding = deliveryBinding(access)
  access.effective_grant_expires_at = new Date(Date.now() - 1000).toISOString()
  saveDeliveryAccess(scope(), access)
  assert.equal(deliveryKey(access), deliveryKey(binding))
  assert.equal(deliveryGrantActive(access), false)
  adapters(t, async () => {
    assert.fail('expired grant made an HTTP request')
  })
  await assert.rejects(uploadRequest(binding, { method: 'POST', url: '/presign/upload/init' }))
})

test('capability status and cancellation use no delivery or administrator token', async (t) => {
  writeStoredToken('administrator-login', Date.now() / 1000 + 3600)
  const capability = newUploadCapability()
  adapters(t, async (config) => {
    assert.equal(config.headers.Authorization, undefined)
    assert.equal(config.headers['X-Delivery-Token'], undefined)
    assert.equal(config.headers['X-Upload-Token'], capability)
    return ok(config, { state: 'cancelled' })
  })
  await FileService.getChunkStatus(capability, 'own')
  await FileService.cancelCurrentChunkUpload(capability)
  await FileService.currentTextUpload(capability, true)
  assert.equal(readStoredToken(), 'administrator-login')
})

test('delivery secrets travel in fragments and POST bodies, while pickup links contain only pickup codes', async (t) => {
  const access = grant()
  const secret = 'X'.repeat(43)
  setShareConfigSource(() => ({ site_url: 'https://public.example', base_path: '/box/' }))
  t.after(() => setShareConfigSource(() => ({})))
  const link = new URL(buildDeliveryUrl(secret))
  assert.equal(link.origin, 'https://public.example')
  assert.equal(link.search, '')
  assert.equal(link.hash, `#/delivery?code=${secret}`)
  assert.equal(buildRetrieveUrl('12345').includes(secret), false)
  adapters(t, async (config) => {
    assert.equal(config.url, '/api/ext/delivery/authorize')
    assert.equal(config.headers.Authorization, undefined)
    assert.deepEqual(JSON.parse(config.data), { code: secret })
    return ok(config, access)
  })
  const result = await authorizeDelivery(secret)
  assert.equal(result.access.delivery_id, access.delivery_id)
})

test('stored delivery grants are isolated by API origin and deployment prefix', async (t) => {
  const access = grant()
  const anotherScope = 'https://other.example/box/'
  saveDeliveryAccess(anotherScope, access)
  assert.equal(readDeliveryAccess(scope(), access), undefined)
  adapters(t, async () => {
    assert.fail('missing grant made an HTTP request')
  })
  await assert.rejects(
    uploadRequest(deliveryBinding(access), { method: 'POST', url: '/presign/upload/init' })
  )
})

test('same file under a different delivery code creates its own upload capability', async () => {
  const a = deliveryBinding(grant())
  const b = deliveryBinding(grant())
  const file = new File(['abcd'], 'same.txt', { lastModified: 1 })
  const oldCapability = newUploadCapability()
  savePendingUpload(scope(), {
    kind: 'chunk',
    delivery: a,
    capability: oldCapability,
    fileName: file.name,
    fileSize: file.size,
    fingerprint: await calculateFileHash(file),
    requestedChunkSize: 4,
    createdAt: Date.now(),
    uploadId: 'old'
  })
  mockMethod(FileService, 'getChunkStatus', async () => {
    assert.fail('resumed a different delivery code')
  })
  mockMethod(FileService, 'initChunkUpload', async (_request, capability, _signal, binding) => {
    assert.notEqual(capability, oldCapability)
    assert.equal(deliveryKey(binding), deliveryKey(b))
    return {
      code: 200,
      detail: {
        protocol_version: 2,
        upload_id: 'new',
        state: 'uploading',
        file_size: 4,
        file_name: 'same.txt',
        chunk_size: 4,
        total_chunks: 1,
        max_parallelism: 1,
        uploaded_chunks: [],
        confirmed_chunks: [],
        progress: 0,
        idle_expires_at: b.grant_expires_at,
        absolute_expires_at: b.grant_expires_at,
        retain_until: b.grant_expires_at,
        cleanup_pending: false
      }
    }
  })
  mockMethod(
    FileService,
    'uploadChunk',
    async (_id, _index, chunk, _capability, _progress, _signal, binding) => {
      assert.equal(deliveryKey(binding), deliveryKey(b))
      return { code: 200, detail: { chunk_hash: await calculateChunkSHA256(chunk) } }
    }
  )
  mockMethod(
    FileService,
    'completeChunkUpload',
    async (_id, _request, _capability, _signal, binding) => {
      assert.equal(deliveryKey(binding), deliveryKey(b))
      return { code: 200, detail: { code: 'PICKUP', name: file.name } }
    }
  )
  await uploadChunkedFile(file, { delivery: b, expireValue: 1, expire_style: 'day' })
  assert.equal(readPendingUploads(scope()).length, 2)
})

test('text response loss reuses one saved capability and a later retry recovers the original result', async () => {
  const binding = deliveryBinding(grant())
  const control = new ChunkUploadControl()
  const capabilities: string[] = []
  mockMethod(FileService, 'uploadText', async (_text, _value, _style, capability, auth) => {
    assert.equal(deliveryKey(auth), deliveryKey(binding))
    assert.equal(readPendingUploads(scope())[0].capability, capability)
    capabilities.push(capability!)
    if (capabilities.length === 1) throw new AxiosError('lost response', 'ERR_NETWORK')
    return { code: 200, detail: { code: 'TEXT-CODE' } }
  })
  const options = { delivery: binding, expireValue: 1, expireStyle: 'day', control }
  const first = await uploadDeliveryText('hello', options)
  assert.equal(first.detail?.code, 'TEXT-CODE')
  assert.equal(new Set(capabilities).size, 1)
  mockMethod(FileService, 'currentTextUpload', async () => ({
    code: 200,
    detail: {
      protocol_version: 2,
      upload_id: 'own',
      state: 'ready',
      code: 'TEXT-CODE',
      name: 'Text.txt',
      max_parallelism: 1,
      uploaded_chunks: [],
      confirmed_chunks: [],
      progress: 100,
      cleanup_pending: false,
      idle_expires_at: '',
      absolute_expires_at: '',
      retain_until: ''
    }
  }))
  assert.equal((await uploadDeliveryText('hello', options)).detail?.code, 'TEXT-CODE')
  assert.equal(capabilities.length, 2)
})
