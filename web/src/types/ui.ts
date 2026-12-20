export type ThemeMode = 'light' | 'dark' | 'system'

export type SendType = 'file' | 'text'

export type AlertType = 'success' | 'error' | 'warning' | 'info'

export type AlertContentSegment =
  | { type: 'text'; text: string }
  | { type: 'link'; text: string; href: string; title?: string }
  | { type: 'strong'; text: string }
  | { type: 'em'; text: string }
  | { type: 'code'; text: string }
  | { type: 'break' }

export interface AlertOptions {
  title?: string
  segments?: AlertContentSegment[]
}

export interface Alert {
  id: number
  title?: string
  message: string
  segments?: AlertContentSegment[]
  type: AlertType
  progress: number
  duration: number
  startTime: number
}

export type UploadStatus = 'idle' | 'uploading' | 'success' | 'error'

export interface RouteConfig {
  path: string
  name: string
  component: () => Promise<{ default: object }>
  meta?: {
    requiresAuth?: boolean
    title?: string
  }
}
