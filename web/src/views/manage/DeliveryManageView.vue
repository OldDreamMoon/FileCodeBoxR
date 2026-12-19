<template>
  <div class="space-y-6 p-6">
    <header class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="theme-text-strong text-2xl font-semibold">{{ t('delivery.manageTitle') }}</h1>
        <p class="theme-text-muted mt-2 text-sm">{{ t('delivery.manageDescription') }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <BaseButton variant="outline" :disabled="busy" @click="openForm(undefined, true)">{{ pendingBatch ? t('delivery.retryBatch') : t('delivery.batchCreate') }}</BaseButton>
        <BaseButton :disabled="busy" @click="openForm()">{{ t('delivery.create') }}</BaseButton>
      </div>
    </header>
    <form class="theme-text-strong flex flex-wrap items-end gap-3" @submit.prevent="search">
      <label class="min-w-48 flex-1 space-y-1"><span class="block text-sm">{{ t('delivery.searchRemark') }}</span><input v-model="keyword" maxlength="240" class="theme-surface w-full rounded-lg border p-2" /></label>
      <label class="space-y-1"><span class="block text-sm">{{ t('delivery.status') }}</span><select v-model="stateFilter" :aria-label="t('delivery.status')" class="theme-surface rounded-lg border p-2" @change="search"><option value="">{{ t('delivery.currentStates') }}</option><option v-for="state in ['active', 'disabled', 'expired', 'exhausted', 'archived']" :key="state" :value="state">{{ t(`delivery.states.${state}`) }}</option></select></label>
      <BaseButton type="submit" :disabled="busy">{{ t('delivery.search') }}</BaseButton>
    </form>
    <div v-if="selected.length" class="theme-panel theme-text-strong space-y-2 rounded-xl border p-4 text-sm">
      <p>{{ t('delivery.selected', { count: selected.length }) }}</p><p class="break-all">{{ selected.map(id => `#${id}`).join(', ') }}</p>
      <div class="flex flex-wrap gap-3"><BaseButton variant="outline" :disabled="busy" @click="actBatch('disable')">{{ t('delivery.batchDisable') }}</BaseButton><BaseButton variant="outline" :disabled="busy" @click="actBatch('archive')">{{ t('delivery.batchArchive') }}</BaseButton><button :disabled="busy" @click="selected = []">{{ t('delivery.clearSelection') }}</button></div>
    </div>
    <ul v-if="batchResults.length" class="theme-text-strong max-h-48 space-y-1 overflow-y-auto text-sm" aria-live="polite"><li v-for="item in batchResults" :key="item.id">#{{ item.id }} · {{ item.success ? t('delivery.batchSucceeded') : t(`delivery.errors.${item.error_code}`) }}</li></ul>
    <section v-if="createdBatch.length" class="theme-panel theme-text-strong space-y-3 rounded-xl border p-4">
      <p>{{ t('delivery.batchCreated', { count: createdBatch.length }) }}</p>
      <ul class="max-h-56 space-y-2 overflow-y-auto text-sm"><li v-for="item in createdBatch" :key="item.id" class="flex items-center justify-between gap-3"><span class="break-words">#{{ item.id }} {{ item.remark }}</span><button :disabled="busy" class="shrink-0 underline" @click="share(item)">{{ t('delivery.share') }}</button></li></ul>
      <button class="text-sm underline" @click="createdBatch = []">{{ t('delivery.hideBatch') }}</button>
    </section>
    <p v-if="loadError" role="alert" class="text-red-600 dark:text-red-400">{{ loadError }}</p>
    <div class="theme-panel overflow-x-auto rounded-2xl border">
      <table class="w-full text-left text-sm">
        <thead class="theme-text-muted border-b">
          <tr>
            <th class="p-4">{{ t('delivery.select') }}</th>
            <th class="p-4">{{ t('delivery.remark') }}</th>
            <th class="p-4">{{ t('delivery.status') }}</th>
            <th class="p-4">{{ t('delivery.usage') }}</th>
            <th class="p-4">{{ t('delivery.inProgress') }}</th>
            <th class="p-4">{{ t('delivery.expiresAt') }}</th>
            <th class="p-4">{{ t('delivery.actions') }}</th>
          </tr>
        </thead>
        <tbody class="theme-text-strong">
          <tr v-for="item in items" :key="item.id" class="border-b last:border-0">
            <td class="p-4"><input type="checkbox" :checked="selected.includes(item.id)" :disabled="busy || Boolean(item.archived_at) || (!selected.includes(item.id) && selected.length >= 100)" :aria-label="t('delivery.selectId', { id: item.id })" @change="toggleSelected(item.id)" /></td>
            <td class="max-w-64 break-words p-4">
              <p>{{ item.remark || t('delivery.unnamed') }}</p>
              <small class="theme-text-muted">#{{ item.id }}</small>
            </td>
            <td class="whitespace-nowrap p-4">{{ t(`delivery.states.${item.state}`) }}<small v-if="item.exhaustion" class="theme-text-muted block">{{ t(`delivery.exhaustion.${item.exhaustion}`) }}</small></td>
            <td class="p-4">{{ item.used_count }} / {{ item.max_count }}</td>
            <td class="p-4">{{ item.reserved_count }}</td>
            <td class="whitespace-nowrap p-4">{{ formatDate(item.expires_at) }}</td>
            <td class="p-4">
              <div class="flex min-w-56 flex-wrap items-center gap-3">
                <button
                  v-if="!item.archived_at"
                  :disabled="busy"
                  class="underline disabled:opacity-40"
                  @click="share(item)"
                >
                  {{ t('delivery.share') }}
                </button>
                <router-link
                  :to="{ path: '/admin/files', query: { delivery_id: item.id } }"
                  class="underline"
                  >{{ t('delivery.viewFiles') }}</router-link
                >
                <button
                  v-if="!item.archived_at"
                  :disabled="busy"
                  class="underline disabled:opacity-40"
                  @click="act(item, item.enabled ? 'disable' : 'enable')"
                >
                  {{ item.enabled ? t('delivery.disable') : t('delivery.enable') }}
                </button>
                <details v-if="!item.archived_at">
                  <summary class="cursor-pointer">{{ t('delivery.more') }}</summary>
                  <div class="mt-2 flex flex-wrap gap-3">
                    <button :disabled="busy" @click="openForm(item)">
                      {{ t('delivery.edit') }}
                    </button>
                    <button :disabled="busy" @click="act(item, 'reset')">
                      {{ t('delivery.reset') }}
                    </button>
                    <button :disabled="busy" @click="act(item, 'archive')">
                      {{ t('delivery.archive') }}
                    </button>
                  </div>
                </details>
              </div>
            </td>
          </tr>
          <tr v-if="!items.length">
            <td colspan="7" class="theme-text-muted p-10 text-center">
              {{ loading ? t('delivery.loading') : t('delivery.empty') }}
            </td>
          </tr>
        </tbody>
      </table>
      <footer
        class="theme-text-muted flex flex-wrap items-center justify-between gap-3 border-t p-4 text-sm"
      >
        <span>{{ t('delivery.total', { count: total }) }}</span>
        <div class="flex items-center gap-4">
          <button
            :disabled="page <= 1 || loading"
            class="disabled:opacity-40"
            @click="changePage(page - 1)"
          >
            {{ t('delivery.previous') }}
          </button>
          <span>{{ page }}</span>
          <button
            :disabled="page * 20 >= total || loading"
            class="disabled:opacity-40"
            @click="changePage(page + 1)"
          >
            {{ t('delivery.next') }}
          </button>
        </div>
      </footer>
    </div>
    <BaseModal
      :show="formOpen"
      :title="batchMode ? t('delivery.batchCreate') : editing ? t('delivery.edit') : t('delivery.create')"
      :closable="!busy"
      @close="formOpen = false"
    >
      <form class="theme-text-strong space-y-5" @submit.prevent="save">
        <p v-if="batchMode" class="theme-text-muted text-sm">{{ pendingBatch ? t('delivery.pendingBatchHint') : t('delivery.batchHint') }}</p>
        <label v-if="batchMode" class="block space-y-2"><span>{{ t('delivery.batchCount') }}</span><input v-model.number="batchCount" type="number" min="1" max="100" step="1" required :disabled="busy || Boolean(pendingBatch)" class="theme-surface w-full rounded-lg border p-3" /></label>
        <label class="block space-y-2"
          ><span>{{ t('delivery.remark') }}</span
          ><input
            v-model="remark"
            :disabled="busy || (batchMode && Boolean(pendingBatch))"
            maxlength="240"
            class="theme-surface w-full rounded-lg border p-3"
        /></label>
        <label class="block space-y-2"
          ><span>{{ t('delivery.expiresAt') }}</span
          ><input
            v-model="expiresAt"
            :disabled="busy || (batchMode && Boolean(pendingBatch))"
            type="datetime-local"
            required
            class="theme-surface w-full rounded-lg border p-3"
        /></label>
        <label class="block space-y-2"
          ><span>{{ t('delivery.maxCount') }}</span
          ><input
            v-model.number="maxCount"
            :disabled="busy || (batchMode && Boolean(pendingBatch))"
            type="number"
            min="1"
            max="1000000000"
            step="1"
            required
            class="theme-surface w-full rounded-lg border p-3"
        /></label>
        <label class="block space-y-2"><span>{{ t('delivery.maxFileSize') }}</span><input v-model.number="maxFileSizeMiB" type="number" min="0" step="any" required :disabled="busy || (batchMode && Boolean(pendingBatch))" class="theme-surface w-full rounded-lg border p-3" /></label>
        <label class="block space-y-2"><span>{{ t('delivery.fileTypes') }}</span><input v-model="fileTypes" :disabled="busy || (batchMode && Boolean(pendingBatch))" class="theme-surface w-full rounded-lg border p-3" :placeholder="t('delivery.fileTypesExample')" /></label>
        <p class="theme-text-muted text-sm">{{ t('delivery.fileRulesHint', { size: globalFileLimit }) }}</p>
        <p class="theme-text-muted text-sm">{{ t('delivery.formHint') }}</p>
        <p v-if="formError" role="alert" class="text-sm text-red-600 dark:text-red-400">
          {{ formError }}
        </p>
        <BaseButton type="submit" :loading="busy">{{ t('delivery.save') }}</BaseButton>
        <button v-if="batchMode && pendingBatch" type="button" :disabled="busy" class="ml-4 text-sm underline" @click="forgetBatch">{{ t('delivery.forgetBatch') }}</button>
      </form>
    </BaseModal>
    <BaseModal :show="Boolean(shared)" :title="t('delivery.share')" @close="closeShare">
      <div class="theme-text-strong space-y-4">
        <p class="text-sm">{{ t('delivery.shareHint') }}</p>
        <label class="block space-y-2"
          ><span>{{ t('delivery.link') }}</span
          ><textarea
            :value="shareLink"
            readonly
            rows="3"
            class="theme-surface w-full rounded-lg border p-3 text-sm"
          />
        </label>
        <label class="block space-y-2"
          ><span>{{ t('delivery.code') }}</span
          ><input
            :value="shareCode"
            readonly
            class="theme-surface w-full rounded-lg border p-3 font-mono text-xs"
        /></label>
        <div class="flex gap-3">
          <BaseButton @click="copy(shareLink)">{{ t('delivery.copyLink') }}</BaseButton
          ><BaseButton variant="outline" @click="copy(shareCode)">{{
            t('delivery.copyCode')
          }}</BaseButton>
        </div>
        <details>
          <summary class="cursor-pointer">{{ t('delivery.qrCode') }}</summary>
          <div class="mt-4 inline-block rounded-xl bg-white p-4">
            <QRCode v-if="shareLink" :value="shareLink" :size="180" level="M" />
          </div>
        </details>
      </div>
    </BaseModal>
  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import QRCode from 'qrcode.vue'
import { useDeliveryAdmin } from '@/composables'
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'

const { t } = useI18n()
const {
  maxFileSizeMiB, fileTypes, globalFileLimit,
  keyword, stateFilter, selected, batchResults, batchMode, batchCount, pendingBatch, createdBatch,
  search, toggleSelected, actBatch, forgetBatch,
  items,
  total,
  page,
  loading,
  busy,
  loadError,
  editing,
  formOpen,
  remark,
  expiresAt,
  maxCount,
  shared,
  shareCode,
  shareLink,
  formError,
  load,
  openForm,
  share,
  save,
  act,
  copy,
  closeShare,
  changePage,
  formatDate
} = useDeliveryAdmin()
onMounted(load)
</script>
