import assert from 'node:assert/strict'
import { test } from 'node:test'
import zhCN from '../src/i18n/locales/zh-CN'
import enUS from '../src/i18n/locales/en-US'
import { formatDuration } from '../src/utils/common'

function flattenLocale(obj: Record<string, unknown>, prefix = ''): Map<string, string> {
  const result = new Map<string, string>()
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      for (const [nestedKey, nestedValue] of flattenLocale(
        value as Record<string, unknown>,
        path
      )) {
        result.set(nestedKey, nestedValue)
      }
    } else {
      assert.equal(typeof value, 'string', `locale leaf ${path} must be a string`)
      assert.ok((value as string).trim().length > 0, `locale leaf ${path} must be non-empty`)
      result.set(path, value as string)
    }
  }
  return result
}

test('zh-CN and en-US locales define identical non-empty key sets', () => {
  const zh = flattenLocale(zhCN as unknown as Record<string, unknown>)
  const en = flattenLocale(enUS as unknown as Record<string, unknown>)

  const onlyZh = [...zh.keys()].filter((key) => !en.has(key))
  const onlyEn = [...en.keys()].filter((key) => !zh.has(key))

  assert.deepEqual(onlyZh, [], `keys present only in zh-CN: ${onlyZh.join(', ')}`)
  assert.deepEqual(onlyEn, [], `keys present only in en-US: ${onlyEn.join(', ')}`)
  assert.ok(zh.size > 0)
})

test('critical admin login, settings, send expiration and duration keys resolve in both locales', () => {
  const zh = flattenLocale(zhCN as unknown as Record<string, unknown>)
  const en = flattenLocale(enUS as unknown as Record<string, unknown>)

  const requiredKeys = [
    'admin.login.title',
    'admin.login.password',
    'admin.login.passwordPlaceholder',
    'admin.login.loginButton',
    'admin.login.loggingIn',
    'admin.login.invalidPassword',
    'admin.login.passwordTooShort',
    'admin.login.loginFailed',
    'admin.login.noValidToken',
    'manage.settings.robotsFile',
    'manage.settings.s3AccessKeyId',
    'manage.settings.s3SecretAccessKey',
    'manage.settings.s3BucketName',
    'manage.settings.s3EndpointUrl',
    'manage.settings.s3RegionName',
    'manage.settings.s3SignatureVersion',
    'manage.settings.s3AddressingStyle',
    'manage.settings.s3AddressingAuto',
    'manage.settings.s3AddressingPath',
    'manage.settings.s3AddressingVirtual',
    'manage.settings.s3Hostname',
    'manage.settings.s3v2',
    'manage.settings.s3v4',
    'manage.settings.autoPlaceholder',
    'send.expiration.forever',
    'utils.time.forever',
    'utils.time.day',
    'utils.time.hour',
    'utils.time.minute',
    'utils.time.second'
  ]

  for (const key of requiredKeys) {
    assert.ok(zh.has(key), `zh-CN missing required key ${key}`)
    assert.ok(en.has(key), `en-US missing required key ${key}`)
  }

  const lookup = (map: Map<string, string>) => (key: string) => map.get(key) ?? key
  assert.equal(formatDuration(0, lookup(zh)), zh.get('utils.time.forever'))
  assert.equal(formatDuration(0, lookup(en)), en.get('utils.time.forever'))
  assert.equal(formatDuration(3600, lookup(zh)), `1${zh.get('utils.time.hour')}`)
  assert.equal(formatDuration(3600, lookup(en)), `1${en.get('utils.time.hour')}`)
})
