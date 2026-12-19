const MARKDOWN_ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'em',
  'u',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'a'
]

const MARKDOWN_ALLOWED_ATTR = ['href', 'title', 'class', 'target', 'rel']

type MarkedRenderer = typeof import('marked')['marked']
type DOMPurifyModule = typeof import('dompurify')['default']
export type MarkdownRendererDeps = {
  marked: MarkedRenderer
  DOMPurify: DOMPurifyModule
}

let markdownRendererLoader: Promise<MarkdownRendererDeps> | null = null
let anchorHookRegistered = false

export function escapeHtmlText(content: string): string {
  return content
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const formatPlainTextFallback = (content: string): string =>
  `<pre class="whitespace-pre-wrap break-words">${escapeHtmlText(content)}</pre>`

const defaultImportRenderer = (): Promise<MarkdownRendererDeps> =>
  Promise.all([import('marked'), import('dompurify')]).then(
    ([markedModule, domPurifyModule]) => ({
      marked: markedModule.marked,
      DOMPurify: domPurifyModule.default
    })
  )

let rendererImporter: () => Promise<MarkdownRendererDeps> = defaultImportRenderer

export function setMarkdownRendererImporterForTest(
  importer?: () => Promise<MarkdownRendererDeps>
) {
  rendererImporter = importer ?? defaultImportRenderer
  markdownRendererLoader = null
  anchorHookRegistered = false
}

const loadMarkdownRenderer = async (): Promise<MarkdownRendererDeps> => {
  if (!markdownRendererLoader) {
    markdownRendererLoader = rendererImporter().catch((error) => {
      markdownRendererLoader = null
      throw error
    })
  }
  return markdownRendererLoader
}

export async function renderMarkdownPreview(content: string): Promise<string> {
  try {
    const { marked, DOMPurify } = await loadMarkdownRenderer()
    if (!anchorHookRegistered && typeof DOMPurify.addHook === 'function') {
      DOMPurify.addHook('afterSanitizeAttributes', (node) => {
        if (node.tagName === 'A') {
          node.setAttribute('target', '_blank')
          node.setAttribute('rel', 'noopener noreferrer')
        }
      })
      anchorHookRegistered = true
    }
    const rawHtml = await marked(content)
    return DOMPurify.sanitize(rawHtml, {
      ALLOWED_TAGS: MARKDOWN_ALLOWED_TAGS,
      ALLOWED_ATTR: MARKDOWN_ALLOWED_ATTR,
      ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|#)/i
    })
  } catch (error) {
    console.error('Markdown 渲染失败:', error)
    return formatPlainTextFallback(content)
  }
}
