import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AxiosError } from 'axios'
import { mockMethod } from './browser-env'
import api, { apiBaseURL, publicApiClient } from '../src/services/client'
import { FileService } from '../src/services/file'
import { DownloadClaimControl, selectFileWithClaim } from '../src/services/download-strategy'
import {
  readDownloadClaims,
  saveDownloadClaim,
  newDownloadClaim
} from '../src/utils/download-claim-storage'
import { uploadScope } from '../src/utils/upload-session-storage'
import { downloadReceivedRecord } from '../src/utils/download-action'

const scope = () => uploadScope(apiBaseURL)
const reply = (token: string, expiresAt = new Date(Date.now() + 20 * 60_000).toISOString()) => ({
  code: 200,
  detail: {
    code: '12345',
    name: 'Text',
    text: 'last-use text',
    content: 'last-use text',
    size: 13,
    is_text: true,
    claim_protocol_version: 1,
    claim_token: token,
    claim_expires_at: expiresAt,
    claim_active: true,
    expired_count: 0,
    used_count: 1
  }
})
const httpError = (status: number, code: string) =>
  new AxiosError(code, 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    data: { error: code },
    headers: {}
  } as never)

test('claim capability is saved before lost text response and reused on retries', async () => {
  const tokens: string[] = []
  mockMethod(FileService, 'selectFile', async (code, token) => {
    assert.equal(code, '12345')
    assert.equal(readDownloadClaims(scope())[0].capability, token)
    tokens.push(token)
    if (tokens.length === 1) throw new AxiosError('response lost', 'ERR_NETWORK')
    return reply(token)
  })
  const result = await selectFileWithClaim(' 12345 ')
  assert.equal(result.detail?.content, 'last-use text')
  assert.equal(new Set(tokens).size, 1)
  assert.match(tokens[0], /^c1\.\d{13}\.[a-f0-9]{64}$/)
  assert.equal(readDownloadClaims(scope())[0].expiresAt, result.detail?.claim_expires_at)
})

test('claim refresh restores the original last-use credential within its fixed deadline', async () => {
  const expires = new Date(Date.now() + 20 * 60_000).toISOString()
  mockMethod(FileService, 'selectFile', async (_code, token) => reply(token, expires))
  await selectFileWithClaim('12345')
  const original = readDownloadClaims(scope())[0]
  mockMethod(FileService, 'selectFile', async (_code, token) => {
    assert.equal(token, original.capability)
    return reply(token, expires)
  })
  const result = await selectFileWithClaim('12345')
  assert.equal(result.detail?.claim_expires_at, original.expiresAt)
  assert.equal(readDownloadClaims(uploadScope('https://upload.test/elsewhere/')).length, 0)
  assert.equal(readDownloadClaims(uploadScope('https://other.test/box/')).length, 0)
})

test('claim retries cannot silently extend the server deadline or replace a wrong token', async () => {
  const originalExpiry = new Date(Date.now() + 20 * 60_000).toISOString()
  mockMethod(FileService, 'selectFile', async (_code, token) => reply(token, originalExpiry))
  await selectFileWithClaim('12345')
  mockMethod(FileService, 'selectFile', async (_code, token) =>
    reply(token, new Date(Date.parse(originalExpiry) + 1000).toISOString())
  )
  await assert.rejects(selectFileWithClaim('12345'), /改变了本次领取期限/)
  assert.equal(readDownloadClaims(scope())[0].expiresAt, originalExpiry)
  mockMethod(FileService, 'selectFile', async () => reply(newDownloadClaim('12345').capability))
  await assert.rejects(selectFileWithClaim('12345'), /响应不完整/)
})

test('claim semantic errors do not retry or automatically spend a new retrieval', async () => {
  const tokens: string[] = []
  const select = mockMethod(FileService, 'selectFile', async (_code, token) => {
    tokens.push(token)
    throw httpError(403, 'DOWNLOAD_CREDENTIAL_INVALID')
  })
  await assert.rejects(selectFileWithClaim('12345'), /DOWNLOAD_CREDENTIAL_INVALID/)
  assert.equal(select.mock.callCount(), 1)
  await assert.rejects(selectFileWithClaim('12345'), /DOWNLOAD_CREDENTIAL_INVALID/)
  assert.equal(tokens[0], tokens[1])
})

test('server-confirmed expiry requires a later explicit attempt to create another claim', async () => {
  let expired = ''
  const select = mockMethod(FileService, 'selectFile', async (_code, token) => {
    expired = token
    throw httpError(410, 'DOWNLOAD_CLAIM_EXPIRED')
  })
  const control = new DownloadClaimControl()
  await assert.rejects(selectFileWithClaim('12345', { control }), /DOWNLOAD_CLAIM_EXPIRED/)
  assert.equal(select.mock.callCount(), 1)
  mockMethod(FileService, 'selectFile', async (_code, token) => {
    assert.notEqual(token, expired)
    return reply(token)
  })
  await selectFileWithClaim('12345', { control })
})

test('unanswered claims remain recoverable beyond the initialization window', () => {
  const now = Date.now()
  const record = newDownloadClaim('12345')
  assert.equal(saveDownloadClaim(scope(), record), true)
  mockMethod(Date, 'now', () => now + 16 * 60_000)
  assert.equal(readDownloadClaims(scope())[0].capability, record.capability)
})

test('claim storage is bounded without eviction and in-page recovery survives storage denial', async () => {
  const first = newDownloadClaim('0')
  saveDownloadClaim(scope(), first)
  for (let index = 1; index < 64; index++)
    saveDownloadClaim(scope(), newDownloadClaim(String(index)))
  assert.equal(saveDownloadClaim(scope(), newDownloadClaim('overflow')), false)
  assert.equal(readDownloadClaims(scope())[0].capability, first.capability)
  mockMethod(localStorage, 'setItem', () => {
    throw new Error('storage unavailable')
  })
  const control = new DownloadClaimControl()
  const expires = new Date(Date.now() + 20 * 60_000).toISOString()
  const tokens: string[] = []
  mockMethod(FileService, 'selectFile', async (_code, token) => {
    tokens.push(token)
    return reply(token, expires)
  })
  await selectFileWithClaim('12345', { control })
  await selectFileWithClaim('12345', { control })
  assert.equal(tokens[0], tokens[1])
})

test('claim header is transmitted by the API client without putting it in the select URL', async (t) => {
  const token = newDownloadClaim('12345').capability
  const originalAdapter = publicApiClient.defaults.adapter
  const originalAdminAdapter = api.defaults.adapter
  t.after(() => {
    publicApiClient.defaults.adapter = originalAdapter
    api.defaults.adapter = originalAdminAdapter
  })
  api.defaults.adapter = async () => {
    assert.fail('public selectFile unexpectedly used admin apiClient')
  }
  publicApiClient.defaults.adapter = async (config) => {
    assert.equal(config.url, '/share/select/')
    assert.equal(config.headers['X-Claim-Token'], token)
    assert.equal(config.headers.Authorization, undefined)
    assert.equal(config.data, '{"code":"12345"}')
    return { data: reply(token), status: 200, statusText: 'OK', headers: {}, config }
  }
  await FileService.selectFile('12345', token)
})

test('expired proxy download records stop locally without issuing a new claim', async () => {
  const open = mockMethod(window, 'open', () => {})
  await assert.rejects(
    downloadReceivedRecord({
      id: 1,
      code: '12345',
      filename: 'file.txt',
      size: '10 B',
      date: '',
      content: null,
      downloadUrl: '/share/download?code=12345&claim=old',
      downloadViaProxy: true,
      claimExpiresAt: new Date(Date.now() - 1).toISOString()
    }),
    /已到期/
  )
  assert.equal(open.mock.callCount(), 0)
})
