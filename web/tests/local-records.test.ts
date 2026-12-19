import assert from 'node:assert/strict'
import { test } from 'node:test'
import { webcrypto } from 'node:crypto'
import { createPinia, setActivePinia } from 'pinia'
import { mockMethod, storage } from './browser-env'
import {
  encodeRecordBackup,
  decodeRecordBackup,
  previewRecordImport,
  exportRecord,
  MAX_BACKUP_BYTES
} from '../src/utils/sent-record-backup'
import { filterLocalRecords, recordKind } from '../src/utils/record-search'
import { useFileDataStore } from '../src/stores/fileData'
import { useShareManagement } from '../src/composables/useShareManagement'
import { ShareManagementService } from '../src/services/share-management'
import { ref } from 'vue'
import { setup } from './vue-setup'
import type { SentFileRecord, ReceivedFileRecord, ManagedShare } from '../src/types'

const site = 'https://upload.test/box/'
const token = 'm1.' + 'a'.repeat(64)
const password = 'correct horse backup secret'
const record = (id = 1, fields: Partial<SentFileRecord> = {}): SentFileRecord => ({
  id,
  filename: 'report.txt',
  date: '2026-10-15',
  size: '4 B',
  expiration: '2026-10-16',
  retrieveCode: 'ABCDE',
  managementScope: site,
  type: 'file',
  managementToken: token,
  ...fields
})

test('record backup roundtrips files text collections and legacy entries without exporting unrelated secrets', async () => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
  const records = [
    record(),
    record(2, { type: 'text', managementToken: 'm1.' + 'b'.repeat(64) }),
    record(3, {
      type: 'collection',
      collectionId: 'c'.repeat(32),
      publicationId: 'c'.repeat(32),
      managementToken: 'm1.' + 'c'.repeat(64)
    }),
    record(4, { type: undefined, managementToken: undefined })
  ]
  Object.assign(records[0], {
    content: 'secret body',
    uploadToken: 'upload secret',
    adminToken: 'admin secret',
    downloadUrl: 'https://evil.test'
  })
  const expected = records.map(exportRecord)
  for (const protection of [null, password]) {
    const text = await encodeRecordBackup(records, protection)
    for (const secret of ['secret body', 'upload secret', 'admin secret', 'evil.test'])
      assert.ok(!text.includes(secret))
    if (protection) assert.ok(!text.includes(token))
    assert.deepEqual(await decodeRecordBackup(text, protection ?? ''), expected)
  }
  const text = await encodeRecordBackup(records, password)
  await assert.rejects(decodeRecordBackup(text, 'wrong password'), { code: 'decrypt' })
  const tampered = JSON.parse(text)
  tampered.ciphertext = (tampered.ciphertext[0] === 'A' ? 'B' : 'A') + tampered.ciphertext.slice(1)
  await assert.rejects(decodeRecordBackup(JSON.stringify(tampered), password), { code: 'decrypt' })
  tampered.iterations = 999999999
  await assert.rejects(decodeRecordBackup(JSON.stringify(tampered), password), { code: 'format' })
})

test('backup preview rejects foreign unknown malformed and conflicting authority while retaining recycled codes', () => {
  const existing = record(1, { collectionId: 'c'.repeat(32), type: 'collection' })
  const incoming = [
    exportRecord(existing),
    exportRecord({ ...existing, managementToken: 'm1.' + 'b'.repeat(64) }),
    exportRecord(record(2, { managementToken: 'm1.' + 'd'.repeat(64) })), // same short code, another share
    exportRecord(record(3, { managementScope: 'https://upload.test/elsewhere/' })),
    exportRecord(record(4, { managementScope: 'https://other.test/box/' })),
    exportRecord(record(5, { managementScope: undefined })),
    { ...exportRecord(record(6)), managementScope: 'https://user:pass@upload.test/box/' },
    { ...exportRecord(record(7)), managementScope: '/box/' },
    { ...exportRecord(record(8)), managementScope: 'https://upload.test/box/?target=other' },
    { ...exportRecord(record(9)), managementToken: 'not-a-management-token' },
    { ...exportRecord(record(10)), url: 'https://evil.test/' },
    JSON.parse('{"__proto__":{"polluted":true}}')
  ]
  const preview = previewRecordImport(incoming, [existing], site)
  assert.deepEqual(
    preview.rows.map((row) => row.outcome),
    [
      'duplicate',
      'conflict',
      'importable',
      'foreign',
      'foreign',
      'unknownSite',
      'invalid',
      'invalid',
      'invalid',
      'invalid',
      'invalid',
      'invalid'
    ]
  )
  assert.equal(preview.added, 1)
  assert.equal(preview.merged[0], existing)
  assert.equal(preview.merged[0].managementToken, token)
  assert.equal(({} as { polluted?: boolean }).polluted, undefined)
})

test('legacy backup identities survive local id collisions and repeat imports without gaining authority', () => {
  const original = record(1, { managementToken: undefined, type: undefined })
  const incoming = record(1, {
    managementToken: undefined,
    type: undefined,
    filename: 'another.txt'
  })
  const first = previewRecordImport([exportRecord(incoming)], [original], site)
  assert.equal(first.added, 1)
  assert.notEqual(first.merged[1].id, 1)
  assert.equal(first.merged[1].sourceId, 1)
  const again = previewRecordImport([exportRecord(incoming)], first.merged, site)
  assert.equal(again.added, 0)
  assert.equal(again.rows[0].outcome, 'duplicate')
  assert.equal(first.merged[1].managementToken, undefined)
})

test('backup bounds and storage failures preserve all original records and never evict for import', async () => {
  await assert.rejects(decodeRecordBackup('x'.repeat(MAX_BACKUP_BYTES + 1)), { code: 'size' })
  await assert.rejects(
    decodeRecordBackup(
      JSON.stringify({
        format: 'filecodebox-sent-records',
        version: 99,
        protection: 'none',
        payload: {}
      })
    ),
    { code: 'format' }
  )
  const tooMany = JSON.stringify({
    format: 'filecodebox-sent-records',
    version: 1,
    protection: 'none',
    payload: {
      created_at: new Date().toISOString(),
      records: Array(201).fill(exportRecord(record()))
    }
  })
  await assert.rejects(decodeRecordBackup(tooMany), { code: 'size' })
  setActivePinia(createPinia())
  const store = useFileDataStore()
  store.addShareDataRecord(record())
  const incoming = [exportRecord(record(2, { managementToken: 'm1.' + 'b'.repeat(64) }))]
  const before = JSON.stringify(store.shareData),
    persisted = storage.get('filecodebox:sent:v1')
  const failing = mockMethod(localStorage, 'setItem', () => {
    throw new Error('quota')
  })
  assert.equal(store.importShareRecords(incoming, site), 'storage')
  assert.equal(JSON.stringify(store.shareData), before)
  assert.equal(storage.get('filecodebox:sent:v1'), persisted)
  failing.mock.restore()
  storage.set('filecodebox:sent:v1', '[]')
  assert.equal(store.importShareRecords(incoming, site), 'changed')
  assert.equal(JSON.stringify(store.shareData), before)
  storage.set('filecodebox:sent:v1', persisted!)
  assert.equal(store.importShareRecords(incoming, site), 'imported')
  assert.equal(store.shareData.length, 2)
  const full = Array.from({ length: 200 }, (_, index) =>
    record(index + 1, { managementToken: undefined, filename: `original-${index}` })
  )
  store.shareData = full
  storage.set('filecodebox:sent:v1', JSON.stringify(full))
  assert.equal(store.importShareRecords(incoming, site), 'full')
  assert.equal(store.shareData.length, 200)
})

test('local search filters original objects by filename code and explicit type only', () => {
  const items = [
    record(1, { filename: 'REPORT.txt' }),
    record(2, { type: 'text', filename: 'Text' }),
    record(3, { type: 'collection', collectionId: 'b'.repeat(32) }),
    record(4, { type: undefined, filename: 'Text' })
  ]
  assert.deepEqual(filterLocalRecords(items, 'report', 'file'), [items[0]])
  assert.deepEqual(filterLocalRecords(items, 'abcde', 'collection'), [items[2]])
  assert.deepEqual(filterLocalRecords(items, '', 'unknown'), [items[3]])
  assert.equal(filterLocalRecords(items, '', 'all')[0], items[0])
  assert.deepEqual(filterLocalRecords(items, token, 'all'), [])
  const received: ReceivedFileRecord = {
    id: 9,
    code: '12345',
    filename: 'memo',
    size: '0 B',
    downloadUrl: null,
    content: 'private body',
    date: ''
  }
  assert.equal(recordKind(received), 'text')
  assert.deepEqual(filterLocalRecords([received], 'private body', 'all'), [])
  assert.deepEqual(filterLocalRecords([received], '12345', 'text'), [received])
})

test('restored authority never contacts a foreign site or revives a terminal share', async () => {
  const target = ref<SentFileRecord | null>(
    record(1, { managementScope: 'https://other.test/box/' })
  )
  const { controls, stop } = setup(() => useShareManagement(target))
  try {
    const calls = mockMethod(ShareManagementService, 'status', async () => ({
      code: 200,
      detail: {
        code: 'ABCDE',
        name: 'report.txt',
        state: 'revoked',
        used_count: 1,
        expired_count: -1,
        expired_at: null,
        cleanup_pending: false,
        retain_until: null
      }
    }))
    await controls.refresh()
    assert.equal(calls.mock.callCount(), 0)
    target.value = record()
    await controls.refresh(true)
    assert.equal(calls.mock.callCount(), 0)
    await controls.refresh()
    assert.equal(controls.status.value?.state, 'revoked')
    await controls.adjust()
    assert.equal(calls.mock.callCount(), 1)
    target.value = record(3, { managementToken: undefined })
    assert.equal(controls.available.value, false)
  } finally {
    stop()
  }
})

test('collection management requires its original identity before enabling mutations', async () => {
  const id = 'c'.repeat(32)
  const target = ref<SentFileRecord | null>(record(1, { collectionId: id, type: 'collection' }))
  const { controls, stop } = setup(() => useShareManagement(target))
  const detail: ManagedShare = { code: 'ABCDE', name: '2 files', state: 'ready', used_count: 3,
    expired_count: -1, expired_at: null, cleanup_pending: false, retain_until: null }
  const calls = mockMethod(ShareManagementService, 'status', async () => ({ code: 200, detail: { ...detail } }))
  try {
    for (const returnedID of [undefined, 'd'.repeat(32)]) {
      detail.id = returnedID
      await controls.refresh()
      assert.equal(controls.status.value, null)
      assert.ok(controls.error.value)
      const count = calls.mock.callCount()
      await controls.refresh(true)
      assert.equal(calls.mock.callCount(), count, 'unverified collection must not revoke')
    }
    detail.id = id
    await controls.refresh()
    assert.equal(controls.status.value?.id, id)
    assert.equal(controls.status.value?.used_count, 3)
    assert.equal(controls.error.value, '')
    detail.state = 'revoked'
    await controls.refresh(true)
    assert.equal(calls.mock.calls.at(-1)?.arguments[2], true, 'uses the collection management route')
    assert.equal(controls.status.value?.state, 'revoked')
  } finally { calls.mock.restore(); stop() }
})
