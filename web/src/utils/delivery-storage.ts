import { validDeliveryFilePolicy } from './delivery-file-policy'
import type { DeliveryAccess, DeliveryBinding } from '@/types/delivery'
import { readStoredRecords, writeStoredRecords } from './record-storage'

const memory = new Map<string, DeliveryAccess[]>()
export const DELIVERY_UPDATED = 'filecodebox:delivery:updated'

export const deliveryKey = (binding?: DeliveryBinding) =>
  binding
    ? `${binding.delivery_id}:${binding.auth_version}:${Date.parse(binding.grant_expires_at)}`
    : ''

export const validDeliveryBinding = (value?: DeliveryBinding) =>
  value === undefined ||
  (Number.isSafeInteger(value?.delivery_id) &&
    value.delivery_id > 0 &&
    Number.isSafeInteger(value?.auth_version) &&
    value.auth_version > 0 &&
    Number.isFinite(Date.parse(value?.grant_expires_at)))

export const deliveryBinding = (access: DeliveryAccess): DeliveryBinding => ({
  delivery_id: access.delivery_id,
  auth_version: access.auth_version,
  grant_expires_at: access.grant_expires_at
})

export const deliveryGrantActive = (
  binding?: DeliveryBinding & { effective_grant_expires_at?: string },
  now = Date.now()
) =>
  Boolean(
    binding && Date.parse(binding.effective_grant_expires_at || binding.grant_expires_at) > now
  )

export const readDeliveryAccesses = (scope: string): DeliveryAccess[] => {
  const stored = readStoredRecords<DeliveryAccess>(`filecodebox:delivery:v1:${scope}`)
  const merged = new Map<string, DeliveryAccess>()
  for (const access of [...stored, ...(memory.get(scope) ?? [])]) {
    if (
      !access ||
      !validDeliveryBinding(access) ||
      !validDeliveryFilePolicy(access) ||
      typeof access.access_token !== 'string' ||
      access.access_token.length > 2048 ||
      !Number.isFinite(Date.parse(access.access_expires_at)) ||
      (access.effective_grant_expires_at !== undefined &&
        (!Number.isFinite(Date.parse(access.effective_grant_expires_at)) ||
          Date.parse(access.effective_grant_expires_at) > Date.parse(access.grant_expires_at)))
    )
      continue
    merged.set(deliveryKey(access), access)
  }
  return [...merged.values()].slice(-20)
}

export const readDeliveryAccess = (scope: string, binding: DeliveryBinding | string) =>
  readDeliveryAccesses(scope).find(
    (access) =>
      deliveryKey(access) === (typeof binding === 'string' ? binding : deliveryKey(binding))
  )

export const saveDeliveryAccess = (scope: string, access: DeliveryAccess) => {
  const entries = readDeliveryAccesses(scope).filter(
    (item) => deliveryKey(item) !== deliveryKey(access)
  )
  entries.push(access)
  memory.set(scope, entries.slice(-20))
  const saved = writeStoredRecords(`filecodebox:delivery:v1:${scope}`, entries.slice(-20))
  window.dispatchEvent(new Event(DELIVERY_UPDATED))
  return saved
}
