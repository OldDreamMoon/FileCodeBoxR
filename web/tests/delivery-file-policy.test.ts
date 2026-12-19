import assert from 'node:assert/strict'
import { test } from 'node:test'
import { webcrypto } from 'node:crypto'
import { effectiveFilePolicy, fileMatchesTypeRules, parseDeliveryFileRules, validDeliveryFilePolicy } from '../src/utils/delivery-file-policy'
import { readDeliveryBatchDraft, writeDeliveryBatchDraft, newDeliveryBatchKey } from '../src/utils/delivery-batch-storage'
import { readDeliveryAccess, saveDeliveryAccess, deliveryKey } from '../src/utils/delivery-storage'
import type { DeliveryAccess } from '../src/types/delivery'

const access: DeliveryAccess = { delivery_id: 521, auth_version: 1, grant_expires_at: '2099-01-01T00:00:00Z', access_expires_at: '2099-01-01T00:00:00Z', access_token: 'test', remaining: 3, max_file_size: 8, global_allowed_file_types: ['image/*'], allowed_file_types: ['.png'] }

test('delivery file rules intersect site and code limits without widening either whitelist', () => {
  const policy = effectiveFilePolicy(10, ['image/*'], access)
  assert.equal(policy.maximum, 8)
  assert.equal(effectiveFilePolicy(4, [], access).maximum, 4)
  assert.equal(policy.groups.every(rules => fileMatchesTypeRules({ name: 'a.png', type: '' }, rules)), true)
  assert.equal(policy.groups.every(rules => fileMatchesTypeRules({ name: 'a.jpg', type: 'image/jpeg' }, rules)), false)
  assert.equal(effectiveFilePolicy(10, ['.txt'], access).groups.every(rules => fileMatchesTypeRules({ name: 'a.png', type: 'image/png' }, rules)), false)
  assert.deepEqual(parseDeliveryFileRules(' TXT, .txt\nIMAGE/* '), ['.txt', 'image/*'])
  assert.deepEqual(parseDeliveryFileRules('  '), [])
  for (const value of ['image/[abc]', '.txt;exe', '*png', ',,']) assert.throws(() => parseDeliveryFileRules(value))
  assert.equal(validDeliveryFilePolicy({ max_file_size: -1 }), false)
  assert.equal(validDeliveryFilePolicy({ allowed_file_types: 'image/*' }), false)
})

test('delivery batch recovery retains original file policy and rejects corrupt policy instead of inheriting', () => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
  const scope = 'https://file-policy.test/box/'
  const input = { key: newDeliveryBatchKey(), count: 2, remark: 'same rules', expires_at: '2099-01-01T00:00:00Z', max_count: 4, max_file_size: 8, allowed_file_types: ['.png'] }
  assert.equal(writeDeliveryBatchDraft(scope, input), true)
  assert.deepEqual(readDeliveryBatchDraft(scope), input)
  assert.equal(readDeliveryBatchDraft('https://file-policy.test/'), undefined)
  writeDeliveryBatchDraft(scope, { ...input, allowed_file_types: ['invalid?'] })
  assert.equal(readDeliveryBatchDraft(scope), undefined)
})

test('delivery access policy hints remain bound to their original site and reject invalid metadata', () => {
  const scope = 'https://delivery-policy.test/box/'
  assert.equal(saveDeliveryAccess(scope, access), true)
  assert.deepEqual(readDeliveryAccess(scope, deliveryKey(access))?.allowed_file_types, ['.png'])
  assert.equal(readDeliveryAccess('https://delivery-policy.test/', deliveryKey(access)), undefined)
  saveDeliveryAccess(scope, { ...access, max_file_size: -1 })
  assert.equal(readDeliveryAccess(scope, deliveryKey(access)), undefined)
})
