<template>
  <div class="space-y-3 text-sm">
    <div v-if="note">
      <p class="mb-1 font-medium">{{ t('publication.note') }}</p>
      <p class="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-current/15 p-3">{{ note }}</p>
    </div>
    <div v-if="showChecksum">
      <p class="font-medium">{{ t('publication.checksum') }}</p>
      <template v-if="checksum">
        <code class="mt-1 block select-text break-all text-xs">{{ checksum.value }}</code>
        <button type="button" class="mt-2 rounded-lg border border-current/25 px-3 py-2" @click="copyChecksum">{{ t('publication.copyChecksum') }}</button>
        <p class="mt-2 text-xs opacity-75">{{ t('publication.checksumHint') }}</p>
      </template>
      <p v-else class="mt-1 text-xs opacity-75">{{ t('publication.unavailable') }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FileChecksum } from '@/types'
import { trustedChecksum } from '@/utils/publication-metadata'
import { copyFileChecksum } from '@/utils/checksum-actions'
import { useAlertStore } from '@/stores/alertStore'

const props = withDefaults(defineProps<{ note?: string; value?: FileChecksum | null; showChecksum?: boolean }>(), { showChecksum: true })
const { t } = useI18n()
const alerts = useAlertStore()
const checksum = computed(() => trustedChecksum(props.value))
const copyChecksum = () => {
  if (!checksum.value) return
  return copyFileChecksum(checksum.value, {
    successMsg: t('common.copySuccess'), errorMsg: t('common.copyFailed'),
    notify: (message, type) => alerts.showAlert(message, type)
  })
}
</script>
