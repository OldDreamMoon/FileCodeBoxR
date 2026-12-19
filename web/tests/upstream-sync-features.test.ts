import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { normalizeBackgroundUrl } from '../src/utils/site-background'
import enUS from '../src/i18n/locales/en-US'
import zhCN from '../src/i18n/locales/zh-CN'

const webRoot = existsSync(resolve(process.cwd(), 'src'))
  ? process.cwd()
  : resolve(process.cwd(), 'web')

const webRequire = createRequire(resolve(webRoot, 'package.json'))
const { compileScript, parse } = webRequire('vue/compiler-sfc') as typeof import('vue/compiler-sfc')

const readWebFile = (relPath: string) => readFileSync(resolve(webRoot, relPath), 'utf8')

test('normalizeBackgroundUrl accepts http(s) URLs and same-origin absolute paths', () => {
  assert.equal(normalizeBackgroundUrl(' https://example.com/bg.jpg '), 'https://example.com/bg.jpg')
  assert.equal(normalizeBackgroundUrl('http://example.com/a.png?x=1'), 'http://example.com/a.png?x=1')
  assert.equal(normalizeBackgroundUrl('/assets/bg.webp'), '/assets/bg.webp')
})

test('normalizeBackgroundUrl rejects empty, non-http, credentials and CSS breakout values', () => {
  for (const value of [
    '',
    '   ',
    null,
    undefined,
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    '//evil.example/bg.jpg',
    'https://example.com/a.jpg")',
    "https://example.com/a'.jpg",
    'https://example.com/a b.jpg',
    'https://example.com/a;jpg',
    'https://example.com/a<script>.jpg',
    'https://example.com/a\njpg',
    'https://user:pass@example.com/bg.jpg',
    'relative/bg.jpg',
    `https://example.com/${'a'.repeat(2050)}.jpg`
  ]) {
    assert.equal(normalizeBackgroundUrl(value), '', String(value))
  }
})

test('RetrieveForm optional keypad preserves native inputs, paste handler and form submission', () => {
  const { descriptor, errors } = parse(readWebFile('src/components/common/RetrieveForm.vue'))
  assert.deepEqual(errors, [])
  assert.ok(descriptor.template, 'RetrieveForm must have a template')
  const { bindings } = compileScript(descriptor, { id: 'retrieve-keypad' })

  interface AstNode {
    tag?: string
    children?: AstNode[]
    props?: Array<{
      name: string
      value?: { content?: string }
      arg?: { content?: string }
      exp?: { content?: string }
    }>
  }

  const walk = (node: AstNode): AstNode[] => [node, ...(node.children ?? []).flatMap(walk)]
  const nodes = walk(descriptor.template.ast as unknown as AstNode)
  const attr = (node: AstNode | undefined, name: string) =>
    node?.props?.find((p) => p.name === name)?.value?.content
  const directive = (node: AstNode | undefined, name: string, arg?: string) =>
    node?.props?.find((p) => p.name === name && (arg === undefined || p.arg?.content === arg))
      ?.exp?.content

  const input = nodes.find((node) => node.tag === 'input')
  const fieldset = nodes.find((node) => node.tag === 'fieldset')
  const buttons = nodes.filter((node) => node.tag === 'button')

  assert.ok(bindings?.appendKeypadKey)
  assert.ok(bindings?.eraseKeypadKey)
  assert.equal(attr(input, 'inputmode'), 'text')
  assert.match(directive(input, 'on', 'paste') ?? '', /^handlePaste/)
  assert.equal(directive(fieldset, 'show'), 'keypadOpen')
  assert.equal(directive(fieldset, 'bind', 'disabled'), 'inputStatusLocked')

  const disclosure = buttons.find((node) => directive(node, 'bind', 'aria-expanded'))
  assert.equal(directive(disclosure, 'bind', 'aria-expanded'), 'keypadOpen')
  assert.equal(directive(disclosure, 'bind', 'aria-controls'), directive(fieldset, 'bind', 'id'))
  assert.equal(attr(disclosure, 'type'), 'button')

  const keyButton = buttons.find((node) => directive(node, 'for') === 'key in keypadKeys')
  assert.equal(attr(keyButton, 'type'), 'button')
  assert.equal(directive(keyButton, 'on', 'click'), 'appendKeypadKey(key)')
  assert.equal(buttons.filter((node) => attr(node, 'type') === 'submit').length, 1)
})

test('DashboardView MetricProgress uses theme-aware classes', () => {
  const source = readWebFile('src/views/manage/DashboardView.vue')
  assert.ok(!source.includes('tone="zinc"'), 'MetricProgress should not hardcode tone="zinc"')
  assert.ok(!source.includes('bg-zinc-500'), 'MetricProgress should not hardcode bg-zinc-500')
  assert.ok(source.includes('bg-[rgb(var(--color-surface-muted))]'))
  assert.ok(source.includes('bg-[rgb(var(--color-accent))]'))
})

test('background and keypad i18n keys exist in both zh-CN and en-US', () => {
  for (const locale of [zhCN, enUS]) {
    assert.ok(locale.manage.settings.backgroundImage)
    assert.ok(locale.manage.settings.backgroundImagePlaceholder)
    assert.ok(locale.manage.settings.backgroundImageHelp)
    assert.ok(locale.retrieve.keypad.label)
    assert.ok(locale.retrieve.keypad.show)
    assert.ok(locale.retrieve.keypad.hide)
    assert.ok(locale.retrieve.keypad.toLetters)
    assert.ok(locale.retrieve.keypad.toDigits)
    assert.ok(locale.retrieve.keypad.delete)
  }
})
