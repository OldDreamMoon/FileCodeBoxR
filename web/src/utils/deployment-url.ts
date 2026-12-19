export interface DeploymentConfig {
  base_path?: string
  site_url?: string
}

declare global {
  interface Window {
    __FILECODEBOX__?: DeploymentConfig
  }
}

export function normalizeBasePath(value: string): string {
  if (!value || value === '/') return '/'
  const path = value.replace(/\/$/, '')
  if (
    !/^\/[A-Za-z0-9._~/-]+$/.test(path) ||
    path.slice(1).split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new Error('部署路径格式不正确。')
  }
  return `${path}/`
}

export function pageBasePath(): string {
  const injected = window.__FILECODEBOX__?.base_path
  if (injected) return normalizeBasePath(injected)
  // Standalone frontend deployments and Vite use their own document base.
  const path = new URL(document.baseURI).pathname
  return normalizeBasePath(path.endsWith('/') ? path : path.slice(0, path.lastIndexOf('/') + 1))
}

export function resolveApiBase(configured: unknown, baseURI: string, basePath: string): string {
  const value = typeof configured === 'string' && configured.trim() ? configured.trim() : basePath
  const url = new URL(value, baseURI)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('API 地址格式不正确。')
  }
  return url.href.replace(/\/+$/, '')
}

export function validSiteOrigin(value: string): string {
  if (!value) return ''
  try {
    const url = new URL(value)
    if (
      ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
      !url.search && !url.hash && url.pathname === '/' && !/[\\%?#\s]/.test(value)
    ) return url.origin
  } catch { /* Invalid persisted configuration never becomes a link target. */ }
  throw new Error('分享域名必须是 HTTP/HTTPS 地址，且不含路径。')
}
