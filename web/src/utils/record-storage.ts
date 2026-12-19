export function readStoredRecords<T>(key: string): T[] {
  if (typeof window === 'undefined') return []

  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []

    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

export function writeStoredRecords<T>(key: string, records: T[]) {
  if (typeof window === 'undefined') return false

  try {
    localStorage.setItem(key, JSON.stringify(records))
    return true
  } catch {
    // 本地存储不可用时保持内存记录，不影响当前会话。
    return false
  }
}

export function compareStoredRecords<T>(key: string, records: T[]): 'match' | 'changed' | 'unavailable' {
  try {
    const persisted: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return JSON.stringify(persisted) === JSON.stringify(records) ? 'match' : 'changed'
  } catch { return 'unavailable' }
}
