export const localDeadlineInput = (value: string | null) => {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19)
}

export type ShareAdjustmentRequest = { expired_at: string } | { total_count: number }

export function shareAdjustmentRequest(mode: string, deadline: string, total: number): ShareAdjustmentRequest {
  if (mode === 'time') {
    const date = new Date(deadline)
    if (Number.isFinite(date.getTime())) return { expired_at: date.toISOString() }
  } else if (mode === 'count' && Number.isSafeInteger(total) && total >= 0) {
    return { total_count: total }
  }
  throw new Error('SHARE_ADJUSTMENT_INVALID')
}
