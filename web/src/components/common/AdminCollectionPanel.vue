<template>
  <section class="theme-panel theme-text-strong mb-6 space-y-4 rounded-xl border p-4">
    <h3 class="text-lg font-semibold">{{ t('operations.collections.title') }}</h3>
    <p class="text-sm opacity-80">{{ t('operations.collections.unit') }}</p>
    <form class="flex flex-wrap items-end gap-3" @submit.prevent="load(1)">
      <label class="min-w-0 flex-1 text-sm">
        {{ t('operations.collections.search') }}
        <input
          v-model="keyword"
          maxlength="240"
          class="theme-control mt-1 w-full rounded-lg border px-3 py-2"
        />
      </label>
      <label class="text-sm">
        {{ t('operations.collections.state') }}
        <select v-model="state" :aria-label="t('operations.collections.state')" class="theme-control mt-1 block rounded-lg border px-3 py-2">
          <option value="">{{ t('operations.collections.all') }}</option>
          <option v-for="value in states" :key="value" :value="value">
            {{ t(`operations.states.${value}`) }}
          </option>
        </select>
      </label>
      <BaseButton type="submit" :disabled="loading">{{ t('operations.refresh') }}</BaseButton>
    </form>
    <p v-if="error" role="alert" class="text-red-500">{{ error }}</p>
    <p v-if="!loading && !items.length" class="text-sm">{{ t('operations.collections.empty') }}</p>
    <ul class="space-y-2" :aria-busy="loading">
      <li
        v-for="item in items"
        :key="item.id"
        class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-current/15 p-3 text-sm"
      >
        <div class="min-w-0 space-y-1">
          <p class="font-medium">{{ item.code }} · {{ t(`operations.states.${item.state}`) }}</p>
          <p>
            {{ t('operations.collections.members', { count: item.member_count }) }} ·
            {{ formatSize(item.total_bytes) }}
          </p>
          <p class="text-xs opacity-80">
            {{
              t(
                item.state === 'uploading'
                  ? 'operations.collections.uploadDeadline'
                  : 'operations.collections.deadline'
              )
            }}: {{ date(item.state === 'uploading' ? item.upload_expires_at : item.expired_at) }}
          </p>
          <p v-if="item.cleanup_pending" class="text-amber-600 dark:text-amber-400">
            {{ t('operations.collections.pending') }}
          </p>
        </div>
        <BaseButton size="sm" variant="secondary" :disabled="revoking" @click="open(item.id)">{{
          t('operations.collections.details')
        }}</BaseButton>
      </li>
    </ul>
    <div class="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span>{{ t('operations.collections.page', { page, count: total }) }}</span>
      <div class="flex gap-2">
        <BaseButton
          size="sm"
          variant="secondary"
          :disabled="loading || page <= 1"
          @click="load(page - 1)"
          >{{ t('operations.previous') }}</BaseButton
        >
        <BaseButton
          size="sm"
          variant="secondary"
          :disabled="loading || page * 20 >= total"
          @click="load(page + 1)"
          >{{ t('operations.next') }}</BaseButton
        >
      </div>
    </div>
  </section>
  <BaseModal
    :show="!!target"
    :title="t('operations.collections.details')"
    size="xl"
    :closable="!revoking"
    :close-on-backdrop="!revoking"
    @close="close"
  >
    <div class="theme-text-strong max-h-[75vh] space-y-4 overflow-y-auto text-sm">
      <p v-if="detailLoading">{{ t('operations.loading') }}</p>
      <p v-if="detailError" role="alert" class="text-red-500">{{ detailError }}</p>
      <BaseButton
        variant="secondary"
        size="sm"
        :disabled="detailLoading || revoking"
        @click="open(target)"
        >{{ t('operations.refresh') }}</BaseButton
      >
      <template v-if="detail">
        <p class="text-lg font-semibold">
          {{ detail.code }} · {{ t(`operations.states.${detail.state}`) }}
        </p>
        <p class="break-all text-xs opacity-75">{{ detail.id }}</p>
        <dl class="grid gap-3 sm:grid-cols-2">
          <div>
            <dt class="opacity-75">{{ t('operations.collections.created') }}</dt>
            <dd>{{ date(detail.created_at) }}</dd>
          </div>
          <div>
            <dt class="opacity-75">{{ t('operations.collections.deadline') }}</dt>
            <dd>{{ date(detail.expired_at) }}</dd>
          </div>
          <div>
            <dt class="opacity-75">{{ t('operations.collections.uploadDeadline') }}</dt>
            <dd>{{ date(detail.upload_expires_at) }}</dd>
          </div>
          <div>
            <dt class="opacity-75">{{ t('operations.collections.stored') }}</dt>
            <dd>
              {{ detail.stored_member_count }} / {{ detail.member_count }} ·
              {{ formatSize(detail.total_bytes) }}
            </dd>
          </div>
        </dl>
        <p>{{ t('operations.collections.claims', { count: detail.used_count }) }}</p>
        <p
          v-if="detail.cleanup_pending"
          role="status"
          class="rounded-lg border border-amber-500/40 p-3 text-amber-600 dark:text-amber-400"
        >
          {{ t('operations.collections.pending') }}
        </p>
        <div class="rounded-lg border border-current/15 p-3">
          <p class="break-all select-all">{{ link }}</p>
          <BaseButton class="mt-2" size="sm" variant="secondary" @click="copyLink">{{
            t('operations.collections.copyLink')
          }}</BaseButton>
        </div>
        <div v-if="detail.public_note" class="rounded-lg border border-current/15 p-3">
          <p class="mb-2 font-medium">{{ t('operations.collections.note') }}</p>
          <p class="whitespace-pre-wrap break-words">{{ detail.public_note }}</p>
        </div>
        <p class="opacity-80">{{ t('operations.collections.memberHint') }}</p>
        <ol class="space-y-2">
          <li
            v-for="member in detail.members"
            :key="member.position"
            class="rounded-lg border border-current/15 p-3"
          >
            <p class="break-words font-medium">{{ member.position + 1 }}. {{ member.name }}</p>
            <p class="mt-1">
              {{ formatSize(member.size) }} · {{ t(`operations.states.${member.state}`)
              }}<span v-if="member.file_id"> · {{ t('events.file', { id: member.file_id }) }}</span>
            </p>
          </li>
        </ol>
        <ShareEventList :controls="events" />
        <BaseButton v-if="canRevoke" variant="danger" :disabled="revoking" @click="revoke">{{
          t('operations.collections.revoke')
        }}</BaseButton>
      </template>
    </div>
    <template #footer
      ><BaseButton :disabled="revoking" @click="close">{{
        t('common.close')
      }}</BaseButton></template
    >
  </BaseModal>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAdminCollections } from '@/composables'
import BaseButton from './BaseButton.vue'
import BaseModal from './BaseModal.vue'
import ShareEventList from './ShareEventList.vue'
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const {
  items,
  total,
  page,
  keyword,
  state,
  loading,
  error,
  detailError,
  detailLoading,
  revoking,
  target,
  detail,
  events,
  link,
  canRevoke,
  load,
  open,
  close,
  revoke,
  copyLink,
  date,
  formatSize
} = useAdminCollections(() => emit('changed'))
const states = ['uploading', 'ready', 'expired', 'cancelled', 'revoked']
onMounted(() => load())
defineExpose({ open })
</script>
