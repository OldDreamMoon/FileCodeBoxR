import { trustedChecksum } from '@/utils/publication-metadata'
import { computed, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { storeToRefs } from 'pinia'
import { CollectionService, PickupService, FileService, selectFileWithClaim, DownloadClaimControl } from '@/services'
import { useAlertStore } from '@/stores/alertStore'
import { useFileDataStore } from '@/stores/fileData'
import type { ReceivedFileRecord, ShareMetadataResponse, ShareSelectResponse } from '@/types'
import { copyToClipboard } from '@/utils/clipboard'
import { getErrorMessage, getResponseMessage } from '@/utils/common'
import { renderMarkdownPreview } from '@/utils/content-preview'
import { buildCollectionZipUrl, parsePickupLink, PickupInputError, type PickupInput } from '@/utils/share-url'
import { downloadReceivedRecord } from '@/utils/download-action'

type InputStatus = {
  readonly: boolean
  loading: boolean
}

export function useRetrieveFlow() {
  const { t } = useI18n()
  const alertStore = useAlertStore()
  const fileStore = useFileDataStore()
  const claimControl = new DownloadClaimControl()
  const { receiveData: records } = storeToRefs(fileStore)

  const collection = ref<import('@/types').CollectionStatus | null>(null)
  const waiting = ref<import('@/types').PickupStatus | null>(null)
  const identity = ref<PickupInput>({ code: '', publicationID: '' })
  const code = computed({ get: () => identity.value.code, set: (value: string) => setInput({ code: value, publicationID: '' }) })
  const publicationID = computed(() => identity.value.publicationID)
  const inputRejected = ref(false)
  let generation = 0
  let request: AbortController | undefined
  const inspectedFile = ref<ShareMetadataResponse | null>(null)
  const isInspecting = ref(false)
  const isRetrieving = ref(false)
  const inputStatus = ref<InputStatus>({
    readonly: false,
    loading: false
  })
  const error = ref('')
  const selectedRecord = ref<ReceivedFileRecord | null>(null)
  const previewMediaRecord = ref<ReceivedFileRecord | null>(null)
  const showDrawer = ref(false)
  const showPreview = ref(false)
  const showMediaPreview = ref(false)
  const renderedContent = ref('')
  const normalizedCode = computed(() => code.value.trim())
  const isWorking = computed(() => isInspecting.value || isRetrieving.value)
  const hasValidCode = computed(() => /^[a-zA-Z0-9]{5}$/.test(normalizedCode.value) && !inputRejected.value)

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 ' + t('fileSize.bytes')
    const k = 1024
    const sizes = [
      t('fileSize.bytes'),
      t('fileSize.kb'),
      t('fileSize.mb'),
      t('fileSize.gb'),
      t('fileSize.tb')
    ]
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  const createRecord = (detail: ShareSelectResponse): ReceivedFileRecord => {
    const isText =
      typeof detail.is_text === 'boolean'
        ? detail.is_text
        : detail.type
          ? detail.type === 'text'
          : detail.name === 'Text' && !detail.text.startsWith('/share/download')
    const content = isText ? (detail.content ?? detail.text) : null
    const downloadUrl = isText ? null : (detail.download_url ?? detail.text)

    return {
      id: Date.now(),
      code: detail.code,
      filename: detail.name,
      publicNote: detail.public_note,
      checksum: trustedChecksum(detail.checksum),
      size: formatFileSize(detail.size),
      downloadUrl,
      content,
      claimExpiresAt: detail.claim_expires_at,
      downloadViaProxy: detail.download_via_proxy,
      date: new Date().toLocaleString(),
      type: isText ? 'text' : 'file'
    }
  }

  const resetInspection = () => { inspectedFile.value = null; error.value = '' }
  function setInput(value: PickupInput) {
    generation++; request?.abort(); request = undefined
    identity.value = value; inputRejected.value = false
    inspectedFile.value = null; waiting.value = null; collection.value = null; error.value = ''
    selectedRecord.value = null; showPreview.value = false; renderedContent.value = ''
    isInspecting.value = false; isRetrieving.value = false
    inputStatus.value = { readonly: false, loading: false }
  }
  const prepareLink = (value: string) => {
    try { setInput(parsePickupLink(value)) }
    catch (cause) {
      generation++; request?.abort(); inputRejected.value = true
      inspectedFile.value = null; waiting.value = null; collection.value = null
      isInspecting.value = false; isRetrieving.value = false; inputStatus.value = { readonly: false, loading: false }
      error.value = t(`history.links.${cause instanceof PickupInputError ? cause.code : 'invalid'}`)
    }
  }
  const startRequest = () => {
    const version = ++generation
    request?.abort(); request = new AbortController()
    inputStatus.value = { readonly: true, loading: true }; error.value = ''
    return { version, signal: request.signal, code: normalizedCode.value, publication: publicationID.value || undefined }
  }
  const finishRequest = (version: number) => {
    if (version !== generation) return
    isInspecting.value = false; isRetrieving.value = false
    inputStatus.value = { readonly: false, loading: false }
  }
  const inspectCode = async () => {
    if (isWorking.value || !hasValidCode.value) return
    const current = startRequest(); isInspecting.value = true
    try {
      const response = await FileService.inspectFile(current.code, current.publication, current.signal)
      if (current.version !== generation) return
      if (response.code !== 200 || !response.detail) throw new Error('metadata unavailable')
      inspectedFile.value = response.detail
    } catch {
      if (current.version === generation) { inspectedFile.value = null; error.value = t('retrieve.messages.previewUnavailable') }
    } finally { finishRequest(current.version) }
  }

  const handleSubmit = async () => {
    if (isWorking.value) return
    if (!hasValidCode.value) {
      alertStore.showAlert(error.value || t('retrieve.messages.invalidCode'), 'error'); return
    }
    const current = startRequest(); isRetrieving.value = true
    const stale = () => current.version !== generation
    try {
      waiting.value = null; collection.value = null; inspectedFile.value = null
      try {
        const result = await CollectionService.select(current.code, current.publication, current.signal)
        if (stale()) return
        if (result.detail) {
          if (result.detail.state === 'ready') collection.value = result.detail
          else waiting.value = { code: result.detail.code, publication_id: result.detail.id, state: result.detail.state, progress: 0 }
          return
        }
      } catch (cause) { if (stale()) return; if ((cause as { response?: { status?: number } })?.response?.status !== 404) throw cause }
      try {
        const pickup = await PickupService.status(current.code, current.publication, current.signal)
        if (stale()) return
        if (pickup.detail && pickup.detail.state !== 'ready') { waiting.value = pickup.detail; return }
      } catch (cause) {
        if (stale()) return
        if (current.publication || (cause as { response?: { status?: number } })?.response?.status !== 404) throw cause
      }
      if (stale()) return
      const res = await selectFileWithClaim(current.code, {
        publicationID: current.publication, signal: current.signal, control: claimControl,
        onNotice: message => { if (!stale()) alertStore.showAlert(message, 'warning') }
      })
      if (stale()) return
      if (res.code === 200 && res.detail) {
        const newFileData = createRecord(res.detail)
        const existingIndex = fileStore.receiveData.findIndex(file => file.code === newFileData.code)
        if (existingIndex !== -1) fileStore.deleteReceiveData(existingIndex)
        fileStore.addReceiveData(newFileData)
        selectedRecord.value = newFileData
        if (newFileData.content) showPreview.value = true
        alertStore.showAlert(t('retrieve.messages.retrieveSuccess'), 'success')
      } else {
        error.value = getResponseMessage(res, t('retrieve.messages.unknownError'))
        alertStore.showAlert(t('retrieve.messages.retrieveFailure') + error.value, 'error')
      }
    } catch (cause) {
      if (!stale()) {
        error.value = getErrorMessage(cause, t('retrieve.messages.unknownError'))
        alertStore.showAlert(t('retrieve.messages.networkError') + error.value, 'error')
      }
    } finally { finishRequest(current.version) }
  }
  onUnmounted(() => { generation++; request?.abort() })

  const downloadCollectionMember = async (member: import('@/types').CollectionMember) => {
    if (!member.code || collection.value?.state !== 'ready') return
    try {
      const result = await selectFileWithClaim(member.code, { publicationID: collection.value.id })
      if (result.detail) await downloadReceivedRecord(createRecord(result.detail))
    } catch (cause) { alertStore.showAlert(getErrorMessage(cause, t('retrieve.messages.unknownError')), 'error') }
  }

  const copyContent = async () => {
    if (selectedRecord.value?.content) {
      await copyToClipboard(selectedRecord.value.content, {
        successMsg: t('fileRecord.contentCopied'),
        errorMsg: t('fileRecord.copyFailed'),
        notify: (message, type) => alertStore.showAlert(message, type)
      })
    }
  }

  const viewDetails = (record: ReceivedFileRecord) => {
    selectedRecord.value = record
  }

  const closeDetails = () => {
    selectedRecord.value = null
  }

  const deleteRecord = (id: number) => {
    const index = records.value.findIndex((record) => record.id === id)
    if (index !== -1) {
      fileStore.deleteReceiveData(index)
    }
  }

  const toggleDrawer = () => {
    showDrawer.value = !showDrawer.value
  }

  const downloadRecord = async (record: ReceivedFileRecord) => {
    try {
      await downloadReceivedRecord(record)
    } catch (err: unknown) {
      alertStore.showAlert(getErrorMessage(err, t('common.downloadFailed')), 'error')
    }
  }

  const showContentPreview = () => {
    showPreview.value = true
  }

  const closeContentPreview = () => {
    showPreview.value = false
  }

  const showFilePreview = () => {
    if (!selectedRecord.value) return
    previewMediaRecord.value = selectedRecord.value
    showMediaPreview.value = true
  }

  const closeFilePreview = () => {
    showMediaPreview.value = false
    previewMediaRecord.value = null
  }

  watch(
    () => selectedRecord.value?.content,
    async (content) => {
      if (content) {
        const rendered = await renderMarkdownPreview(content)
        if (selectedRecord.value?.content === content) renderedContent.value = rendered
      } else {
        renderedContent.value = ''
      }
    },
    { immediate: true }
  )

  return {
    prepareLink,
    publicationID,
    collection,
    downloadCollectionMember,
    collectionZipUrl: computed(() => collection.value ? buildCollectionZipUrl(collection.value.code, collection.value.id) : ''),
    waiting,
    code,
    inspectedFile,
    isInspecting,
    isRetrieving,
    isWorking,
    hasValidCode,
    inputStatus,
    error,
    records,
    selectedRecord,
    previewMediaRecord,
    showDrawer,
    showPreview,
    showMediaPreview,
    renderedContent,
    closeFilePreview,
    closeContentPreview,
    closeDetails,
    copyContent,
    deleteRecord,
    downloadRecord,
    handleSubmit,
    inspectCode,
    resetInspection,
    showFilePreview,
    showContentPreview,
    toggleDrawer,
    viewDetails
  }
}
