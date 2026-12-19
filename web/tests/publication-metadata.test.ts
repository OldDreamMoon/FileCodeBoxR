import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mockMethod } from './browser-env'
import { normalizePublicNote, publicNoteLength, uploadPublicNote, trustedChecksum } from '../src/utils/publication-metadata'
import { FileService } from '../src/services/file'
import { PresignUploadService } from '../src/services/presign-upload'
import { CollectionService } from '../src/services/collection'
import { uploadChunkedFile, ChunkUploadControl } from '../src/services/upload-strategy'
import { uploadPresignedFile } from '../src/services/presign-strategy'
import { uploadCollection } from '../src/services/collection-strategy'
import { calculateFileHash, calculateCompleteFileHash } from '../src/utils/file-processing'
import { newUploadCapability, savePendingUpload, readPendingUploads, uploadScope } from '../src/utils/upload-session-storage'
import { apiBaseURL } from '../src/services/client'
import { copyFileChecksum } from '../src/utils/checksum-actions'

test('public notes normalize newlines, count code points and preserve literal text', () => {
  assert.equal(normalizePublicNote(' <script>\r\n😀\r '), ' <script>\n😀\n ')
  assert.equal(publicNoteLength('😀'.repeat(1000)), 1000)
  assert.equal(uploadPublicNote('😀'.repeat(1000)), '😀'.repeat(1000))
  assert.throws(() => uploadPublicNote('😀'.repeat(1001)), { code: 'PUBLIC_NOTE_INVALID' })
  assert.throws(() => uploadPublicNote('\ud800'), { code: 'PUBLIC_NOTE_INVALID' })
  assert.equal(uploadPublicNote('a\r\nb', { publicNote: 'a\nb' }), 'a\nb')
  assert.equal(uploadPublicNote('', {}), '')
  assert.throws(() => uploadPublicNote('new', {}), { code: 'PUBLIC_NOTE_CONFLICT' })
})

for (const kind of ['chunk', 'presign'] as const) {
  test(`${kind} resume refuses changed notes before any network request or replacement credential`, async () => {
    const file = new File(['data'], 'resume.txt')
    const scope = uploadScope(apiBaseURL)
    const record = { kind, publicNote: 'original\nnote', capability: newUploadCapability(), fileName: file.name, fileSize: file.size,
      fingerprint: await (kind === 'chunk' ? calculateFileHash(file) : calculateCompleteFileHash(file)),
      requestedChunkSize: kind === 'chunk' ? 5 * 1024 * 1024 : 0, createdAt: Date.now(), expireValue: 1, expireStyle: 'day' }
    assert.equal(savePendingUpload(scope, record), true)
    let requests = 0
    const fail = async () => { requests++; throw new Error('unexpected request') }
    mockMethod(FileService, 'getChunkStatus', fail)
    mockMethod(FileService, 'initChunkUpload', fail)
    mockMethod(PresignUploadService, 'getUploadStatus', fail)
    mockMethod(PresignUploadService, 'initUpload', fail)
    const upload = kind === 'chunk' ? uploadChunkedFile : uploadPresignedFile
    await assert.rejects(upload(file, { publicNote: 'changed', expireValue: 1, expire_style: 'day' }), { code: 'PUBLIC_NOTE_CONFLICT' })
    assert.equal(requests, 0)
    assert.deepEqual(readPendingUploads(scope), [record])
  })
}

test('collection resume refuses changed parent note without querying or replacing members', async () => {
  const files = [new File(['a'], 'a.txt'), new File(['b'], 'b.txt')]
  const control = new ChunkUploadControl()
  control.collection = { publicNote: 'original', capability: newUploadCapability(), managementToken: 'm1.' + 'a'.repeat(64), createdAt: Date.now(),
    expireValue: 1, expireStyle: 'day', members: await Promise.all(files.map(async file => ({ capability: newUploadCapability(),
      fileName: file.name, fileSize: file.size, fingerprint: await calculateCompleteFileHash(file), requestedChunkSize: 1024, createdAt: Date.now() }))) }
  const original = JSON.stringify(control.collection)
  const query = mockMethod(CollectionService, 'current', async () => { throw new Error('unexpected query') })
  await assert.rejects(uploadCollection(files, { control, publicNote: 'changed', expireValue: 1, expire_style: 'day', enable_chunk: true }), { code: 'PUBLIC_NOTE_CONFLICT' })
  assert.equal(query.mock.callCount(), 0)
  assert.equal(JSON.stringify(control.collection), original)
})

test('checksum display accepts only the API checksum contract and copies the exact digest', async () => {
  const value = '3a6eb0790f39ac87c94f3856b2dd2c5d110e6811602261a9a923d3bb23adc8b7'
  for (const input of [undefined, null, value, { file_hash: value }, { algorithm: 'MD5', value }, { algorithm: 'SHA-256', value: value.toUpperCase() }]) {
    assert.equal(trustedChecksum(input), null)
  }
  const checksum = trustedChecksum({ algorithm: 'SHA-256', value })!
  let copied = ''
  Object.assign(document, { hasFocus: () => true })
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { copied = text } } })
  try {
    assert.equal(await copyFileChecksum(checksum, { showMsg: false }), true)
    assert.equal(copied, value)
  } finally {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous)
    else Reflect.deleteProperty(navigator, 'clipboard')
  }
})
