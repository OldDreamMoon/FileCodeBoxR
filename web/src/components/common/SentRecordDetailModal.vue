<template>
  <transition name="fade">
    <div
      v-if="record"
      class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm sm:p-4"
    >
      <div
        class="w-full max-w-2xl overflow-hidden rounded-2xl border shadow-2xl transition-all duration-300 ease-out"
        :class="isDarkMode ? 'border-zinc-800 bg-zinc-950/95' : 'border-white/50 bg-white/95'"
      >
        <div
          class="border-b px-4 py-3 sm:px-6 sm:py-4"
          :class="isDarkMode ? 'border-zinc-800' : 'border-slate-100'"
        >
          <div class="flex items-center justify-between">
            <h3
              class="text-lg font-semibold sm:text-xl"
              :class="isDarkMode ? 'text-zinc-100' : 'text-slate-900'"
            >
              {{ t('send.fileDetails') }}
            </h3>
            <button
              @click="$emit('close')"
              class="rounded-lg p-1.5 transition-all duration-300 hover:scale-105 active:scale-95 sm:rounded-xl sm:p-2"
              :class="
                isDarkMode
                  ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'
              "
            >
              <XIcon class="h-4 w-4 sm:h-5 sm:w-5" />
            </button>
          </div>
        </div>

        <div class="max-h-[75vh] overflow-y-auto p-4 sm:p-6">
          <ShareEventList v-if="management.available.value" class="mb-4" :controls="management.events" />
          <section class="mb-4 space-y-2 rounded-xl border border-current/15 p-4 text-sm" :class="isDarkMode ? 'text-zinc-200' : 'text-slate-800'">
            <p>{{ t('management.hint') }}</p>
            <p v-if="!management.available.value">{{ t('management.unavailable') }}</p>
            <template v-else>
              <p v-if="management.status.value">{{ t('history.backup.verified', { code: management.status.value.code, name: management.status.value.name || record.filename }) }}</p>
              <p v-else class="text-xs opacity-75">{{ t('history.backup.refreshFirst') }}</p>
              <p v-if="management.status.value">
                {{ t(`management.states.${management.status.value.state}`) }} ·
                {{ t('management.claims', { count: management.status.value.used_count }) }}
              </p>
              <div v-if="management.status.value?.adjustment" class="space-y-2 border-t border-current/15 pt-3">
                <p class="font-medium">{{ t('adjustment.title') }}</p>
                <template v-if="management.status.value.adjustment.enabled">
                  <p class="text-xs opacity-75">{{ t('adjustment.hint') }}</p>
                  <label v-if="management.status.value.adjustment.mode === 'time'" class="block space-y-1">
                    <span>{{ t('adjustment.deadline') }}</span>
                    <input :value="management.targetDeadline.value" @input="management.setTargetDeadline(($event.target as HTMLInputElement).value)" type="datetime-local" step="1" :disabled="management.busy.value" class="w-full rounded-lg border border-current/25 bg-transparent p-2" />
                    <span class="block text-xs">{{ t('adjustment.maximum') }}: {{ new Date(management.status.value.adjustment.max_deadline!).toLocaleString() }}</span>
                  </label>
                  <label v-else class="block space-y-1">
                    <span>{{ t('adjustment.total') }}</span>
                    <input :value="management.targetTotal.value" @input="management.setTargetTotal(Number(($event.target as HTMLInputElement).value))" type="number" :min="management.status.value.used_count" :max="management.status.value.adjustment.max_total" step="1" :disabled="management.busy.value" class="w-full rounded-lg border border-current/25 bg-transparent p-2" />
                    <span class="block text-xs">{{ t('adjustment.maximum') }}: {{ management.status.value.adjustment.max_total }}</span>
                  </label>
                  <button type="button" class="rounded-lg border px-3 py-2" :disabled="management.busy.value" @click="management.adjust()">{{ t('adjustment.save') }}</button>
                </template>
                <p v-else class="text-xs opacity-75">{{ t(`adjustment.reasons.${management.status.value.adjustment.reason}`) }}</p>
              </div>
              <p v-if="management.status.value?.cleanup_pending">{{ t('management.cleanup') }}</p>
              <p v-if="management.error.value" role="alert" class="text-red-500">{{ management.error.value }}</p>
              <div class="flex flex-wrap gap-3">
                <button class="rounded-lg border px-3 py-2" :disabled="management.busy.value" @click="management.refresh()">{{ t('management.refresh') }}</button>
                <button v-if="management.status.value && !management.confirming.value" class="rounded-lg border px-3 py-2 text-red-500" :disabled="management.busy.value" @click="management.setConfirming(true)">{{ t('management.revoke') }}</button>
                <button v-else-if="management.status.value" class="rounded-lg bg-red-600 px-3 py-2 text-white" :disabled="management.busy.value" @click="management.refresh(true)">{{ t('management.confirm') }}</button>
              </div>
            </template>
          </section>

          <div
            class="mb-4 rounded-2xl p-3 sm:mb-6 sm:p-4"
            :class="isDarkMode ? 'bg-zinc-900/60' : 'bg-slate-50/95'"
          >
            <div class="flex items-center mb-3 sm:mb-4">
              <div class="rounded-xl p-2 sm:p-3" :class="isDarkMode ? 'bg-zinc-950' : 'bg-white'">
                <FileIcon
                  class="h-5 w-5 sm:h-6 sm:w-6"
                  :class="isDarkMode ? 'text-zinc-200' : 'text-zinc-800'"
                />
              </div>
              <div class="ml-3 sm:ml-4 min-w-0 flex-1">
                <h4
                  class="truncate text-sm font-medium sm:text-base"
                  :class="isDarkMode ? 'text-zinc-100' : 'text-slate-900'"
                >
                  {{ record.filename }}
                </h4>
                <p
                  class="truncate text-xs sm:text-sm"
                  :class="isDarkMode ? 'text-zinc-400' : 'text-slate-500'"
                >
                  {{ record.size }} · {{ record.date }}
                </p>
              </div>
            </div>
            <div class="grid grid-cols-2 gap-3 sm:gap-4">
              <div class="flex items-center min-w-0">
                <ClockIcon
                  class="w-3.5 h-3.5 sm:w-4 sm:h-4 mr-1.5 sm:mr-2 flex-shrink-0"
                  :class="isDarkMode ? 'text-zinc-400' : 'text-slate-500'"
                />
                <span
                  class="text-xs sm:text-sm truncate"
                  :class="isDarkMode ? 'text-zinc-300' : 'text-slate-600'"
                >
                  {{ record.expiration }}
                </span>
              </div>
              <div class="flex items-center min-w-0">
                <ShieldCheckIcon
                  class="w-3.5 h-3.5 sm:w-4 sm:h-4 mr-1.5 sm:mr-2 flex-shrink-0"
                  :class="isDarkMode ? 'text-zinc-400' : 'text-slate-500'"
                />
                <span
                  class="text-xs sm:text-sm truncate"
                  :class="isDarkMode ? 'text-zinc-300' : 'text-slate-600'"
                >
                  安全加密
                </span>
              </div>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            <div class="space-y-3 sm:space-y-4">
              <div
                class="rounded-2xl p-4 sm:p-5"
                :class="
                  isDarkMode
                    ? 'bg-zinc-200 text-zinc-950 shadow-[0_14px_28px_-16px_rgba(255,255,255,0.45)]'
                    : 'bg-zinc-800 text-white shadow-[0_14px_28px_-16px_rgba(24,24,27,0.45)]'
                "
              >
                <div class="flex items-center justify-between mb-3 sm:mb-4">
                  <h4 class="font-medium text-sm sm:text-base">取件码</h4>
                  <button
                    @click="$emit('copy-code', record)"
                    class="p-1.5 sm:p-2 rounded-full hover:bg-white/10 transition-colors"
                  >
                    <ClipboardCopyIcon class="w-4 h-4 sm:w-5 sm:h-5" />
                  </button>
                </div>
                <p class="text-2xl sm:text-3xl font-bold tracking-wider text-center break-all">
                  {{ record.retrieveCode }}
                </p>
              </div>

              <div
                class="rounded-2xl p-3 sm:p-4"
                :class="isDarkMode ? 'bg-zinc-900/60' : 'bg-slate-50/95'"
              >
                <div class="flex items-center justify-between mb-2 sm:mb-3">
                  <h4
                    class="font-medium text-sm sm:text-base flex items-center min-w-0"
                    :class="isDarkMode ? 'text-zinc-100' : 'text-slate-900'"
                  >
                    <TerminalIcon
                      class="mr-1.5 h-4 w-4 flex-shrink-0 sm:mr-2 sm:h-5 sm:w-5"
                      :class="isDarkMode ? 'text-zinc-300' : 'text-zinc-700'"
                    />
                    <span class="truncate">wget下载</span>
                  </h4>
                  <button
                    @click="$emit('copy-wget', record)"
                    class="flex-shrink-0 rounded-lg p-1.5 transition-colors sm:rounded-xl sm:p-2"
                    :class="isDarkMode ? 'hover:bg-zinc-800' : 'hover:bg-slate-100'"
                  >
                    <ClipboardCopyIcon
                      class="h-4 w-4 sm:h-5 sm:w-5"
                      :class="isDarkMode ? 'text-zinc-400' : 'text-slate-500'"
                    />
                  </button>
                </div>
                <p
                  class="text-xs sm:text-sm font-mono break-all line-clamp-2"
                  :class="isDarkMode ? 'text-zinc-300' : 'text-slate-600'"
                >
                  点击复制wget命令
                </p>
              </div>
            </div>

            <div
              class="flex flex-col items-center rounded-2xl p-4 sm:p-5"
              :class="isDarkMode ? 'bg-zinc-900/60' : 'bg-slate-50/95'"
            >
              <div class="mb-3 rounded-xl bg-white p-3 shadow-sm sm:mb-4 sm:p-4">
                <p v-if="!qrValue" class="text-sm">{{ t('history.backup.outcomes.foreign') }}</p>
                <QRCode v-if="qrValue" :value="qrValue" :size="140" level="M" class="sm:w-[160px] sm:h-[160px]" />
              </div>
              <p
                class="text-xs sm:text-sm truncate max-w-full"
                :class="isDarkMode ? 'text-zinc-400' : 'text-slate-500'"
              >
                扫描二维码快速取件
              </p>
            </div>
          </div>
        </div>

        <div
          class="border-t px-4 py-3 sm:px-6 sm:py-4"
          :class="isDarkMode ? 'border-zinc-800' : 'border-slate-100'"
        >
          <button
            @click="$emit('copy-link', record)"
            class="w-full rounded-xl px-4 py-2 text-sm font-semibold transition-colors sm:rounded-2xl sm:px-6 sm:py-3 sm:text-base"
            :class="
              isDarkMode
                ? 'bg-zinc-200 text-zinc-950 hover:bg-zinc-100'
                : 'bg-zinc-800 text-white hover:bg-zinc-900'
            "
          >
            复制取件链接
          </button>
        </div>
      </div>
    </div>
  </transition>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue'
import {
  ClipboardCopyIcon,
  ClockIcon,
  FileIcon,
  ShieldCheckIcon,
  TerminalIcon,
  XIcon
} from 'lucide-vue-next'
import QRCode from 'qrcode.vue'
import ShareEventList from './ShareEventList.vue'
import { useI18n } from 'vue-i18n'
import type { SentFileRecord, ShareManagementControls } from '@/types'

const props = defineProps<{
  management: ShareManagementControls
  record: SentFileRecord | null
  getQRCodeValue: (record: SentFileRecord) => string
}>()

defineEmits<{
  close: []
  'copy-code': [record: SentFileRecord]
  'copy-link': [record: SentFileRecord]
  'copy-wget': [record: SentFileRecord]
}>()

const { t } = useI18n()
const isDarkMode = inject('isDarkMode')
const qrValue = computed(() => (props.record ? props.getQRCodeValue(props.record) : ''))
</script>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition:
    opacity 0.3s ease,
    transform 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
  transform: translateY(10px);
}
</style>
