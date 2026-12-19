import './browser-env'
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { normalizeBasePath, pageBasePath, resolveApiBase, validSiteOrigin } from '../src/utils/deployment-url'
import { apiBaseURL } from '../src/services/client'
import {
  buildAbsoluteUrl, buildRetrieveUrl, buildWgetCommand, buildSentRecordQrValue, buildReceivedRecordQrValue,
  setShareConfigSource
} from '../src/utils/share-url'

beforeEach(() => {
  window.__FILECODEBOX__ = undefined
  Object.assign(window, { location: new URL('https://front.test/box/') })
  Object.assign(document, { baseURI: 'https://front.test/box/' })
  setShareConfigSource(() => window.__FILECODEBOX__ ?? {})
})

test('one frontend artifact selects root or prefixed API without using the sharing origin', () => {
  assert.equal(resolveApiBase('', 'http://inside.test:12345/', '/'), 'http://inside.test:12345')
  assert.equal(resolveApiBase(undefined, 'https://inside.test:8443/box/', '/box/'), 'https://inside.test:8443/box')
  assert.equal(resolveApiBase('https://api.test:9443/upload/', 'https://front.test/app/', '/app/'), 'https://api.test:9443/upload')
  assert.equal(resolveApiBase('/api-box/', 'https://front.test/app/', '/app/'), 'https://front.test/api-box')
  for (const invalid of ['javascript:alert(1)', 'https://user:pass@api.test/', 'https://api.test/?x=1']) {
    assert.throws(() => resolveApiBase(invalid, 'https://front.test/', '/'))
  }
})

test('relative assets and hash navigation use the injected base before public-config loading', () => {
  window.__FILECODEBOX__ = { base_path: '/box/' }
  assert.equal(pageBasePath(), '/box/')
  assert.equal(buildRetrieveUrl('A&B'), 'https://front.test/box/#/?code=A%26B')
  window.__FILECODEBOX__ = { base_path: '/' }
  assert.equal(buildRetrieveUrl('ROOT'), 'https://front.test/#/?code=ROOT')
  window.__FILECODEBOX__ = undefined
  Object.assign(document, { baseURI: 'https://front.test/custom/index.html' })
  assert.equal(pageBasePath(), '/custom/')
  for (const invalid of ['/box//', '/box/../', '/box/%2f', '//box', 'box']) assert.throws(() => normalizeBasePath(invalid))
})

test('live sharing-domain changes affect links and QR without changing API credentials scope', () => {
  const config = { site_url: 'https://public.test:8443' }
  setShareConfigSource(() => config)
  assert.equal(buildRetrieveUrl('CODE'), 'https://public.test:8443/box/#/?code=CODE')
  assert.equal(buildSentRecordQrValue({ retrieveCode: 'CODE' }), buildRetrieveUrl('CODE'))
  assert.equal(buildReceivedRecordQrValue({ code: 'CODE', downloadUrl: '/box/share/download?code=CODE&claim=C' }), 'https://public.test:8443/box/share/download?code=CODE&claim=C')
  assert.equal(buildReceivedRecordQrValue({ code: 'CODE', downloadUrl: 'https://cloud.test/o?sig=S' }), 'https://cloud.test/o?sig=S')
  config.site_url = 'http://new.test:8080'
  assert.equal(buildRetrieveUrl('CODE'), 'http://new.test:8080/box/#/?code=CODE')
  assert.equal(apiBaseURL, 'https://upload.test/box')
  config.site_url = ''
  assert.equal(buildRetrieveUrl('CODE'), 'https://front.test/box/#/?code=CODE')
})

test('proxy response paths retain one prefix and signed cloud URLs retain exact query bytes', () => {
  assert.equal(buildAbsoluteUrl('/box/share/download?code=A&claim=B'), 'https://upload.test/box/share/download?code=A&claim=B')
  assert.equal(buildAbsoluteUrl('share/download?code=A'), 'https://upload.test/box/share/download?code=A')
  const cloud = 'https://cloud.test:8443/a?sig=a%2Fb%3D&name=x%20y'
  assert.equal(buildAbsoluteUrl(cloud), cloud)
  assert.throws(() => buildAbsoluteUrl('javascript:alert(1)'))
})

test('wget uses the public API prefix and preserves arbitrary filenames as one shell argument', () => {
  setShareConfigSource(() => ({ site_url: 'https://public.test:8443' }))
  const filename = "--name's $(printf expanded) `printf expanded`\nnext.txt"
  const command = buildWgetCommand('A&B', filename)
  // Parse with an actual POSIX shell in the guarded remote runner. set only
  // assigns argv; it never executes wget or makes a network request.
  const parsed = execFileSync('sh', ['-c', `set -- ${command}; printf '%s\\0' "$@"`]).toString().split('\0').slice(0, -1)
  assert.deepEqual(parsed, ['wget', `--output-document=${filename}`, '--', 'https://public.test:8443/box/share/select/?code=A%26B'])
})

test('public sharing origins reject paths, credentials and non-HTTP schemes', () => {
  assert.equal(validSiteOrigin('https://public.test:443/'), 'https://public.test')
  assert.equal(validSiteOrigin('http://[::1]:8080'), 'http://[::1]:8080')
  for (const value of ['https://a.test/box/', 'https://a.test?', 'https://a.test#', 'https://user@a.test', '//a.test', 'file:///tmp', 'https://a.test\\@b.test']) {
    assert.throws(() => validSiteOrigin(value))
  }
})
