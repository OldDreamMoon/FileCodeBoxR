export interface ApiResponse<T = unknown> {
  code: number
  message?: string
  detail?: T
}

export interface ApiErrorPayload {
  error?: string
  detail?: string | { setup?: string }
  message?: string
}
