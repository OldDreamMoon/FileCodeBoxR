<template>
  <div class="theme-text-strong mb-4 space-y-3 text-sm">
    <label class="block"
      >{{ t('history.search') }}
      <input
        :value="query"
        maxlength="240"
        class="theme-control mt-1 w-full rounded-lg border p-2"
        type="search"
        @input="$emit('update:query', ($event.target as HTMLInputElement).value)"
      />
    </label>
    <label class="flex flex-wrap items-center gap-2"
      >{{ t('history.type') }}
      <select
        :value="type"
        :aria-label="t('history.type')"
        class="theme-control rounded-lg border p-2"
        @change="$emit('update:type', ($event.target as HTMLSelectElement).value as RecordFilter)"
      >
        <option v-for="value in types" :key="value" :value="value">
          {{ t(`history.types.${value}`) }}
        </option>
      </select>
    </label>
    <p class="text-xs opacity-75">
      {{ t('history.count', { shown, total }) }} · {{ t('history.localOnly') }}
    </p>
  </div>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { RecordFilter } from '@/utils/record-search'
defineProps<{ query: string; type: RecordFilter; shown: number; total: number }>()
defineEmits<{ 'update:query': [value: string]; 'update:type': [value: RecordFilter] }>()
const { t } = useI18n()
const types: RecordFilter[] = ['all', 'file', 'text', 'collection', 'unknown']
</script>
