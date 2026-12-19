<template>
  <main class="flex min-h-screen items-center justify-center p-6" :class="isDarkMode ? 'bg-zinc-950 text-zinc-100' : 'bg-slate-50 text-slate-900'">
    <section class="w-full max-w-lg space-y-5 rounded-3xl border border-current/15 p-8">
      <h1 class="text-2xl font-semibold">{{ t('pickup.title') }}</h1>
      <p class="text-3xl font-mono">{{ code }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <template v-if="status">
        <p>{{ t(`pickup.states.${status.state}`) }}</p>
        <p v-if="['uploading', 'verifying'].includes(status.state)">{{ t('pickup.progress', { progress: status.progress.toFixed(1) }) }}</p>
        <p v-if="status.upload_expires_at">{{ t('pickup.deadline') }} {{ new Date(status.upload_expires_at).toLocaleString() }}</p>
        <RouterLink v-if="status.state === 'ready'" class="block rounded-xl bg-blue-600 p-3 text-center text-white" :to="{ path: '/', query: { code, publication_id: publicationID } }">{{ t('pickup.retrieve') }}</RouterLink>
      </template>
      <p class="text-sm opacity-70">{{ t('pickup.hint') }}</p>
    </section>
  </main>
</template>
<script setup lang="ts">
import { onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { usePickupWait, useInjectedDarkMode } from '@/composables'
const route = useRoute()
const code = String(route.query.code || '')
const publicationID = String(route.query.publication_id || '')
const { t } = useI18n()
const isDarkMode = useInjectedDarkMode()
const { status, error, load } = usePickupWait()
onMounted(() => load(code, publicationID))
</script>
