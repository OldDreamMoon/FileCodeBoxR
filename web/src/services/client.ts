import { pageBasePath, resolveApiBase } from '@/utils/deployment-url'
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { API_STATUS_CODES, TIME_CONSTANTS } from '@/constants'
import type { ApiErrorPayload } from '@/types'
import { clearStoredToken, hasValidStoredAdminSession, readStoredToken } from '@/utils/auth-storage'

export const AUTH_EVENTS = {
  UNAUTHORIZED: 'filecodebox:auth:unauthorized',
  SETUP_REQUIRED: 'filecodebox:setup:required'
} as const

const rawBaseURL =
  import.meta.env.MODE === 'production'
    ? import.meta.env.VITE_API_BASE_URL_PROD
    : import.meta.env.VITE_API_BASE_URL_DEV

export const apiBaseURL = resolveApiBase(rawBaseURL, document.baseURI, pageBasePath())

const clientOptions = {
  baseURL: apiBaseURL,
  timeout: TIME_CONSTANTS.REQUEST_TIMEOUT,
  headers: {
    'Content-Type': 'application/json'
  }
}

const apiClient = axios.create(clientOptions)
export const rawApiClient = axios.create(clientOptions)
// Upload capabilities and delivery grants have independent error handling.
// This client deliberately has no administrator token or login interceptor.
export const capabilityApiClient = axios.create({ ...clientOptions, withCredentials: false })

// Public anonymous endpoints (pickup, metadata, status) do not carry admin JWTs
// and never invalidate an active admin session on 401/403 responses.
export const publicApiClient = axios.create({ ...clientOptions, withCredentials: false })

const attachAuthToken = (config: InternalAxiosRequestConfig) => {
  if (hasValidStoredAdminSession()) {
    const token = readStoredToken()
    config.headers.Authorization = `Bearer ${token}`
  } else {
    clearStoredToken()
  }
  return config
}

const getSetupPath = (payload?: ApiErrorPayload) => {
  const detail = payload?.detail
  if (detail && typeof detail === 'object' && typeof detail.setup === 'string') {
    return detail.setup
  }
  return ''
}

const handleAuthError = (error: AxiosError<ApiErrorPayload>) => {
  if (error.response?.status === API_STATUS_CODES.SETUP_REQUIRED) {
    window.dispatchEvent(
      new CustomEvent(AUTH_EVENTS.SETUP_REQUIRED, {
        detail: { setupPath: getSetupPath(error.response.data) }
      })
    )
  }

  if (error.response?.status === API_STATUS_CODES.UNAUTHORIZED) {
    clearStoredToken()
    window.dispatchEvent(new CustomEvent(AUTH_EVENTS.UNAUTHORIZED))
  }
  return Promise.reject(error)
}

const handleSetupRequiredError = (error: AxiosError<ApiErrorPayload>) => {
  if (error.response?.status === API_STATUS_CODES.SETUP_REQUIRED) {
    window.dispatchEvent(
      new CustomEvent(AUTH_EVENTS.SETUP_REQUIRED, {
        detail: { setupPath: getSetupPath(error.response.data) }
      })
    )
  }
  return Promise.reject(error)
}

apiClient.interceptors.request.use(attachAuthToken, (error) => Promise.reject(error))

rawApiClient.interceptors.request.use(attachAuthToken, (error) => Promise.reject(error))

apiClient.interceptors.response.use((response) => response.data, handleAuthError)

rawApiClient.interceptors.response.use((response) => response, handleAuthError)

publicApiClient.interceptors.response.use((response) => response.data, handleSetupRequiredError)

export default apiClient
