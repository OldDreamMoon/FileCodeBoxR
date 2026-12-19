<template>
  <main class="theme-page flex min-h-screen items-center justify-center p-5">
    <section class="theme-panel w-full max-w-md rounded-3xl border p-8 shadow-lg">
      <h1 class="theme-text-strong text-2xl font-semibold">{{ t('delivery.entryTitle') }}</h1>
      <p class="theme-text-muted mt-3 text-sm leading-relaxed">
        {{ t('delivery.entryDescription') }}
      </p>
      <form class="mt-7 space-y-4" @submit.prevent="submit">
        <label for="delivery-code" class="theme-text-strong block text-sm font-medium">{{
          t('delivery.code')
        }}</label>
        <input
          id="delivery-code"
          v-model="code"
          type="text"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          maxlength="128"
          required
          :disabled="loading"
          class="theme-surface theme-text-strong w-full rounded-xl border p-3 font-mono text-sm"
        />
        <p v-if="error" role="alert" class="text-sm text-red-600 dark:text-red-400">{{ error }}</p>
        <button
          type="submit"
          :disabled="loading"
          class="w-full rounded-xl bg-zinc-900 px-4 py-3 font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
        >
          {{ loading ? t('delivery.checking') : t('delivery.continue') }}
        </button>
      </form>
      <router-link to="/send" class="theme-text-muted mt-6 inline-block text-sm underline">{{
        t('delivery.regularSend')
      }}</router-link>
    </section>
  </main>
</template>

<script setup lang="ts">
import { watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useDeliveryEntry } from '@/composables'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { code, loading, error, authorize } = useDeliveryEntry()
const submit = async () => {
  const key = await authorize()
  if (key) await router.replace({ path: '/send', query: { delivery: key } })
}
watch(
  () => route.query.code,
  async (value) => {
    if (typeof value !== 'string') return
    code.value = value
    // Remove the readable code from the current history entry before exchanging.
    await router.replace({ path: '/delivery' })
    await submit()
  },
  { immediate: true }
)
</script>
