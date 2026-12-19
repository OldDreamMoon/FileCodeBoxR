import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectScope, ref } from 'vue'
import { mockMethod } from './browser-env'
import { useShareEvents } from '../src/composables/useShareEvents'
import { ShareManagementService } from '../src/services/share-management'
import { capabilityApiClient } from '../src/services/client'
import type { ApiResponse } from '../src/types'
import type { ShareEventPage } from '../src/types/share-events'

const result = (id: number, next_before = 0): ApiResponse<ShareEventPage> => ({ code: 200, detail: {
  events: [{ id, kind: 'transfer_started', range: false, bytes_sent: 0, created_at: '2026-10-15T00:00:00Z' }],
  next_before, retention_days: 7, max_events: 200
} })

test('private event pages replace history, preserve failed pages and discard stale responses', async () => {
  const scope = effectScope()
  const target = ref('first')
  let resolve!: (value: ApiResponse<ShareEventPage>) => void
  const cursors: number[] = []
  let fail = false
  const controls = scope.run(() => useShareEvents(target, before => {
    cursors.push(before)
    return fail ? Promise.reject(new Error('outage')) : new Promise(done => { resolve = done })
  }))!
  const old = controls.load()
  target.value = 'second'
  resolve(result(99)); await old
  assert.equal(controls.page.value, null)
  const current = controls.load(); resolve(result(50, 50)); await current
  const next = controls.load(true); resolve(result(49)); await next
  assert.deepEqual(cursors, [0, 0, 50])
  assert.deepEqual(controls.page.value!.events.map(event => event.id), [49])
  fail = true; await controls.load()
  assert.equal(controls.failed.value, true)
  assert.equal(controls.page.value!.events[0].id, 49)
  target.value = ''
  await controls.load()
  assert.equal(controls.page.value, null)
  assert.equal(cursors.length, 4)
  scope.stop()
})

test('event queries keep tokens in private headers on fixed single and collection routes', async () => {
  const request = mockMethod(capabilityApiClient, 'request', async config => {
    assert.equal(config.method, 'GET')
    assert.ok(['/api/ext/shares/current/events', '/api/ext/collections/manage/events'].includes(config.url!))
    assert.equal(config.headers?.['X-Management-Token'], 'm1.' + 'b'.repeat(64))
    assert.equal(config.headers?.Authorization, undefined)
    assert.equal(config.headers?.['X-Delivery-Token'], undefined)
    assert.deepEqual(config.params, { before: 50 })
    return result(49)
  })
  await ShareManagementService.events('m1.' + 'b'.repeat(64), false, 50)
  await ShareManagementService.events('m1.' + 'b'.repeat(64), true, 50)
  assert.equal(request.mock.callCount(), 2)
})
