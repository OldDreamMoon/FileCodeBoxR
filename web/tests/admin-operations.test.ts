import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mockMethod } from './browser-env'
import { setup } from './vue-setup'
import { useAdminCollections } from '../src/composables/useAdminCollections'
import { useAdminFiles } from '../src/composables/useAdminFiles'
import { useCapacityOverview } from '../src/composables/useCapacityOverview'
import { AdminCollectionService, FileService, StatsService } from '../src/services'
import api from '../src/services/client'
import type { AdminCollectionDetail, CapacityOverview } from '../src/types/admin-operations'
import type { ApiResponse, AdminFileViewItem } from '../src/types'

const parent = (id: string): AdminCollectionDetail => ({
  id,
  code: 'ABCDE',
  state: 'ready',
  created_at: '',
  upload_expires_at: '',
  expired_at: null,
  cleanup_pending: false,
  member_count: 2,
  stored_member_count: 2,
  total_bytes: 8,
  used_count: 0,
  public_note: '',
  members: []
})

test('admin collection details discard stale responses and preserve publication identity and parent event scope', async () => {
  const { controls: c, stop } = setup(useAdminCollections)
  try {
    let resolve!: (value: ApiResponse<AdminCollectionDetail>) => void
    mockMethod(
      AdminCollectionService,
      'detail',
      async () =>
        new Promise((done) => {
          resolve = done
        })
    )
    const old = c.open('a'.repeat(32))
    const oldResolve = resolve
    const current = c.open('b'.repeat(32))
    oldResolve({ code: 200, detail: parent('a'.repeat(32)) })
    await old
    assert.equal(c.detail.value, null)
    resolve({ code: 200, detail: parent('b'.repeat(32)) })
    await current
    const url = new URL(c.link.value.replace('#/wait?', 'wait?'))
    assert.equal(url.searchParams.get('publication_id'), 'b'.repeat(32))
    assert.equal(url.searchParams.get('code'), 'ABCDE')
    mockMethod(FileService, 'getAdminShareEvents', async (subject, before) => {
      assert.deepEqual(subject, { collection_id: 'b'.repeat(32) })
      assert.equal(before, 0)
      return {
        code: 200,
        detail: { events: [], next_before: 0, retention_days: 7, max_events: 200 }
      }
    })
    await c.events.load()
    assert.ok(c.events.page.value)
    c.close()
    assert.equal(c.events.page.value, null)
    assert.equal(c.detail.value, null)
  } finally {
    stop()
  }
})

test('admin collection filtering invalidates old pages and mutation retains durable cleanup state', async () => {
  const { controls: c, stop } = setup(useAdminCollections)
  const original = window.confirm
  window.confirm = () => true
  try {
    let resolve!: (value: unknown) => void
    mockMethod(
      AdminCollectionService,
      'list',
      async () =>
        new Promise((done) => {
          resolve = done
        })
    )
    const old = c.load(2)
    c.keyword.value = 'changed'
    resolve({ code: 200, detail: { items: [parent('a'.repeat(32))], total: 21, page: 2 } })
    await old
    assert.equal(c.items.value.length, 0)
    assert.equal(c.page.value, 1)
    mockMethod(AdminCollectionService, 'list', async () => ({
      code: 200,
      detail: { items: [], total: 0, page: 1, size: 20, count_unit: 'collections' }
    }))
    c.detail.value = parent('b'.repeat(32))
    c.target.value = c.detail.value.id
    mockMethod(AdminCollectionService, 'revoke', async (id) => {
      assert.equal(id, 'b'.repeat(32))
      return { code: 200, detail: { ...parent(id), state: 'revoked', cleanup_pending: true } }
    })
    await c.revoke()
    assert.equal(c.detail.value.state, 'revoked')
    assert.equal(c.detail.value.cleanup_pending, true)
    assert.equal(c.canRevoke.value, false)
  } finally {
    window.confirm = original
    stop()
  }
})

test('admin member selection and single mutation actions cannot bypass collection restrictions', async () => {
  const { controls: c, stop } = setup(useAdminFiles)
  try {
    const member = {
      id: 1,
      collection_id: 'a'.repeat(32),
      can_modify_share: false
    } as AdminFileViewItem
    const ordinary = { id: 2, collection_id: '', can_modify_share: true } as AdminFileViewItem
    c.tableData.value = [member, ordinary]
    c.toggleCurrentPageSelection()
    assert.deepEqual([...c.selectedFileIds.value], [2])
    assert.equal(c.isAllCurrentPageSelected.value, true)
    c.toggleFileSelection(1)
    assert.deepEqual([...c.selectedFileIds.value], [2])
    const remove = mockMethod(FileService, 'deleteAdminFile', async () => {
      throw new Error('must not call')
    })
    c.openEditModal(member)
    await c.deleteFile(1)
    assert.equal(c.showEditModal.value, false)
    assert.equal(remove.mock.callCount(), 0)
  } finally {
    stop()
  }
})

test('capacity snapshots preserve unlimited and unknown values and remain intact on refresh failure', async () => {
  const c = useCapacityOverview()
  const snapshot: CapacityOverview = {
    observed_at: '2026-10-15T00:00:00Z',
    business: { limit: 0, used: 7, reserved: 10, available: null },
    chunk_temporary: {
      limit: 16,
      reserved: 10,
      available: 6,
      confirmed_bytes: 5,
      physical_bytes: null
    },
    pending_files: { count: 1, accounted_bytes: 7 },
    pending_uploads: {
      count: 2,
      reserved_bytes: 10,
      temp_reserved_bytes: 10,
      physical_bytes: null
    },
    pending_collections: 0,
    local_references: 1
  }
  mockMethod(StatsService, 'getCapacity', async () => ({ code: 200, detail: snapshot }))
  await c.load()
  assert.deepEqual(c.snapshot.value, snapshot)
  mockMethod(StatsService, 'getCapacity', async () => {
    throw new Error('unavailable')
  })
  await c.load()
  assert.equal(c.failed.value, true)
  assert.deepEqual(c.snapshot.value, snapshot)
})

test('admin collection API uses fixed authenticated routes with explicit ids and bounded queries', async () => {
  const calls: unknown[] = []
  mockMethod(api, 'get', async (path, config) => {
    calls.push([path, config?.params])
    return { code: 200 }
  })
  mockMethod(api, 'post', async (path, body) => {
    calls.push([path, body])
    return { code: 200 }
  })
  const id = 'a'.repeat(32)
  await AdminCollectionService.list(2, '%_', 'expired')
  await AdminCollectionService.detail(id)
  await AdminCollectionService.revoke(id)
  await StatsService.getCapacity()
  assert.deepEqual(calls, [
    ['/admin/collection/list', { page: 2, size: 20, keyword: '%_', state: 'expired' }],
    ['/admin/collection/detail', { id }],
    ['/admin/collection/revoke', { id }],
    ['/admin/capacity', undefined]
  ])
})
