import { ConfigService } from '@/services'
import { useAlertStore } from '@/stores/alertStore'
import { useConfigStore } from '@/stores/configStore'

export function usePublicConfigBootstrap() {
  const alertStore = useAlertStore()
  const configStore = useConfigStore()

  const syncPublicConfig = async () => {
    const res = await ConfigService.getUserConfig()

    if (res.code !== 200 || !res.detail) {
      return
    }

    configStore.applyPublicMeta(res.detail.meta)
    const announcement = configStore.applyRemoteConfig(res.detail.config)
    if (announcement) {
      alertStore.showAnnouncement(announcement.title, announcement.content)
    }
  }

  return {
    syncPublicConfig
  }
}
