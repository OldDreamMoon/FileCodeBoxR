import { getErrorMessage } from './common'

const codes = new Set([
  'DELIVERY_FILE_POLICY_INVALID', 'DELIVERY_FILE_POLICY_DENIED',
  'DELIVERY_BATCH_CONFLICT', 'DELIVERY_BATCH_EXPIRED', 'DELIVERY_NOT_FOUND', 'DELIVERY_OPERATION_FAILED',
  'DELIVERY_ACCESS_EXPIRED',
  'DELIVERY_INVALID',
  'DELIVERY_SESSION_MISMATCH',
  'DELIVERY_BACKEND_UNAVAILABLE',
  'DELIVERY_QUOTA_EXHAUSTED',
  'DELIVERY_INPUT_INVALID',
  'DELIVERY_EDIT_CONFLICT',
  'DELIVERY_RESPONSE_INVALID'
])

export const deliveryClientError = (code: string, message: string) =>
  Object.assign(new Error(message), { code })

export function deliveryErrorMessage(
  error: unknown,
  translate: (key: string) => string,
  fallback: string
) {
  const failure = error as { code?: string; response?: { data?: { error?: string } } } | undefined
  const code = failure?.response?.data?.error || failure?.code
  if (code === 'PUBLIC_NOTE_INVALID' || code === 'PUBLIC_NOTE_CONFLICT') return translate(`publication.errors.${code}`)
  return code && codes.has(code)
    ? translate(`delivery.errors.${code}`)
    : getErrorMessage(error, fallback)
}
