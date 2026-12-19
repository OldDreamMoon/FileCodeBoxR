<template>
  <section class="space-y-3 rounded-xl border border-current/15 p-4 text-sm" :class="isDarkMode ? 'text-zinc-200' : 'text-slate-800'">
    <h4 class="font-medium">{{ t('events.title') }}</h4>
    <p class="text-xs opacity-80">{{ t('events.hint') }}</p>
    <p class="text-xs opacity-80">{{ t('events.unknown') }}</p>
    <div class="flex flex-wrap gap-2">
      <button type="button" class="rounded-lg border px-3 py-2 disabled:opacity-50" :disabled="controls.busy.value" @click="controls.load()">{{ t('events.refresh') }}</button>
      <button v-if="controls.page.value?.next_before" type="button" class="rounded-lg border px-3 py-2 disabled:opacity-50" :disabled="controls.busy.value" @click="controls.load(true)">{{ t('events.older') }}</button>
    </div>
    <p v-if="controls.failed.value" role="alert" class="text-red-500">{{ t('events.failure') }}</p>
    <p v-if="controls.page.value && !controls.page.value.events.length">{{ t('events.empty') }}</p>
    <ol v-if="controls.page.value" class="max-h-72 space-y-3 overflow-y-auto" aria-live="polite">
      <li v-for="event in controls.page.value.events" :key="event.id" class="space-y-1 border-t border-current/10 pt-2">
        <p>{{ t(`events.kinds.${event.kind}`) }} <span v-if="event.range">· Range</span> <span v-if="event.mode === 'zip'">· ZIP</span></p>
        <p class="text-xs opacity-75">{{ new Date(event.created_at).toLocaleString() }}<span v-if="event.file_id"> · {{ t('events.file', { id: event.file_id }) }}</span></p>
        <p v-if="event.kind === 'transfer_completed' || event.kind === 'transfer_interrupted'" class="text-xs">{{ t('events.bytes', { count: event.bytes_sent.toLocaleString() }) }}</p>
        <p v-if="event.request_id" class="break-all text-xs opacity-70">{{ t('events.request') }}: {{ event.request_id }}</p>
        <p v-if="event.claim_id" class="text-xs opacity-70">{{ t('events.claim', { id: event.claim_id }) }}</p>
      </li>
    </ol>
  </section>
</template>

<script setup lang="ts">
import { inject } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ShareEventControls } from '@/types/share-events'
defineProps<{ controls: ShareEventControls }>()
const { t } = useI18n()
const isDarkMode = inject('isDarkMode', false)
</script>
