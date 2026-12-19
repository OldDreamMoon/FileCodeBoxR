import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  escapeHtmlText,
  renderMarkdownPreview,
  setMarkdownRendererImporterForTest,
  type MarkdownRendererDeps
} from '../src/utils/content-preview'

test('renderMarkdownPreview escapes raw HTML on renderer failure and recovers after transient import error', async () => {
  let attempts = 0
  const payload = `<img src=x onerror="alert('xss')">&<script>steal()</script>`

  const fakeDeps: MarkdownRendererDeps = {
    marked: (async (input: string) => `<p>${input}</p>`) as unknown as MarkdownRendererDeps['marked'],
    DOMPurify: {
      addHook: () => {},
      sanitize: (_html: string, config?: { ALLOWED_TAGS?: string[]; ALLOWED_URI_REGEXP?: RegExp }) => {
        assert.ok(config?.ALLOWED_TAGS && !config.ALLOWED_TAGS.includes('img'), 'img tag must not be allowed')
        assert.ok(config?.ALLOWED_URI_REGEXP?.test('https://example.com'), 'https link allowed')
        assert.ok(!config?.ALLOWED_URI_REGEXP?.test('javascript:alert(1)'), 'javascript URI rejected')
        return '<p>safe</p>'
      }
    } as unknown as MarkdownRendererDeps['DOMPurify']
  }

  setMarkdownRendererImporterForTest(async () => {
    attempts++
    if (attempts === 1) throw new Error('chunk load failed')
    return fakeDeps
  })

  try {
    const fallback = await renderMarkdownPreview(payload)
    assert.ok(fallback.startsWith('<pre '), 'fallback must wrap in <pre>')
    assert.ok(!fallback.includes('<img'), 'fallback must not leak raw <img> tag')
    assert.ok(!fallback.includes('<script>'), 'fallback must not leak raw <script> tag')
    assert.ok(fallback.includes(escapeHtmlText(payload)), 'fallback must contain escaped text')

    // Second call must retry dynamic import rather than staying stuck on the rejected promise.
    const recovered = await renderMarkdownPreview('hello')
    assert.equal(recovered, '<p>safe</p>')
    assert.equal(attempts, 2)
  } finally {
    setMarkdownRendererImporterForTest()
  }
})
