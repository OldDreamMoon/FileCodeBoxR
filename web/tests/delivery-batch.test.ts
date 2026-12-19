import assert from 'node:assert/strict'
import { test } from 'node:test'
import { webcrypto } from 'node:crypto'
import { storage, mockMethod } from './browser-env'
import { newDeliveryBatchKey, readDeliveryBatchDraft, writeDeliveryBatchDraft } from '../src/utils/delivery-batch-storage'
import { DeliveryService } from '../src/services/delivery'
import api from '../src/services/client'

test('delivery batch retry records remain site-bound, bounded and contain only creation parameters', () => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
  const input = { key: newDeliveryBatchKey(), count: 100, remark: 'prefix', expires_at: '2026-10-20T00:00:00Z', max_count: 5 }
  assert.match(input.key, /^b1\.\d{13}\.[a-f0-9]{64}$/)
  assert.equal(writeDeliveryBatchDraft('https://one.test/box/', input), true)
  assert.deepEqual(readDeliveryBatchDraft('https://one.test/box/'), input)
  assert.equal(readDeliveryBatchDraft('https://one.test/'), undefined)
  assert.equal(readDeliveryBatchDraft('https://two.test/box/'), undefined)
  writeDeliveryBatchDraft('https://one.test/box/', { ...input, count: 101 })
  assert.equal(readDeliveryBatchDraft('https://one.test/box/'), undefined)
  writeDeliveryBatchDraft('https://one.test/box/', input)
  writeDeliveryBatchDraft('https://one.test/box/')
  assert.equal(readDeliveryBatchDraft('https://one.test/box/'), undefined)
  assert.equal(storage.size, 1)
})

test('delivery search and batch actions send only explicit filters and selected IDs', async () => {
  mockMethod(api, 'get', async (url, config) => {
    assert.equal(url, '/api/ext/admin/delivery-codes')
    assert.deepEqual(config?.params, { page: 2, size: 20, archived: false, keyword: '%_', state: 'exhausted' })
    return { code: 200, detail: { items: [], total: 0 } }
  })
  await DeliveryService.list(2, false, '%_', 'exhausted')
  mockMethod(api, 'post', async (url, data) => {
    assert.equal(url, '/api/ext/admin/delivery-codes/batch/action')
    assert.deepEqual(data, { ids: [4, 7], action: 'archive' })
    return { code: 200, detail: { results: [] } }
  })
  await DeliveryService.batchAction([4, 7], 'archive')
})
