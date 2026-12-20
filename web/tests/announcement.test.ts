import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import './browser-env'
import { parseAnnouncementHtml, sanitizeAnnouncementHref } from '../src/utils/announcement'
import { useAlertStore } from '../src/stores/alertStore'
import { useConfigStore } from '../src/stores/configStore'

const webRoot = existsSync(resolve(process.cwd(), 'src'))
  ? process.cwd()
  : resolve(process.cwd(), 'web')

const webRequire = createRequire(resolve(webRoot, 'package.json'))
const { parse } = webRequire('vue/compiler-sfc') as typeof import('vue/compiler-sfc')

test('parseAnnouncementHtml parses FileCodeBoxR default announcement anchor cleanly', () => {
  const html =
    '欢迎使用 FileCodeBoxR，本程序开源于 <a href="https://github.com/OldDreamMoon/FileCodeBoxR" target="_blank" rel="noopener noreferrer">GitHub</a>，欢迎 Star 和 Fork。'
  assert.deepEqual(parseAnnouncementHtml(html), [
    { type: 'text', text: '欢迎使用 FileCodeBoxR，本程序开源于 ' },
    { type: 'link', text: 'GitHub', href: 'https://github.com/OldDreamMoon/FileCodeBoxR' },
    { type: 'text', text: '，欢迎 Star 和 Fork。' }
  ])
})

test('parseAnnouncementHtml supports inline formatting, line breaks, entities and nested anchor markup', () => {
  const html =
    '<strong>重要</strong>：<a href="https://example.com/a?x=1&amp;y=2" title="示例 &quot;链接&quot;">访问 <b>官网</b></a><br/>请查看 <code>v1.0.0</code> 说明\n1 < 2 &amp;&amp; 3 > 1'
  assert.deepEqual(parseAnnouncementHtml(html), [
    { type: 'strong', text: '重要' },
    { type: 'text', text: '：' },
    {
      type: 'link',
      text: '访问 官网',
      href: 'https://example.com/a?x=1&y=2',
      title: '示例 "链接"'
    },
    { type: 'break' },
    { type: 'text', text: '请查看 ' },
    { type: 'code', text: 'v1.0.0' },
    { type: 'text', text: ' 说明' },
    { type: 'break' },
    { type: 'text', text: '1 < 2 && 3 > 1' }
  ])
})

test('sanitizeAnnouncementHref allows safe URLs and rejects unsafe schemes and bypasses', () => {
  assert.equal(
    sanitizeAnnouncementHref('https://github.com/OldDreamMoon/FileCodeBoxR'),
    'https://github.com/OldDreamMoon/FileCodeBoxR'
  )
  assert.equal(sanitizeAnnouncementHref('http://example.com/notice'), 'http://example.com/notice')
  assert.equal(sanitizeAnnouncementHref('mailto:support@example.com'), 'mailto:support@example.com')
  assert.equal(sanitizeAnnouncementHref('/send'), '/send')

  for (const unsafe of [
    '',
    '   ',
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '//evil.example/phish',
    '/\\evil.example/phish',
    'https://user:pass@example.com/secret',
    'relative/path'
  ]) {
    assert.equal(sanitizeAnnouncementHref(unsafe), null, String(unsafe))
  }
})

test('parseAnnouncementHtml neutralizes XSS vectors without double-decoding entities', () => {
  const payload =
    '<script>alert(1)</script><style>body{display:none}</style><img src=x onerror=alert(1)>' +
    '<a href="&#x6a;avascript:alert(1)" onclick="steal()">安全文本 &amp;lt;tag&amp;gt;</a>'

  assert.deepEqual(parseAnnouncementHtml(payload), [
    { type: 'text', text: '安全文本 &lt;tag&gt;' }
  ])
  assert.deepEqual(parseAnnouncementHtml('<script>evil()</script>'), [])
})

test('configStore and alertStore deliver structured announcement once and keep plain alerts untouched', (t) => {
  setActivePinia(createPinia())
  const configStore = useConfigStore()
  const alertStore = useAlertStore()
  t.after(() => {
    for (const item of [...alertStore.alerts]) {
      alertStore.removeAlert(item.id)
    }
    alertStore.stopProgressTimer()
  })

  const announcement = configStore.applyRemoteConfig({
    notify_title: '系统通知',
    notify_content:
      '欢迎使用 FileCodeBoxR，<a href="https://github.com/OldDreamMoon/FileCodeBoxR" target="_blank">GitHub</a>'
  })
  assert.deepEqual(announcement, {
    title: '系统通知',
    content:
      '欢迎使用 FileCodeBoxR，<a href="https://github.com/OldDreamMoon/FileCodeBoxR" target="_blank">GitHub</a>'
  })

  // Same announcement is suppressed on subsequent loads.
  assert.equal(
    configStore.applyRemoteConfig({
      notify_title: '系统通知',
      notify_content:
        '欢迎使用 FileCodeBoxR，<a href="https://github.com/OldDreamMoon/FileCodeBoxR" target="_blank">GitHub</a>'
    }),
    null
  )

  alertStore.showAnnouncement(announcement!.title, announcement!.content, 10_000)
  alertStore.showAlert('<b>plain error</b>', 'error', 10_000)

  assert.equal(alertStore.alerts.length, 2)
  assert.equal(alertStore.alerts[0]!.title, '系统通知')
  assert.deepEqual(alertStore.alerts[0]!.segments, [
    { type: 'text', text: '欢迎使用 FileCodeBoxR，' },
    { type: 'link', text: 'GitHub', href: 'https://github.com/OldDreamMoon/FileCodeBoxR' }
  ])
  assert.equal(alertStore.alerts[1]!.segments, undefined)
  assert.equal(alertStore.alerts[1]!.message, '<b>plain error</b>')

  // Pausing and resuming keeps the alert alive until explicitly removed.
  const id = alertStore.alerts[0]!.id
  alertStore.pauseAlert(id)
  alertStore.resumeAlert(id)
  assert.equal(alertStore.alerts.some((item) => item.id === id), true)
})

test('AlertComponent renders safe anchor links without v-html and pauses countdown on hover', () => {
  const source = readFileSync(resolve(webRoot, 'src/components/common/AlertComponent.vue'), 'utf8')
  const { descriptor, errors } = parse(source)
  assert.deepEqual(errors, [])
  assert.ok(descriptor.template, 'AlertComponent must have a template')
  assert.ok(!source.includes('v-html'), 'AlertComponent must not use v-html')
  assert.ok(source.includes('target="_blank"'))
  assert.ok(source.includes('rel="noopener noreferrer"'))
  assert.ok(source.includes('@mouseenter="pauseAlert(alert.id)"'))
  assert.ok(source.includes('@mouseleave="resumeAlert(alert.id)"'))
})
