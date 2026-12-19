import { validDeliveryFilePolicy } from '@/utils/delivery-file-policy'
import { isAxiosError, type AxiosRequestConfig } from 'axios'
import { apiBaseURL, capabilityApiClient as deliveryClient } from './client'
import { hasValidStoredAdminSession, readStoredToken } from '@/utils/auth-storage'
import type { ApiResponse } from '@/types'
import type { DeliveryAccess, DeliveryBinding } from '@/types/delivery'
import {
  deliveryGrantActive,
  deliveryKey,
  readDeliveryAccess,
  saveDeliveryAccess
} from '@/utils/delivery-storage'
import { uploadScope } from '@/utils/upload-session-storage'
import { deliveryClientError } from '@/utils/delivery-errors'

// No administrator request/response interceptors. Delivery errors must never
// clear an administrator's separate login or retry with that login.
const refreshing = new Map<string, Promise<DeliveryAccess>>()

const responseDetail = <T>(response: ApiResponse<T>) => {
  if (response.code !== 200 || !response.detail)
    throw deliveryClientError('DELIVERY_RESPONSE_INVALID', '寄件授权响应不完整，请稍后重试。')
  return response.detail
}

export async function authorizeDelivery(code: string) {
  const response = await deliveryClient.post<ApiResponse<DeliveryAccess>>(
    '/api/ext/delivery/authorize',
    { code }
  )
  const access = responseDetail(response.data)
  if (!validDeliveryFilePolicy(access)) throw deliveryClientError('DELIVERY_RESPONSE_INVALID', 'Invalid file policy metadata')
  const persisted = saveDeliveryAccess(uploadScope(apiBaseURL), access)
  return { access, persisted }
}

export async function refreshDelivery(
  binding: DeliveryBinding,
  usedToken?: string
): Promise<DeliveryAccess> {
  const scope = uploadScope(apiBaseURL)
  const access = readDeliveryAccess(scope, binding)
  if (!access || !deliveryGrantActive(access)) {
    throw deliveryClientError(
      'DELIVERY_INVALID',
      '原寄件授权已到期，请重新输入寄件码；已有上传仍可查询或取消。'
    )
  }
  if (
    usedToken &&
    access.access_token !== usedToken &&
    Date.parse(access.access_expires_at) > Date.now() + 10_000
  )
    return access
  const key = `${scope}:${deliveryKey(binding)}`
  const active = refreshing.get(key)
  if (active) return active
  const pending = (async () => {
    const response = await deliveryClient.post<ApiResponse<DeliveryAccess>>(
      '/api/ext/delivery/refresh',
      {},
      {
        headers: { 'X-Delivery-Token': access.access_token }
      }
    )
    const updated = responseDetail(response.data)
    if (
      !validDeliveryFilePolicy(updated) ||
      updated.delivery_id !== binding.delivery_id ||
      updated.auth_version !== binding.auth_version ||
      Date.parse(updated.grant_expires_at) > Date.parse(binding.grant_expires_at)
    ) {
      throw deliveryClientError('DELIVERY_RESPONSE_INVALID', '寄件授权续期结果不匹配。')
    }
    // Preserve the lookup key of the original grant if an edit shortened it.
    // The signed token carries the stricter deadline; it cannot extend it again.
    const saved = {
      ...updated,
      effective_grant_expires_at: updated.grant_expires_at,
      grant_expires_at: binding.grant_expires_at
    }
    saveDeliveryAccess(scope, saved)
    return saved
  })().finally(() => refreshing.delete(key))
  refreshing.set(key, pending)
  return pending
}

export async function uploadRequest<T>(
  binding: DeliveryBinding | undefined,
  request: AxiosRequestConfig
): Promise<ApiResponse<T>> {
  if (!binding) {
    const adminHeader = hasValidStoredAdminSession()
      ? { Authorization: `Bearer ${readStoredToken()}` }
      : {}
    const response = await deliveryClient.request<ApiResponse<T>>({
      ...request,
      headers: {
        ...adminHeader,
        ...request.headers
      }
    })
    return response.data
  }
  let access = readDeliveryAccess(uploadScope(apiBaseURL), binding)
  if (access && !deliveryGrantActive(access)) {
    throw deliveryClientError(
      'DELIVERY_INVALID',
      '原寄件授权已到期，请重新输入寄件码；已有上传仍可查询或取消。'
    )
  }
  if (!access || Date.parse(access.access_expires_at) <= Date.now() + 30_000)
    access = await refreshDelivery(binding)
  const send = (current: DeliveryAccess) =>
    deliveryClient.request<ApiResponse<T>>({
      ...request,
      headers: {
        ...request.headers,
        Authorization: undefined,
        'X-Delivery-Token': current.access_token
      }
    })
  try {
    return (await send(access)).data
  } catch (error) {
    if (
      !isAxiosError(error) ||
      error.response?.status !== 401 ||
      error.response.data?.error !== 'DELIVERY_ACCESS_EXPIRED' ||
      request.signal?.aborted
    )
      throw error
    return (await send(await refreshDelivery(binding, access.access_token))).data
  }
}

// These endpoints are capability-only, including after grant revocation.
export async function uploadSessionRequest<T>(
  request: AxiosRequestConfig
): Promise<ApiResponse<T>> {
  return (await deliveryClient.request<ApiResponse<T>>(request)).data
}
