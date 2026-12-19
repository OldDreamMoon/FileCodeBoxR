const UNSAFE_CHARS = /["'()\\;\s<>]/

function hasControlChar(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

/** 仅接受 http(s) 完整 URL 或站内绝对路径（兼容旧配置），并拒绝可能逃逸 CSS url() 的字符。 */
export function normalizeBackgroundUrl(value: unknown): string {
  const url = String(value ?? '').trim()
  if (!url || url.length > 2048 || UNSAFE_CHARS.test(url) || hasControlChar(url)) return ''
  if (url.startsWith('/') && !url.startsWith('//')) return url
  try {
    const parsed = new URL(url)
    if (parsed.username || parsed.password) return ''
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? url : ''
  } catch {
    return ''
  }
}
