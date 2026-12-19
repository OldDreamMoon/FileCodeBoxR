import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mockMethod } from './browser-env'
import { localDeadlineInput, shareAdjustmentRequest } from '../src/utils/share-adjustment'
import { ShareManagementService } from '../src/services/share-management'
import { capabilityApiClient } from '../src/services/client'

test('share adjustment requests use absolute deadlines or target totals without remaining counters', () => {
  const value = '2026-10-15T12:34:56.000Z'
  assert.deepEqual(shareAdjustmentRequest('time', localDeadlineInput(value), 0), { expired_at: value })
  assert.deepEqual(shareAdjustmentRequest('count', '', 5), { total_count: 5 })
  for (const value of [NaN, Infinity, -1, 1.5]) assert.throws(() => shareAdjustmentRequest('count', '', value))
  assert.throws(() => shareAdjustmentRequest('permanent', '', 5))
  assert.throws(() => shareAdjustmentRequest('time', 'invalid', 5))
})

test('share adjustment uses only the management credential and a fixed API route', async () => {
  const request = mockMethod(capabilityApiClient, 'request', async config => {
    assert.equal(config.method, 'PATCH')
    assert.equal(config.url, '/api/ext/shares/current')
    assert.equal(config.headers?.['X-Management-Token'], 'm1.' + 'a'.repeat(64))
    assert.equal(config.headers?.Authorization, undefined)
    assert.equal(config.headers?.['X-Delivery-Token'], undefined)
    assert.deepEqual(config.data, { total_count: 7 })
    return { code: 200, detail: {} }
  })
  await ShareManagementService.adjust('m1.' + 'a'.repeat(64), { total_count: 7 })
  assert.equal(request.mock.callCount(), 1)
})
