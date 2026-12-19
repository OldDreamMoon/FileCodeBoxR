import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextTick } from 'vue'
import { mockMethod } from './browser-env'
import { setup } from './vue-setup'
import {
  parsePickupLink,
  buildPickupWaitUrl,
  buildSentRecordQrValue,
  setShareConfigSource
} from '../src/utils/share-url'
import { useRetrieveFlow } from '../src/composables/useRetrieveFlow'
import {
  CollectionService,
  PickupService,
  FileService,
  selectFileWithClaim,
  DownloadClaimControl
} from '../src/services'
import type { ApiResponse, CollectionStatus } from '../src/types'

const id = 'a'.repeat(32)
const missing = () => Promise.reject({ response: { status: 404 } })

test('pickup links accept only exact local or configured public routes and preserve encoded identity', () => {
  setShareConfigSource(() => ({ site_url: 'https://public.test:8443' }))
  for (const base of ['/', '/box/']) {
    window.__FILECODEBOX__ = { base_path: base }
    for (const origin of ['https://front.test', 'https://public.test:8443']) {
      assert.deepEqual(parsePickupLink(`${origin}${base}#/?code=%41B123`), {
        code: 'AB123',
        publicationID: ''
      })
      assert.deepEqual(parsePickupLink(`${origin}${base}#/wait?code=12345&publication_id=${id}`), {
        code: '12345',
        publicationID: id
      })
      assert.deepEqual(parsePickupLink(`${origin}${base}#/?code=12345&publication_id=${id}`), {
        code: '12345',
        publicationID: id
      })
    }
    assert.equal(
      parsePickupLink(buildSentRecordQrValue({ retrieveCode: 'AB123', collectionId: id }))
        .publicationID,
      id
    )
  }
  window.__FILECODEBOX__ = { base_path: '/box/' }
  for (const value of [
    'https://evil.test/box/#/?code=12345',
    'https://front.test/#/?code=12345',
    'https://front.test/box/x/../#/?code=12345',
    'https://user:pass@front.test/box/#/?code=12345',
    `https://front.test/box/?publication_id=${id}#/?code=12345`,
    'https://front.test/box/share/download?code=12345&claim=secret',
    'https://front.test/box/#/delivery?code=12345',
    'https://front.test/box/#/?code=12345&code=ABCDE',
    `https://front.test/box/#/wait?code=12345&publication_id=${id}&publication%5fid=${id}`,
    'https://front.test/box/#/wait?code=12345',
    'https://front.test/box/#/?code=12345&publication_id=',
    'https://front.test/box/#/?code=%ZZ123',
    'javascript:12345',
    'https://front.test/box/#/?code=12345&claim=secret'
  ])
    assert.throws(() => parsePickupLink(value), undefined, value)
})

test('preparing a complete link never retrieves automatically and manual editing clears bound previews', async () => {
  const { controls: c, stop } = setup(useRetrieveFlow)
  try {
    const select = mockMethod(CollectionService, 'select', missing)
    c.prepareLink(buildPickupWaitUrl('12345', id))
    await nextTick()
    assert.equal(c.code.value, '12345')
    assert.equal(c.publicationID.value, id)
    assert.equal(select.mock.callCount(), 0)
    c.code.value = 'ABCDE'
    assert.equal(c.publicationID.value, '')
    assert.equal(c.collection.value, null)
    assert.equal(c.inspectedFile.value, null)
    c.prepareLink('https://evil.test/#/?code=12345')
    await c.handleSubmit()
    assert.equal(select.mock.callCount(), 0)
    assert.ok(c.error.value)
  } finally {
    stop()
  }
})

test('late collection or metadata responses cannot replace a newly prepared pickup identity', async () => {
  const { controls: c, stop } = setup(useRetrieveFlow)
  try {
    let finish!: (value: ApiResponse<CollectionStatus>) => void
    let signal: AbortSignal | undefined
    mockMethod(CollectionService, 'select', async (_code, _publication, abort) => {
      signal = abort
      return new Promise((done) => {
        finish = done
      })
    })
    const pickup = mockMethod(PickupService, 'status', missing)
    c.prepareLink(buildPickupWaitUrl('12345', id))
    const old = c.handleSubmit()
    c.code.value = 'ABCDE'
    assert.equal(signal?.aborted, true)
    finish({
      code: 200,
      detail: { id, code: '12345', state: 'ready', members: [] } as unknown as CollectionStatus
    })
    await old
    assert.equal(c.code.value, 'ABCDE')
    assert.equal(c.collection.value, null)
    assert.equal(pickup.mock.callCount(), 0)
    let metadata!: (value: unknown) => void
    mockMethod(
      FileService,
      'inspectFile',
      async () =>
        new Promise((done) => {
          metadata = done
        })
    )
    const inspection = c.inspectCode()
    c.code.value = '54321'
    metadata({ code: 200, detail: { code: 'ABCDE', name: 'old' } })
    await inspection
    assert.equal(c.inspectedFile.value, null)
    assert.equal(c.code.value, '54321')
  } finally {
    stop()
  }
})

test('bound pickup failures never fall back to code-only claims and successful claims carry original identity', async () => {
  const { controls: c, stop } = setup(useRetrieveFlow)
  try {
    mockMethod(CollectionService, 'select', missing)
    mockMethod(PickupService, 'status', missing)
    const select = mockMethod(
      FileService,
      'selectFile',
      async (code, token, _signal, publication) => {
        assert.equal(publication, id)
        return {
          code: 200,
          detail: {
            code,
            name: 'Text',
            text: '',
            content: '',
            size: 0,
            is_text: true,
            claim_protocol_version: 1,
            claim_token: token,
            claim_expires_at: new Date(Date.now() + 600000).toISOString()
          }
        }
      }
    )
    c.prepareLink(buildPickupWaitUrl('12345', id))
    await c.handleSubmit()
    assert.equal(select.mock.callCount(), 0)
    mockMethod(PickupService, 'status', async (code, publication) => {
      assert.equal(publication, id)
      return { code: 200, detail: { code, publication_id: id, state: 'ready', progress: 100 } }
    })
    await c.handleSubmit()
    assert.equal(select.mock.callCount(), 1)
    assert.equal(c.records.value.length, 1)
  } finally {
    stop()
  }
})

test('download claim retry storage separates original publications that reuse a short code', async () => {
  const tokens: string[] = []
  mockMethod(FileService, 'selectFile', async (code, token) => {
    tokens.push(token)
    return {
      code: 200,
      detail: {
        code,
        name: 'f',
        text: '',
        size: 0,
        claim_protocol_version: 1,
        claim_token: token,
        claim_expires_at: new Date(1900000000000).toISOString()
      }
    }
  })
  const control = new DownloadClaimControl()
  await selectFileWithClaim('12345', { publicationID: id, control })
  await selectFileWithClaim('12345', { publicationID: 'b'.repeat(32), control })
  await selectFileWithClaim('12345', { publicationID: id, control })
  assert.notEqual(tokens[0], tokens[1])
  assert.equal(tokens[0], tokens[2])
})
