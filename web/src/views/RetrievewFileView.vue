<template>
  <div
    class="relative flex min-h-screen flex-col items-center justify-center overflow-hidden p-4 font-sans transition-colors duration-700 sm:p-8"
    :class="[
      isDarkMode ? 'text-zinc-100' : 'text-zinc-900',
      hasBackground ? '' : isDarkMode ? 'bg-zinc-950' : 'bg-[#f5f5f7]'
    ]"
    :style="backgroundStyle"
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

        <div class="px-5 pb-8 pt-8 sm:px-8 sm:pb-10 sm:pt-12">
          <PageHeader
            :title="t('retrieve.title')"
            :subtitle="t('retrieve.codeInput.placeholder')"
            mode="retrieve"
            @title-click="toSend"
          />
          <RouterLink v-if="waiting" class="mb-4 block rounded-xl border p-4 text-center" :to="{ path: '/wait', query: { code: waiting.code, publication_id: waiting.publication_id } }">{{ t('pickup.title') }} · {{ t(`pickup.states.${waiting.state}`) }}</RouterLink>
          <section v-if="collection" class="mb-5 space-y-3 rounded-xl border border-current/15 p-4">
            <h2 class="font-semibold">{{ t('collection.title') }} · {{ collection.code }}</h2>
            <PublicationDetails :note="collection.public_note" :show-checksum="false" />
            <p class="text-xs opacity-70">{{ t('collection.downloadHint') }}</p>
            <div v-for="member in collection.members" :key="member.id" class="space-y-2 text-sm">
              <p class="break-words">{{ member.position + 1 }}. {{ member.name }}</p>
              <details class="rounded-lg border border-current/15 p-2">
                <summary class="cursor-pointer">{{ t('publication.checksum') }}</summary>
                <PublicationDetails class="mt-2" :value="member.checksum" />
              </details>
              <button class="shrink-0 rounded-lg border px-3 py-2" @click="downloadCollectionMember(member)">{{ t('collection.download') }}</button>
            </div>
            <a :href="collectionZipUrl" target="_blank" rel="noopener noreferrer" class="block rounded-xl bg-blue-600 p-3 text-center text-white">{{ t('collection.zip') }}</a>
          </section>
          <p v-if="publicationID" class="mb-3 text-xs opacity-75">{{ t('history.links.bound') }}</p>
          <p v-if="error" role="alert" class="mb-3 text-sm text-red-500">{{ error }}</p>
          <p class="mb-3 text-xs opacity-75">{{ t('history.links.hint') }}</p>
          <RetrieveForm
            v-model="code"
            :input-status="inputStatus"
            :error="!!error"
            @paste-link="prepareLink"
            @submit="handleSubmit"
          />
        </div>
        <PageFooter
          :link-text="$t('retrieve.needSendFile')"
          link-to="/send"
          :drawer-text="$t('retrieve.recordsDrawer')"
          @toggle-drawer="toggleDrawer"
        />
      </div>
    </div>

    <SideDrawer :visible="showDrawer" :title="$t('retrieve.recordsDrawer')" @close="toggleDrawer">
      <FileRecordList
        :records="records"
        @view-details="viewDetails"
        @download-record="downloadRecord"
        @delete-record="deleteRecord"
      />
    </SideDrawer>

    <FileDetailModal
      :visible="!!selectedRecord"
      :record="selectedRecord"
      @close="closeDetails"
      @preview-content="showContentPreview"
      @download-file="downloadRecord"
    />

    <ContentPreviewModal
      :visible="showPreview"
      :rendered-content="renderedContent"
      @close="closeContentPreview"
      @copy-content="copyContent"
    />
  </div>
</template>

<script setup lang="ts">
import { watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '@/components/common/PageHeader.vue'
import RetrieveForm from '@/components/common/RetrieveForm.vue'
import PageFooter from '@/components/common/PageFooter.vue'
import SideDrawer from '@/components/common/SideDrawer.vue'
import FileDetailModal from '@/components/common/FileDetailModal.vue'
import PublicationDetails from '@/components/common/PublicationDetails.vue'
import FileRecordList from '@/components/common/FileRecordList.vue'
import ContentPreviewModal from '@/components/common/ContentPreviewModal.vue'
import { useRetrieveFlow } from '@/composables'
import { useInjectedDarkMode, useSiteBackground } from '@/composables'

const isDarkMode = useInjectedDarkMode()
const { hasBackground, backgroundStyle } = useSiteBackground()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const {
  prepareLink,
  publicationID,
  collection,
  collectionZipUrl,
  downloadCollectionMember,
  waiting,
  code,
  inputStatus,
  error,
  records,
  selectedRecord,
  showDrawer,
  showPreview,
  renderedContent,
  closeContentPreview,
  closeDetails,
  copyContent,
  deleteRecord,
  downloadRecord,
  handleSubmit,
  showContentPreview,
  toggleDrawer,
  viewDetails
} = useRetrieveFlow()

const toSend = () => {
  router.push('/send')
}

watch(() => route.fullPath, () => {
  if (route.query.code !== undefined || route.query.publication_id !== undefined) prepareLink(window.location.href)
  else code.value = ''
}, { immediate: true })
</script>
