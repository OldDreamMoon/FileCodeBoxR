import { defineStore } from 'pinia'
import type { Alert, AlertOptions, AlertType } from '@/types'
import { TIME_CONSTANTS } from '@/constants'
import { parseAnnouncementHtml } from '@/utils/announcement'

let progressTimer: ReturnType<typeof setInterval> | null = null
let alertIdSeed = 0
const alertRemoveTimers = new Map<number, ReturnType<typeof setTimeout>>()
const alertPausedRemaining = new Map<number, number>()

export const useAlertStore = defineStore('alert', {
  state: () => ({
    alerts: [] as Alert[]
  }),
  actions: {
    showAlert(
      message: string,
      type: AlertType = 'info',
      duration: number = TIME_CONSTANTS.ALERT_DURATION,
      options?: AlertOptions
    ) {
      const id = Date.now() + alertIdSeed
      alertIdSeed = (alertIdSeed + 1) % 1000
      const startTime = Date.now()
      this.alerts.push({
        id,
        title: options?.title,
        message,
        segments: options?.segments,
        type,
        progress: 100,
        duration,
        startTime
      })
      alertRemoveTimers.set(id, setTimeout(() => this.removeAlert(id), duration))
      this.startProgressTimer()
    },
    showAnnouncement(
      title: string,
      content: string,
      duration: number = TIME_CONSTANTS.ANNOUNCEMENT_DURATION
    ) {
      const segments = parseAnnouncementHtml(content)
      if (segments.length === 0) {
        return
      }
      this.showAlert(content, 'info', duration, {
        title: title.trim() || undefined,
        segments
      })
    },
    pauseAlert(id: number) {
      const alert = this.alerts.find((item) => item.id === id)
      if (!alert || alertPausedRemaining.has(id)) {
        return
      }

      const removeTimer = alertRemoveTimers.get(id)
      if (removeTimer) {
        clearTimeout(removeTimer)
        alertRemoveTimers.delete(id)
      }

      const elapsedTime = Date.now() - alert.startTime
      const remaining = Math.max(0, alert.duration - elapsedTime)
      alertPausedRemaining.set(id, remaining)
      alert.progress = alert.duration > 0 ? Math.max(0, (remaining / alert.duration) * 100) : 0
    },
    resumeAlert(id: number) {
      const alert = this.alerts.find((item) => item.id === id)
      const remaining = alertPausedRemaining.get(id)
      if (!alert || remaining === undefined) {
        return
      }

      alertPausedRemaining.delete(id)
      if (remaining <= 0) {
        this.removeAlert(id)
        return
      }

      alert.startTime = Date.now() - (alert.duration - remaining)
      alertRemoveTimers.set(id, setTimeout(() => this.removeAlert(id), remaining))
      this.startProgressTimer()
    },
    removeAlert(id: number) {
      const removeTimer = alertRemoveTimers.get(id)
      if (removeTimer) {
        clearTimeout(removeTimer)
        alertRemoveTimers.delete(id)
      }
      alertPausedRemaining.delete(id)

      const index = this.alerts.findIndex((alert) => alert.id === id)
      if (index > -1) {
        this.alerts.splice(index, 1)
      }

      if (this.alerts.length === 0) {
        this.stopProgressTimer()
      }
    },
    updateAlertProgress(id: number) {
      if (alertPausedRemaining.has(id)) {
        return
      }
      const alert = this.alerts.find((a) => a.id === id)
      if (alert) {
        const elapsedTime = Date.now() - alert.startTime
        const progress = 100 - (elapsedTime / alert.duration) * 100
        alert.progress = Math.max(0, progress)
        if (alert.progress <= 0) {
          this.removeAlert(id)
        }
      }
    },
    startProgressTimer() {
      if (progressTimer || this.alerts.length === 0) {
        return
      }

      progressTimer = setInterval(() => {
        this.alerts.forEach((alert) => {
          this.updateAlertProgress(alert.id)
        })
      }, TIME_CONSTANTS.PROGRESS_UPDATE_INTERVAL)
    },
    stopProgressTimer() {
      if (!progressTimer) {
        return
      }

      clearInterval(progressTimer)
      progressTimer = null
    }
  }
})
