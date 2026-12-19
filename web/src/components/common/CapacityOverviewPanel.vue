<template>
  <section class="theme-panel theme-text-strong my-6 space-y-4 rounded-xl border p-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h3 class="text-lg font-semibold">{{ t('operations.capacity.title') }}</h3>
      <BaseButton size="sm" variant="secondary" :disabled="busy" @click="load">{{
        t('operations.refresh')
      }}</BaseButton>
    </div>
    <p class="text-sm opacity-80">{{ t('operations.capacity.hint') }}</p>
    <p v-if="failed" role="alert" class="text-sm text-red-500">
      {{ t('operations.capacity.failed') }}
    </p>
    <p v-if="busy && !snapshot" class="text-sm">{{ t('operations.loading') }}</p>
    <template v-if="snapshot">
      <p class="text-xs opacity-75">
        {{
          t('operations.capacity.observed', {
            time: new Date(snapshot.observed_at).toLocaleString()
          })
        }}
      </p>
      <div class="grid gap-4 text-sm lg:grid-cols-3">
        <section class="space-y-2 rounded-lg border border-current/15 p-3">
          <h4 class="font-semibold">{{ t('operations.capacity.business') }}</h4>
          <dl class="space-y-2">
            <div
              v-for="key in businessKeys"
              :key="key"
              class="flex flex-wrap justify-between gap-2"
            >
              <dt>{{ t(`operations.capacity.${key}`) }}</dt>
              <dd>
                {{
                  (key === 'limit' && snapshot.business.limit <= 0) ||
                  snapshot.business[key] === null
                    ? t('operations.capacity.unlimited')
                    : formatSize(snapshot.business[key]!)
                }}
              </dd>
            </div>
          </dl>
          <p class="text-xs opacity-80">
            {{ t('operations.capacity.businessHint', { count: snapshot.local_references }) }}
          </p>
        </section>
        <section class="space-y-2 rounded-lg border border-current/15 p-3">
          <h4 class="font-semibold">{{ t('operations.capacity.temporary') }}</h4>
          <dl class="space-y-2">
            <div
              v-for="key in temporaryKeys"
              :key="key"
              class="flex flex-wrap justify-between gap-2"
            >
              <dt>{{ t(`operations.capacity.${key}`) }}</dt>
              <dd>{{ formatSize(snapshot.chunk_temporary[key]) }}</dd>
            </div>
            <div class="flex flex-wrap justify-between gap-2">
              <dt>{{ t('operations.capacity.physical') }}</dt>
              <dd>{{ t('operations.capacity.unknown') }}</dd>
            </div>
          </dl>
          <p class="text-xs opacity-80">{{ t('operations.capacity.temporaryHint') }}</p>
        </section>
        <section class="space-y-2 rounded-lg border border-current/15 p-3">
          <h4 class="font-semibold">{{ t('operations.capacity.pending') }}</h4>
          <p>
            {{
              t('operations.capacity.files', {
                count: snapshot.pending_files.count,
                size: formatSize(snapshot.pending_files.accounted_bytes)
              })
            }}
          </p>
          <p>{{ t('operations.capacity.uploads', { count: snapshot.pending_uploads.count }) }}</p>
          <p>
            {{
              t('operations.capacity.uploadBytes', {
                size: formatSize(snapshot.pending_uploads.reserved_bytes)
              })
            }}
          </p>
          <p>
            {{
              t('operations.capacity.tempBytes', {
                size: formatSize(snapshot.pending_uploads.temp_reserved_bytes)
              })
            }}
          </p>
          <p>{{ t('operations.capacity.collections', { count: snapshot.pending_collections }) }}</p>
          <p class="text-xs opacity-80">{{ t('operations.capacity.pendingHint') }}</p>
        </section>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCapacityOverview } from '@/composables'
import BaseButton from './BaseButton.vue'
const { t } = useI18n()
const { snapshot, busy, failed, load, formatSize } = useCapacityOverview()
const businessKeys = ['limit', 'used', 'reserved', 'available'] as const
const temporaryKeys = ['limit', 'reserved', 'available', 'confirmed_bytes'] as const
onMounted(load)
</script>
