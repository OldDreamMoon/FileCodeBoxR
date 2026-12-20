import type { AlertContentSegment } from '@/types'

const ALLOWED_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
}

type InlineTextStyle = 'text' | 'strong' | 'em' | 'code'

type ParsedTag =
  | { kind: 'comment'; end: number }
  | {
      kind: 'tag'
      name: string
      isClosing: boolean
      isSelfClosing: boolean
      rawAttrs: string
      end: number
    }

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase()
    if (lower.startsWith('#x')) {
      const codePoint = Number.parseInt(lower.slice(2), 16)
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : match
    }
    if (lower.startsWith('#')) {
      const codePoint = Number.parseInt(lower.slice(1), 10)
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : match
    }
    return NAMED_HTML_ENTITIES[lower] ?? match
  })
}

function readTag(source: string, start: number): ParsedTag | null {
  if (source[start] !== '<') return null

  if (source.startsWith('<!--', start)) {
    const endComment = source.indexOf('-->', start + 4)
    return {
      kind: 'comment',
      end: endComment === -1 ? source.length : endComment + 3
    }
  }

  let cursor = start + 1
  let isClosing = false
  if (source[cursor] === '/') {
    isClosing = true
    cursor++
  }

  const nameStart = cursor
  const firstChar = source[cursor]
  if (!firstChar || !/[A-Za-z]/.test(firstChar)) {
    return null
  }
  cursor++
  while (cursor < source.length && /[A-Za-z0-9:-]/.test(source[cursor]!)) {
    cursor++
  }
  const name = source.slice(nameStart, cursor).toLowerCase()

  const attrsStart = cursor
  let quote: '"' | "'" | null = null
  while (cursor < source.length) {
    const ch = source[cursor]!
    if (quote) {
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      let rawAttrs = source.slice(attrsStart, cursor).trim()
      let isSelfClosing = false
      if (!isClosing && rawAttrs.endsWith('/')) {
        isSelfClosing = true
        rawAttrs = rawAttrs.slice(0, -1).trim()
      }
      return {
        kind: 'tag',
        name,
        isClosing,
        isSelfClosing,
        rawAttrs,
        end: cursor + 1
      }
    }
    cursor++
  }

  return null
}

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const pattern = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(rawAttrs)) !== null) {
    const attrName = match[1]?.toLowerCase()
    if (!attrName) continue
    const rawValue = match[2] ?? match[3] ?? match[4] ?? ''
    attrs[attrName] = decodeHtmlEntities(rawValue)
  }
  return attrs
}

function stripTagsToPlainText(source: string): string {
  let result = ''
  let cursor = 0
  while (cursor < source.length) {
    const nextLt = source.indexOf('<', cursor)
    if (nextLt === -1) {
      result += source.slice(cursor)
      break
    }
    if (nextLt > cursor) {
      result += source.slice(cursor, nextLt)
    }
    const parsed = readTag(source, nextLt)
    if (!parsed) {
      result += '<'
      cursor = nextLt + 1
      continue
    }
    if (parsed.kind === 'tag' && parsed.name === 'br') {
      result += ' '
    }
    cursor = parsed.end
  }
  return decodeHtmlEntities(result)
}

export function sanitizeAnnouncementHref(rawHref: unknown): string | null {
  if (typeof rawHref !== 'string') return null
  const trimmed = rawHref.trim()
  if (!trimmed) return null

  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      return null
    }
  }

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
      return null
    }
    return trimmed
  }

  try {
    const parsed = new URL(trimmed)
    if (!ALLOWED_LINK_PROTOCOLS.has(parsed.protocol)) {
      return null
    }
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.hostname) {
      return null
    }
    if (parsed.username || parsed.password) {
      return null
    }
    return parsed.href
  } catch {
    return null
  }
}

function resolveInlineStyle(
  strongDepth: number,
  emDepth: number,
  codeDepth: number
): InlineTextStyle {
  if (codeDepth > 0) return 'code'
  if (strongDepth > 0) return 'strong'
  if (emDepth > 0) return 'em'
  return 'text'
}

function pushDecodedTextWithLineBreaks(
  segments: AlertContentSegment[],
  decodedText: string,
  style: InlineTextStyle
) {
  const parts = decodedText.split('\n')
  parts.forEach((part, index) => {
    if (index > 0) {
      segments.push({ type: 'break' })
    }
    if (!part) return
    const prev = segments[segments.length - 1]
    if (prev && prev.type === style) {
      prev.text += part
    } else {
      segments.push({ type: style, text: part })
    }
  })
}

function pushTextWithLineBreaks(
  segments: AlertContentSegment[],
  rawText: string,
  style: InlineTextStyle
) {
  pushDecodedTextWithLineBreaks(segments, decodeHtmlEntities(rawText), style)
}

function normalizeSegments(segments: AlertContentSegment[]): AlertContentSegment[] {
  const result: AlertContentSegment[] = []
  let consecutiveBreaks = 0

  for (const segment of segments) {
    if (segment.type === 'break') {
      if (result.length === 0 || consecutiveBreaks >= 2) {
        continue
      }
      consecutiveBreaks++
      result.push(segment)
      continue
    }

    consecutiveBreaks = 0
    const prev = result[result.length - 1]
    if (
      prev &&
      prev.type === segment.type &&
      (segment.type === 'text' ||
        segment.type === 'strong' ||
        segment.type === 'em' ||
        segment.type === 'code') &&
      (prev.type === 'text' ||
        prev.type === 'strong' ||
        prev.type === 'em' ||
        prev.type === 'code')
    ) {
      prev.text += segment.text
    } else {
      result.push(segment)
    }
  }

  while (result.length > 0 && result[result.length - 1]?.type === 'break') {
    result.pop()
  }

  return result
}

function findAnchorEnd(source: string, start: number): { innerEnd: number; nextCursor: number } {
  let cursor = start
  while (cursor < source.length) {
    const nextLt = source.indexOf('<', cursor)
    if (nextLt === -1) {
      return { innerEnd: source.length, nextCursor: source.length }
    }
    const parsed = readTag(source, nextLt)
    if (!parsed) {
      cursor = nextLt + 1
      continue
    }
    if (parsed.kind === 'tag' && parsed.name === 'a') {
      if (parsed.isClosing) {
        return { innerEnd: nextLt, nextCursor: parsed.end }
      }
      return { innerEnd: nextLt, nextCursor: nextLt }
    }
    cursor = parsed.end
  }
  return { innerEnd: source.length, nextCursor: source.length }
}

export function parseAnnouncementHtml(input: string): AlertContentSegment[] {
  if (!input || !input.trim()) {
    return []
  }

  const sanitizedSource = input
    .replace(/\r\n?/g, '\n')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')

  const segments: AlertContentSegment[] = []
  let cursor = 0
  let strongDepth = 0
  let emDepth = 0
  let codeDepth = 0

  while (cursor < sanitizedSource.length) {
    const nextLt = sanitizedSource.indexOf('<', cursor)
    if (nextLt === -1) {
      pushTextWithLineBreaks(
        segments,
        sanitizedSource.slice(cursor),
        resolveInlineStyle(strongDepth, emDepth, codeDepth)
      )
      break
    }

    if (nextLt > cursor) {
      pushTextWithLineBreaks(
        segments,
        sanitizedSource.slice(cursor, nextLt),
        resolveInlineStyle(strongDepth, emDepth, codeDepth)
      )
    }

    const parsed = readTag(sanitizedSource, nextLt)
    if (!parsed) {
      pushTextWithLineBreaks(
        segments,
        '<',
        resolveInlineStyle(strongDepth, emDepth, codeDepth)
      )
      cursor = nextLt + 1
      continue
    }

    if (parsed.kind === 'comment') {
      cursor = parsed.end
      continue
    }

    cursor = parsed.end

    if (parsed.name === 'br') {
      if (!parsed.isClosing) {
        segments.push({ type: 'break' })
      }
      continue
    }

    if (parsed.name === 'p' || parsed.name === 'div' || parsed.name === 'li') {
      if (parsed.isClosing) {
        segments.push({ type: 'break' })
      }
      continue
    }

    if (parsed.name === 'strong' || parsed.name === 'b') {
      if (!parsed.isSelfClosing) {
        strongDepth = parsed.isClosing ? Math.max(0, strongDepth - 1) : strongDepth + 1
      }
      continue
    }

    if (parsed.name === 'em' || parsed.name === 'i') {
      if (!parsed.isSelfClosing) {
        emDepth = parsed.isClosing ? Math.max(0, emDepth - 1) : emDepth + 1
      }
      continue
    }

    if (parsed.name === 'code') {
      if (!parsed.isSelfClosing) {
        codeDepth = parsed.isClosing ? Math.max(0, codeDepth - 1) : codeDepth + 1
      }
      continue
    }

    if (parsed.name === 'a' && !parsed.isClosing) {
      const attrs = parseAttributes(parsed.rawAttrs)
      const href = sanitizeAnnouncementHref(attrs.href)
      const title = attrs.title?.trim() || undefined

      if (parsed.isSelfClosing) {
        if (href) {
          segments.push({ type: 'link', text: href, href, ...(title ? { title } : {}) })
        }
        continue
      }

      const { innerEnd, nextCursor } = findAnchorEnd(sanitizedSource, cursor)
      const rawInner = sanitizedSource.slice(cursor, innerEnd)
      const label = stripTagsToPlainText(rawInner)
      cursor = nextCursor

      if (href) {
        const text = label.trim() ? label : href
        segments.push({ type: 'link', text, href, ...(title ? { title } : {}) })
      } else if (label) {
        pushDecodedTextWithLineBreaks(
          segments,
          label,
          resolveInlineStyle(strongDepth, emDepth, codeDepth)
        )
      }
    }
  }

  const normalized = normalizeSegments(segments)
  const hasVisibleContent = normalized.some((segment) =>
    segment.type === 'break' ? false : segment.text.trim().length > 0
  )
  return hasVisibleContent ? normalized : []
}
