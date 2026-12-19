<template>
  <details
    class="theme-text-strong mx-4 mt-4 rounded-xl border border-current/15 p-3 text-sm sm:mx-6"
  >
    <summary class="cursor-pointer font-medium">{{ t('history.backup.title') }}</summary>
    <div class="mt-3 space-y-4">
      <p class="text-xs opacity-80">{{ t('history.backup.hint') }}</p>
      <p>{{ t('history.backup.scope', { count: records.length, managed: managedCount }) }}</p>
      <details>
        <summary class="cursor-pointer">{{ t('history.backup.exportList') }}</summary>
        <ul class="mt-2 max-h-40 space-y-1 overflow-auto">
          <li v-for="record in records" :key="record.id" class="break-words">
            {{ record.filename }} · {{ record.retrieveCode }}
          </li>
        </ul>
      </details>
      <label class="flex items-center gap-2"
        ><input v-model="encrypted" type="checkbox" :disabled="busy" />{{
          t('history.backup.encrypt')
        }}</label
      >
      <div v-if="encrypted" class="space-y-2">
        <label class="block"
          >{{ t('history.backup.password')
          }}<input
            v-model="password"
            type="password"
            autocomplete="new-password"
            maxlength="128"
            :disabled="busy"
            class="theme-control mt-1 w-full rounded-lg border p-2"
        /></label>
        <label class="block"
          >{{ t('history.backup.confirmation')
          }}<input
            v-model="confirmation"
            type="password"
            autocomplete="new-password"
            maxlength="128"
            :disabled="busy"
            class="theme-control mt-1 w-full rounded-lg border p-2"
        /></label>
      </div>
      <p v-else class="theme-warning">{{ t('history.backup.plaintext') }}</p>
      <label class="flex items-start gap-2"
        ><input v-model="acknowledged" type="checkbox" :disabled="busy" class="mt-1" />{{
          t('history.backup.acknowledge')
        }}</label
      >
      <BaseButton
        size="sm"
        :disabled="busy || !acknowledged || !records.length"
        @click="exportBackup"
        >{{ t('history.backup.export') }}</BaseButton
      >
      <div class="space-y-3 border-t border-current/15 pt-4">
        <label class="block"
          >{{ t('history.backup.file')
          }}<input
            ref="fileInput"
            type="file"
            accept="application/json,.json"
            :disabled="busy"
            class="mt-2 block w-full text-xs"
            @change="chooseFile"
        /></label>
        <label class="block"
          >{{ t('history.backup.importPassword')
          }}<input
            v-model="importPassword"
            type="password"
            autocomplete="off"
            maxlength="128"
            :disabled="busy"
            class="theme-control mt-1 w-full rounded-lg border p-2"
        /></label>
        <BaseButton
          size="sm"
          variant="secondary"
          :disabled="busy || !selectedFile"
          @click="inspectBackup"
          >{{ t('history.backup.preview') }}</BaseButton
        >
        <template v-if="preview">
          <p>
            {{
              t('history.backup.previewCount', { added: preview.added, total: preview.rows.length })
            }}
          </p>
          <p v-if="preview.overflow" class="theme-warning">{{ t('history.backup.errors.full') }}</p>
          <ol class="max-h-52 space-y-2 overflow-y-auto">
            <li v-for="row in preview.rows" :key="row.index" class="break-words">
              {{ row.index + 1 }}. {{ row.filename }} ·
              {{ t(`history.backup.outcomes.${row.outcome}`) }}
            </li>
          </ol>
          <BaseButton
            size="sm"
            :disabled="busy || !preview.added || preview.overflow"
            @click="restore"
            >{{ t('history.backup.restore') }}</BaseButton
          >
        </template>
      </div>
      <p v-if="error" role="alert" class="text-red-500">{{ error }}</p>
      <p v-if="message" role="status">{{ message }}</p>
    </div>
  </details>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useRecordBackup } from '@/composables'
import BaseButton from './BaseButton.vue'
const { t } = useI18n()
const {
  records,
  managedCount,
  encrypted,
  acknowledged,
  password,
  confirmation,
  importPassword,
  selectedFile,
  fileInput,
  preview,
  busy,
  error,
  message,
  exportBackup,
  chooseFile,
  inspectBackup,
  restore
} = useRecordBackup()
</script>
