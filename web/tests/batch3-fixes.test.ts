import assert from 'node:assert/strict'
import { test } from 'node:test'
import { webcrypto } from 'node:crypto'
import JSZip from 'jszip'
import './browser-env'
import api, { capabilityApiClient, publicApiClient } from '../src/services/client'
import { FileService } from '../src/services/file'
import { uploadRequest } from '../src/services/delivery-client'
import {
  clearStoredAuth,
  readStoredToken,
  readTokenPayloadExpiration,
  writeStoredToken
} from '../src/utils/auth-storage'
import { parseStartTimestampMs } from '../src/composables/useDashboardStats'
import { decodeRecordBackup, encodeRecordBackup } from '../src/utils/sent-record-backup'
import { packFilesAsZip } from '../src/utils/file-processing'
import {
  bytesToFileSizeForm,
  saveTimeFormToSeconds,
  secondsToSaveTimeForm
} from '../src/utils/config-form'
import type { SentFileRecord } from '../src/types'

test('Base64URL JWT payload with - and _ decodes expiration without padding failure', () => {
  // Craft payload containing UTF-8 / bytes that emit '-' and '_' in Base64URL and require padding.
  const payloadObj = {
    sub: 'admin~user?>>test?_~',
    exp: 1893456000
  }
  const toBase64Url = (input: string) =>
    Buffer.from(input, 'utf-8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '')

  const jwt = `${toBase64Url('{"alg":"HS256","typ":"JWT"}')}.${toBase64Url(JSON.stringify(payloadObj))}.sig`
  assert.ok(jwt.split('.')[1]!.includes('-') || jwt.split('.')[1]!.includes('_'))
  assert.equal(readTokenPayloadExpiration(jwt), 1893456000)
})

test('publicApiClient omits stored admin Authorization and uploadRequest 401 does not clear admin session', async (t) => {
  const exp = Math.floor(Date.now() / 1000) + 3600
  writeStoredToken('admin-secret-jwt', exp)
  t.after(() => {
    clearStoredAuth()
  })

  const origPublic = publicApiClient.defaults.adapter
  const origCap = capabilityApiClient.defaults.adapter
  const origAdmin = api.defaults.adapter
  t.after(() => {
    publicApiClient.defaults.adapter = origPublic
    capabilityApiClient.defaults.adapter = origCap
    api.defaults.adapter = origAdmin
  })

  publicApiClient.defaults.adapter = async (config) => {
    assert.equal(config.headers.Authorization, undefined)
    return { data: { code: 200, detail: {} }, status: 200, statusText: 'OK', headers: {}, config }
  }
  await FileService.inspectFile('12345')

  capabilityApiClient.defaults.adapter = async (config) => {
    assert.equal(config.headers.Authorization, 'Bearer admin-secret-jwt')
    const err = Object.assign(new Error('Unauthorized upload session'), {
      isAxiosError: true,
      config,
      response: { status: 401, data: { code: 401, detail: 'expired upload token' }, headers: {}, statusText: 'Unauthorized' }
    })
    throw err
  }
  await assert.rejects(uploadRequest(null, { method: 'POST', url: '/chunk/upload/init' }))
  assert.equal(readStoredToken(), 'admin-secret-jwt')
})

test('parseStartTimestampMs normalizes JSON-quoted RFC3339, Unix seconds, and Unix milliseconds', () => {
  const expected = Date.parse('2026-12-19T10:00:00Z')
  assert.equal(parseStartTimestampMs('"2026-12-19T10:00:00Z"'), expected)
  assert.equal(parseStartTimestampMs('2026-12-19T10:00:00Z'), expected)
  assert.equal(parseStartTimestampMs(Math.floor(expected / 1000)), expected)
  assert.equal(parseStartTimestampMs(String(Math.floor(expected / 1000))), expected)
  assert.equal(parseStartTimestampMs(expected), expected)
  assert.equal(parseStartTimestampMs(''), null)
})

test('encodeRecordBackup skips legacy non-compliant retrieveCode records while exporting valid ones', async () => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
  const validRecord: SentFileRecord = {
    id: 1,
    filename: 'valid.txt',
    date: '2026-12-19',
    size: '12 B',
    expiration: '2026-12-20',
    retrieveCode: 'AB123',
    managementScope: 'https://box.example/',
    type: 'file'
  }
  const legacyInvalidCodeRecord: SentFileRecord = {
    ...validRecord,
    id: 2,
    filename: 'legacy-six-char.txt',
    retrieveCode: 'ABCDEF6'
  }

  const encoded = await encodeRecordBackup([legacyInvalidCodeRecord, validRecord], null)
  const decoded = await decodeRecordBackup(encoded)
  assert.equal(decoded.length, 1)
  assert.equal((decoded[0] as { filename?: string }).filename, 'valid.txt')

  await assert.rejects(encodeRecordBackup([legacyInvalidCodeRecord], null), { code: 'format' })
})

test('packFilesAsZip deduplicates colliding filenames without overwriting entries', async () => {
  const files = [
    new File(['first'], 'doc.txt', { type: 'text/plain' }),
    new File(['second'], 'doc.txt', { type: 'text/plain' }),
    new File(['third'], 'doc.txt', { type: 'text/plain' })
  ]
  const packed = await packFilesAsZip(files)
  const archive = await JSZip.loadAsync(await packed.arrayBuffer())
  const names = Object.keys(archive.files).sort()
  assert.deepEqual(names, ['doc (1).txt', 'doc (2).txt', 'doc.txt'])
  assert.equal(await archive.file('doc.txt')!.async('string'), 'first')
  assert.equal(await archive.file('doc (1).txt')!.async('string'), 'second')
  assert.equal(await archive.file('doc (2).txt')!.async('string'), 'third')
})

test('config-form helpers preserve zero unlimited save time and exact non-lossy file size units', () => {
  const zeroForm = secondsToSaveTimeForm(0)
  assert.equal(zeroForm.value, 0)
  assert.equal(saveTimeFormToSeconds(zeroForm.value, zeroForm.unit), 0)

  const exact2GB = bytesToFileSizeForm(2 * 1024 * 1024 * 1024)
  assert.deepEqual(exact2GB, { value: 2, unit: 'GB' })

  const exact1536MB = bytesToFileSizeForm(1536 * 1024 * 1024)
  assert.deepEqual(exact1536MB, { value: 1536, unit: 'MB' })
})
