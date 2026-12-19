<template>
  <div
    class="relative flex min-h-screen flex-col items-center justify-center overflow-hidden p-4 font-sans transition-colors duration-700 sm:p-8"
    :class="[
      isDarkMode ? 'text-zinc-100' : 'text-zinc-900',
      hasBackground ? '' : isDarkMode ? 'bg-zinc-950' : 'bg-[#f5f5f7]'
    ]"
    :style="backgroundStyle"
    @paste="handlePaste"
  >
    <div
      v-if="hasBackground"
      class="pointer-events-none absolute inset-0"
      :class="isDarkMode ? 'bg-zinc-950/45' : 'bg-white/20'"
      aria-hidden="true"
    ></div>
    <div class="relative z-10 w-full max-w-md">
      <div
        class="relative overflow-hidden rounded-[2rem] border backdrop-blur-3xl transition-all duration-500 sm:rounded-[2.5rem]"
        :class="
          isDarkMode
            ? 'border-white/10 bg-zinc-900/75 shadow-[0_24px_80px_-32px_rgba(255,255,255,0.18)]'
            : 'border-white/70 bg-white/80 shadow-[0_24px_70px_-28px_rgba(24,24,27,0.18)]'
        "
      >
        <div
          class="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent"
        ></div>

        <div class="px-5 pb-7 pt-8 sm:px-8 sm:pb-10 sm:pt-12">
          <PageHeader
            :title="deliveryRequested ? t('delivery.entryTitle') : t('send.title')"
            :subtitle="
              deliveryMissing
                ? t('delivery.grantMissing')
                : guestUploadBlocked
                  ? t('send.messages.guestUploadDisabled')
                  : sendType === 'file'
                    ? t('send.uploadArea.placeholder')
                    : t('send.uploadArea.textInput')
            "
            mode="send"
            @title-click="toRetrieve"
          />
          <div
            v-if="deliveryRequested && deliveryAccess"
            class="mb-5 space-y-2 rounded-xl border border-current/15 p-4 text-sm"
          >
            <p class="font-medium">{{ t('delivery.using', { id: deliveryAccess.delivery_id }) }}</p>
            <p>{{ t('delivery.remaining', { count: deliveryAccess.remaining }) }}</p>
            <p class="text-xs opacity-75">
              {{
                t('delivery.deadline', {
                  time: new Date(
                    deliveryAccess.effective_grant_expires_at || deliveryAccess.grant_expires_at
                  ).toLocaleString()
                })
              }}
            </p>
            <p v-if="sendType === 'file'" class="text-xs leading-relaxed opacity-75">{{ deliveryFilePolicyHint }}</p>
            <p class="text-xs opacity-75">{{ t('delivery.resumeHint') }}</p>
            <router-link v-if="!isSubmitting" to="/delivery" class="inline-block underline">{{
              t('delivery.changeCode')
            }}</router-link>
          </div>
          <router-link
            v-if="!deliveryRequested"
            to="/delivery"
            class="mb-5 inline-block text-sm underline"
            >{{ t('delivery.entryTitle') }}</router-link
          >
          <details
            v-if="pendingUploads.length"
            class="mb-5 rounded-xl border border-current/15 p-3 text-sm"
          >
            <summary class="cursor-pointer font-medium">
              {{ t('send.transfer.pending', { count: pendingUploads.length }) }}
            </summary>
            <p class="mt-2 text-xs leading-relaxed opacity-75">{{ t('send.transfer.reselect') }}</p>
            <ul class="mt-3 max-h-48 space-y-3 overflow-auto">
              <li
                v-for="upload in pendingUploads"
                :key="upload.capability"
                class="flex items-center justify-between gap-2"
              >
                <div class="min-w-0">
                  <p class="truncate">{{ upload.fileName }}</p>
                  <button v-if="upload.kind !== 'text'" type="button" class="mt-1 text-xs underline" :disabled="isSubmitting || isCancelling" @click="publicNote = upload.publicNote ?? ''">{{ t('publication.restoreNote') }}</button>
                  <p class="text-xs opacity-65">
                    {{ t('send.transfer.deadline', { time: pendingExpiry(upload) }) }}
                    <a v-if="pickupWaitUrl(upload)" :href="pickupWaitUrl(upload)" target="_blank" rel="noopener" class="block underline">{{ t('pickup.title') }} · {{ upload.reservedCode }}</a>
                  </p>
                </div>
                <button
                  type="button"
                  class="shrink-0 rounded-lg border px-2 py-1 text-xs disabled:opacity-40"
                  :disabled="isSubmitting || isCancelling"
                  @click="handleCancel(upload)"
                >
                  {{ t('send.transfer.cancel') }}
                </button>
              </li>
            </ul>
          </details>
          <div
            v-if="guestUploadBlocked || deliveryMissing"
            class="flex flex-col items-center gap-4 rounded-2xl border border-dashed px-6 py-10 text-center"
            :class="
              isDarkMode
                ? 'border-white/15 bg-zinc-900/60 text-zinc-300'
                : 'border-zinc-300 bg-zinc-50 text-zinc-600'
            "
          >
            <span
              class="flex h-14 w-14 items-center justify-center rounded-full"
              :class="isDarkMode ? 'bg-zinc-800' : 'bg-white shadow-sm'"
            >
              <LockIcon class="h-6 w-6" />
            </span>
            <div class="space-y-1.5">
              <p class="text-base font-semibold">
                {{
                  deliveryMissing
                    ? t('delivery.entryTitle')
                    : t('send.messages.guestUploadBlockedTitle')
                }}
              </p>
              <p
                class="text-sm leading-relaxed"
                :class="isDarkMode ? 'text-zinc-400' : 'text-zinc-500'"
              >
                {{
                  deliveryMissing
                    ? t('delivery.grantMissing')
                    : t('send.messages.guestUploadBlockedDesc')
                }}
              </p>
            </div>
            <button
              type="button"
              class="rounded-xl px-5 py-2.5 text-sm font-semibold transition-colors"
              :class="
                isDarkMode
                  ? 'bg-zinc-100 text-zinc-900 hover:bg-white'
                  : 'bg-zinc-900 text-white hover:bg-zinc-700'
              "
              @click="deliveryMissing ? router.push('/delivery') : goLoginForUpload()"
            >
              {{
                deliveryMissing
                  ? t('delivery.enterCode')
                  : t('send.messages.guestUploadBlockedAction')
              }}
            </button>
          </div>

          <form v-else @submit.prevent="handleSubmit" class="space-y-6 sm:space-y-8">
            <section v-if="pendingCollectionRecords.length" class="space-y-3 rounded-xl border border-current/15 p-4">
              <p>{{ t('collection.resume') }}</p>
              <div v-for="collection in pendingCollectionRecords" :key="collection.capability" class="flex flex-wrap items-center gap-3 text-sm">
                <span>{{ collection.members.length }} {{ t('collection.files') }} · {{ collection.code || '…' }}</span>
                <button type="button" class="text-xs underline" :disabled="isSubmitting || isCancelling" @click="publicNote = collection.publicNote ?? ''">{{ t('publication.restoreNote') }}</button>
                <button type="button" class="rounded-lg border px-3 py-2" :disabled="isSubmitting || isCancelling" @click="cancelPendingCollection(collection)">{{ t('send.transfer.cancel') }}</button>
              </div>
            </section>
            <p v-if="selectedFiles.length > 1" class="text-sm opacity-80">{{ t('collection.sendHint') }}</p>
            <fieldset :disabled="isSubmitting || isCancelling" class="space-y-6">
              <SendTypeSelector
                :selected-type="sendType"
                @update:selected-type="sendType = $event"
              />

              <transition name="fade" mode="out-in">
                <div v-if="sendType === 'file'" key="file" class="grid grid-cols-1 gap-8">
                  <FileUploadArea
                    class="payload-panel"
                    :selected-file="selectedFile"
                    :selected-files="selectedFiles"
                    :progress="uploadProgress"
                    :uploaded-bytes="uploadedBytes"
                    :total-bytes="totalBytes"
                    :upload-speed="uploadSpeed"
                    :upload-status="uploadAreaStatus"
                    :description="uploadDescription"
                    :accepted-types="acceptedTypes"
                    @file-selected="handleFileSelected"
                    @files-selected="handleFilesSelected"
                    @file-drop="handleFileDrop"
                  />
                </div>
                <div v-else key="text" class="grid grid-cols-1 gap-8">
                  <TextInputArea
                    v-model="textContent"
                    class="payload-panel"
                    :placeholder="t('send.uploadArea.textInput')"
                  />
                </div>
              </transition>
              <div v-if="sendType === 'file'" class="space-y-2 text-sm">
                <label for="public-note" class="font-medium">{{ t('publication.note') }}</label>
                <textarea id="public-note" v-model="publicNote" rows="3" aria-describedby="public-note-hint"
                  class="w-full resize-y rounded-xl border border-current/25 bg-transparent p-3 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  :aria-invalid="publicNoteCharacters > 1000" />
                <p id="public-note-hint" class="text-xs opacity-75">{{ t('publication.inputHint') }}</p>
                <p class="text-xs" :class="publicNoteCharacters > 1000 ? 'text-red-500' : 'opacity-75'">{{ publicNoteCharacters }} / 1000</p>
              </div>
              <ExpirationSelector
                v-model:expiration-method="expirationMethod"
                v-model:expiration-value="expirationValue"
                :options="expirationOptions"
              />
            </fieldset>
            <div
              v-if="sendType === 'file' && uploadPhase !== 'idle'"
              class="space-y-3"
              role="status"
              aria-live="polite"
            >
              <p class="text-sm leading-relaxed opacity-80">
                {{ t(`send.transfer.phases.${uploadPhase}`) }}
              </p>
              <div class="flex gap-3">
                <button
                  v-if="canPause"
                  type="button"
                  class="rounded-lg border px-4 py-2 text-sm"
                  @click="handlePause"
                >
                  {{ t('send.transfer.pause') }}
                </button>
                <button
                  v-if="canCancel"
                  type="button"
                  class="rounded-lg border px-4 py-2 text-sm"
                  @click="handleCancel()"
                >
                  {{ t('send.transfer.cancel') }}
                </button>
              </div>
              <p v-if="isCancelling" class="text-sm">{{ t('send.transfer.cancelling') }}</p>
            </div>
            <button
              type="submit"
              :disabled="isSubmitting || isCancelling"
              class="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold tracking-wide transition-all duration-300 sm:rounded-2xl sm:py-4 sm:text-base"
              :class="
                isSubmitting || isCancelling
                  ? isDarkMode
                    ? 'cursor-not-allowed border border-zinc-700/30 bg-zinc-800/50 text-zinc-500'
                    : 'cursor-not-allowed border border-slate-200/50 bg-slate-100 text-slate-400'
                  : isDarkMode
                    ? 'bg-zinc-200 text-zinc-950 shadow-[0_10px_28px_-12px_rgba(255,255,255,0.45)] hover:-translate-y-0.5 hover:bg-white hover:shadow-[0_16px_34px_-14px_rgba(255,255,255,0.5)]'
                    : 'bg-zinc-800 text-white shadow-[0_10px_28px_-12px_rgba(24,24,27,0.35)] hover:-translate-y-0.5 hover:bg-zinc-900 hover:shadow-[0_16px_34px_-14px_rgba(24,24,27,0.42)]'
              "
            >
              <LoaderCircleIcon v-if="isSubmitting" class="h-4 w-4 animate-spin sm:h-5 sm:w-5" />
              <SendIcon v-else class="h-4 w-4 sm:h-5 sm:w-5" />
              {{
                isSubmitting
                  ? t('send.submitting')
                  : ['paused', 'error'].includes(uploadPhase)
                    ? t('send.transfer.continue')
                    : t('send.submit')
              }}
            </button>
          </form>
        </div>

        <div
          class="flex items-center justify-between border-t px-5 py-3.5 transition-colors sm:px-8 sm:py-6"
          :class="
            isDarkMode ? 'border-zinc-800/60 bg-zinc-900/40' : 'border-slate-100 bg-slate-50/50'
          "
        >
          <router-link
            to="/"
            class="group flex items-center gap-1.5 text-xs font-medium transition-colors sm:gap-2 sm:text-sm"
            :class="
              isDarkMode
                ? 'text-zinc-400 hover:text-zinc-100'
                : 'text-slate-500 hover:text-zinc-950'
            "
          >
            <CloudDownloadIcon
              class="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 sm:h-4 sm:w-4"
            />
            {{ t('send.needRetrieveFile') }}
          </router-link>
          <button
            type="button"
            @click="toggleDrawer"
            class="group flex items-center gap-1.5 text-xs font-medium transition-colors sm:gap-2 sm:text-sm"
            :class="
              isDarkMode
                ? 'text-zinc-400 hover:text-zinc-100'
                : 'text-slate-500 hover:text-zinc-950'
            "
          >
            <HistoryIcon
              class="h-3.5 w-3.5 transition-transform group-hover:-rotate-12 sm:h-4 sm:w-4"
            />
            {{ t('send.sendRecords') }}
          </button>
        </div>
      </div>
    </div>

    <SideDrawer :visible="showDrawer" :title="t('send.sendRecords')" @close="toggleDrawer">
      <div class="min-h-0 flex-1 overflow-y-auto">
      <RecordBackupPanel />
      <SentRecordList
        :records="sendRecords"
        @copy-link="copySentRecordLink"
        @view-details="viewDetails"
        @delete-record="deleteRecord"
      />
      </div>
    </SideDrawer>

    <SentRecordDetailModal
      :record="selectedRecord"
      :management="management"
      :get-q-r-code-value="getQRCodeValue"
      @close="closeDetails"
      @copy-code="copySentRecordCode"
      @copy-link="copySentRecordLink"
      @copy-wget="copySentRecordWgetCommand"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import {
  CloudDownloadIcon,
  HistoryIcon,
  LoaderCircleIcon,
  LockIcon,
  SendIcon
} from 'lucide-vue-next'
import PageHeader from '@/components/common/PageHeader.vue'
import SendTypeSelector from '@/components/common/SendTypeSelector.vue'
import FileUploadArea from '@/components/common/FileUploadArea.vue'
import ExpirationSelector from '@/components/common/ExpirationSelector.vue'
import TextInputArea from '@/components/common/TextInputArea.vue'
import SideDrawer from '@/components/common/SideDrawer.vue'
import RecordBackupPanel from '@/components/common/RecordBackupPanel.vue'
import SentRecordList from '@/components/common/SentRecordList.vue'
import SentRecordDetailModal from '@/components/common/SentRecordDetailModal.vue'
import {
  useDeliveryContext,
  useInjectedDarkMode,
  useSendFlow,
  useSiteBackground
} from '@/composables'
import { ROUTES } from '@/constants'

const isDarkMode = useInjectedDarkMode()
const { hasBackground, backgroundStyle } = useSiteBackground()
const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const {
  requested: deliveryRequested,
  access: deliveryAccess,
  binding: deliveryBinding,
  active: deliveryActive,
  refresh: refreshDelivery
} = useDeliveryContext(() => route.query.delivery)
const deliveryMissing = computed(() => deliveryRequested.value && !deliveryActive.value)
const {
  guestUploadBlocked,
  sendType,
  selectedFile,
  selectedFiles,
  textContent,
  publicNote,
  publicNoteCharacters,
  expirationMethod,
  expirationValue,
  uploadProgress,
  uploadedBytes,
  totalBytes,
  uploadSpeed,
  acceptedTypes,
  showDrawer,
  management,
  selectedRecord,
  isSubmitting,
  isCancelling,
  uploadPhase,
  uploadAreaStatus,
  pickupWaitUrl,
  pendingCollectionRecords,
  cancelPendingCollection,
  pendingUploads,
  pendingExpiry,
  canPause,
  canCancel,
  handlePause,
  handleCancel,
  sendRecords,
  uploadDescription,
  deliveryFilePolicyHint,
  expirationOptions,
  closeDetails,
  copySentRecordCode,
  copySentRecordLink,
  copySentRecordWgetCommand,
  deleteRecord,
  getQRCodeValue,
  handleFileDrop,
  handleFileSelected,
  handleFilesSelected,
  handlePaste,
  handleSubmit,
  toggleDrawer,
  viewDetails
} = useSendFlow({
  getDelivery: () => deliveryBinding.value,
  getDeliveryAccess: () => deliveryAccess.value,
  isDelivery: () => deliveryRequested.value,
  onDelivered: refreshDelivery
})

const goLoginForUpload = () => {
  router.push({ path: ROUTES.LOGIN, query: { redirect: ROUTES.SEND } })
}

const toRetrieve = () => {
  router.push('/')
}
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

.fade-enter-to,
.fade-leave-from {
  opacity: 1;
  transform: translateY(0);
}

:deep(.payload-panel) {
  height: 10rem;
  min-height: 10rem;
}

:deep(.payload-panel textarea) {
  height: 100%;
}

@media (min-width: 640px) {
  :deep(.payload-panel) {
    height: 12rem;
    min-height: 12rem;
  }
}

select option {
  padding: 8px;
  margin: 4px;
  border-radius: 6px;
}

select option:checked {
  background: rgb(99 102 241 / 0.12) !important;
  color: rgb(79 70 229) !important;
}

.dark select option:checked {
  background: rgb(8 145 178 / 0.25) !important;
  color: rgb(103 232 249) !important;
}

select option:hover {
  background-color: rgb(99 102 241 / 0.1);
}

.dark select option:hover {
  background-color: rgb(8 145 178 / 0.16);
}
</style>
