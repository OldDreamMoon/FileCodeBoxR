import { effectiveFilePolicy, fileMatchesTypeRules } from '@/utils/delivery-file-policy'
import { publicNoteLength } from '@/utils/publication-metadata'
import { useShareManagement } from './useShareManagement'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAlertStore } from '@/stores/alertStore'
import { useAdminStore } from '@/stores/adminStore'
import { useConfigStore } from '@/stores/configStore'
import { useFileDataStore } from '@/stores/fileData'
import type {
  ChunkUploadPhase,
  DeliveryBinding,
  DeliveryAccess,
  SendType,
  SentFileRecord,
  UploadProgress
} from '@/types'
import type { PendingChunkUpload } from '@/utils/upload-session-storage'
import { deliveryGrantActive } from '@/utils/delivery-storage'
import { getClipboardFile, insertTextAtSelection, isEditablePasteTarget } from '@/utils/clipboard-paste'
import { deliveryErrorMessage } from '@/utils/delivery-errors'
import { getStorageUnit } from '@/utils/convert'
import { calculateFileHash } from '@/utils/file-processing'
import {
  buildRecoveredSentRecord,
  buildSentRecord,
  isExpirationWithinLimit
} from '@/utils/send-record'
import { buildPickupWaitUrl } from '@/utils/share-url'
import { createSentRecordActions } from '@/utils/sent-record-actions'
import type { PendingCollection } from '@/utils/collection-storage'
import { pendingCollections, cancelCollection, acknowledgeCollection, collectionResult, pendingChunkUploads, useSendSubmit } from './useSendSubmit'

export function useSendFlow(
  options: {
    getDelivery?: () => DeliveryBinding | undefined
    getDeliveryAccess?: () => DeliveryAccess | undefined
    isDelivery?: () => boolean
    onDelivered?: () => void
  } = {}
) {
  const { t } = useI18n()
  const alertStore = useAlertStore()
  const adminStore = useAdminStore()
  const configStore = useConfigStore()
  const fileDataStore = useFileDataStore()
  const config = computed(() => configStore.config)
  const sendType = ref<SendType>('file')
  const selectedFile = ref<File | null>(null)
  const selectedFiles = ref<File[]>([])
  const textContent = ref('')
  const publicNote = ref('')
  const publicNoteCharacters = computed(() => publicNoteLength(publicNote.value))
  const expirationMethod = ref(config.value.expire_style[0] || 'day')
  const expirationValue = ref('1')
  const uploadProgress = ref(0)
  const uploadedBytes = ref(0)
  const totalBytes = ref(0)
  const uploadSpeed = ref(0)
  const lastProgressSnapshot = ref({ loaded: 0, time: 0 })
  const showDrawer = ref(false)
  const selectedRecord = ref<SentFileRecord | null>(null)
  const management = useShareManagement(selectedRecord)
  const isSubmitting = ref(false)
  const isCancelling = ref(false)
  const uploadPhase = ref<ChunkUploadPhase>('idle')
  const pendingCollectionRecords = ref(pendingCollections())
  const pendingUploads = ref(pendingChunkUploads())
  const refreshPendingUploads = () => {
    pendingUploads.value = pendingChunkUploads()
    pendingCollectionRecords.value = pendingCollections()
  }
  const uploadAreaStatus = computed(() => {
    if (['hashing', 'resuming', 'retrying'].includes(uploadPhase.value)) return 'initializing'
    if (uploadPhase.value === 'verifying') return 'confirming'
    if (uploadPhase.value === 'error') return 'error'
    return isSubmitting.value ? 'uploading' : 'idle'
  })
  const fileHash = ref('')
  const sendRecords = computed(() => fileDataStore.shareData)
  const filePolicy = computed(() => effectiveFilePolicy(config.value.upload_size, config.value.allowed_file_types || [], options.getDeliveryAccess?.()))
  const deliveryFilePolicyHint = computed(() => t('delivery.effectiveFileRules', {
    size: getStorageUnit(filePolicy.value.maximum),
    site: (options.getDeliveryAccess?.()?.global_allowed_file_types ?? config.value.allowed_file_types ?? []).join(', ') || '*',
    code: options.getDeliveryAccess?.()?.allowed_file_types?.join(', ') || t('delivery.inheritTypes')
  }))
  const uploadDescription = computed(() =>
    t('send.uploadArea.descriptionWithLimit', {
      size: getStorageUnit(filePolicy.value.maximum)
    })
  )
  const allowedFileTypes = computed(() => {
    const types = filePolicy.value.groups.find(group => group.length && !group.some(rule => rule === '*' || rule === '*/*')) || ['*']
    const normalized = types.map((type) => String(type).trim()).filter(Boolean)
    return normalized.length > 0 ? normalized : ['*']
  })
  const acceptedTypes = computed(() => {
    if (allowedFileTypes.value.some((type) => type === '*' || type === '*/*')) return '*'

    return allowedFileTypes.value
      .map((type) => {
        const normalizedType = type.toLowerCase()
        if (normalizedType.includes('/')) return normalizedType
        return normalizedType.startsWith('.') ? normalizedType : `.${normalizedType}`
      })
      .join(',')
  })
  const expirationOptions = computed(() =>
    config.value.expire_style.map((value) => ({
      value,
      label: getUnit(value)
    }))
  )
  watch(
    () => config.value.expire_style,
    (expire_style) => {
      if (expire_style.length > 0 && !expire_style.includes(expirationMethod.value)) {
        expirationMethod.value = expire_style[0]
      }
    },
    { immediate: true }
  )
  const notifyCopyResult = (message: string, type: 'success' | 'error') => {
    alertStore.showAlert(message, type)
  }
  const sentRecordActions = createSentRecordActions(notifyCopyResult, () => t('history.backup.outcomes.foreign'))
  const { currentUploadScope, chunkControl, cancelChunkUpload, submitFile, submitText } = useSendSubmit({
    getDelivery: options.getDelivery,
    getMaxFileSize: () => configStore.uploadSizeLimit,
    notify: (message, type) => alertStore.showAlert(message, type),
    translate: t,
    onPhase: (phase) => {
      uploadPhase.value = phase
    },
    onSession: refreshPendingUploads,
    onProgress: (progress: UploadProgress) => {
      const now = performance.now()
      if (lastProgressSnapshot.value.time > 0 && now > lastProgressSnapshot.value.time) {
        const deltaBytes = Math.max(0, progress.loaded - lastProgressSnapshot.value.loaded)
        const deltaSeconds = (now - lastProgressSnapshot.value.time) / 1000
        uploadSpeed.value = deltaSeconds > 0 ? deltaBytes / deltaSeconds : 0
      }

      lastProgressSnapshot.value = {
        loaded: progress.loaded,
        time: now
      }
      uploadedBytes.value = progress.loaded
      totalBytes.value = progress.total
      uploadProgress.value = progress.percentage
    },
    onHashCalculated: (hash) => {
      fileHash.value = hash
    }
  })
  onBeforeUnmount(() => chunkControl.pause())

  const canPause = computed(
    () =>
      isSubmitting.value &&
      !isCancelling.value &&
      ['hashing', 'resuming', 'uploading', 'retrying', 'verifying'].includes(uploadPhase.value)
  )
  const canCancel = computed(
    () =>
      !isCancelling.value &&
      uploadPhase.value !== 'idle' &&
      uploadPhase.value !== 'cancelled' &&
      Boolean(chunkControl.record || chunkControl.collection)
  )
  const handlePause = () => {
    chunkControl.pause()
    uploadSpeed.value = 0
    uploadPhase.value = 'paused'
  }
  const handleCancel = async (pending?: PendingChunkUpload) => {
    if (isCancelling.value || (pending && isSubmitting.value)) return
    isCancelling.value = true
    try {
      const { control, record, result } = await cancelChunkUpload(pending)
      if (result.state === 'ready' && result.result) {
        const recovered = buildRecoveredSentRecord(
          result.result,
          record?.fileSize || 0,
          t('send.transfer.publishedEarlier')
        )
        recovered.type = result.result.collection_id ? 'collection' : record?.kind === 'text' ? 'text' : 'file'
        recovered.publicationId = recovered.publicationId ?? record?.publicationID
        recovered.collectionId = result.result.collection_id
        recovered.managementToken = chunkControl.collection?.managementToken ?? record?.managementToken
        recovered.managementScope = currentUploadScope()
        if (fileDataStore.addShareDataRecord(recovered)) control.acknowledge()
        selectedRecord.value = recovered
        alertStore.showAlert(t('send.transfer.alreadyReady'), 'info')
      } else {
        alertStore.showAlert(
          t(result.cleanupPending ? 'send.transfer.cleanupPending' : 'send.transfer.cancelled'),
          'info'
        )
      }
      if (!pending || pending.capability === chunkControl.record?.capability) {
        uploadPhase.value = 'idle'
        resetUploadProgress()
      }
    } catch (error) {
      alertStore.showAlert(deliveryErrorMessage(error, t, t('send.transfer.cancelFailed')), 'error')
      if (!pending) uploadPhase.value = 'error'
    } finally {
      isCancelling.value = false
      refreshPendingUploads()
    }
  }
  const cancelPendingCollection = async (record: PendingCollection) => {
    if (isSubmitting.value || isCancelling.value) return
    isCancelling.value = true
    try {
      const status = await cancelCollection(record)
      if (status.state === 'ready') {
        const result = collectionResult(status).detail!
        const recovered = buildRecoveredSentRecord(result, record.members.reduce((sum, member) => sum+member.fileSize, 0), result.expired_at || '')
        recovered.type = 'collection'; recovered.publicationId = result.collection_id
        recovered.collectionId = result.collection_id; recovered.managementToken = record.managementToken; recovered.managementScope = currentUploadScope()
        if (fileDataStore.addShareDataRecord(recovered)) {
          acknowledgeCollection(record)
          if (chunkControl.collection?.capability === record.capability) chunkControl.acknowledge()
        }
        selectedRecord.value = recovered
      }
    } catch (error) { alertStore.showAlert(error instanceof Error ? error.message : String(error), 'error') }
    finally { isCancelling.value = false; refreshPendingUploads() }
  }

  const pendingExpiry = (record: PendingChunkUpload) => {
    const deadline = record.idleExpiresAt || record.absoluteExpiresAt
    return deadline ? new Date(deadline).toLocaleString() : t('send.transfer.awaitingStatus')
  }

  // 游客上传关闭且未登录：整页引导登录（发送页在选文件前就展示状态，
  // 避免用户选完文件点上传才收到 403 提示）。后端 403 兜底始终保留。
  const guestUploadBlocked = computed(
    () => !options.isDelivery?.() && config.value.open_upload === 0 && !adminStore.hasToken
  )

  const checkOpenUpload = () => {
    if (options.isDelivery?.()) {
      const grant = options.getDelivery?.()
      if (!deliveryGrantActive(grant)) {
        alertStore.showAlert(t('delivery.grantMissing'), 'error')
        return false
      }
      return true
    }
    if (config.value.open_upload === 0 && !adminStore.hasToken) {
      alertStore.showAlert(t('send.messages.guestUploadDisabled'), 'error')
      return false
    }
    return true
  }

  const resetUploadProgress = () => {
    uploadProgress.value = 0
    uploadedBytes.value = 0
    totalBytes.value = 0
    uploadSpeed.value = 0
    lastProgressSnapshot.value = { loaded: 0, time: 0 }
  }

  const checkFileSize = (file: File) => {
    if (file.size > filePolicy.value.maximum) {
      alertStore.showAlert(
        t('send.messages.fileSizeExceeded', { size: getStorageUnit(filePolicy.value.maximum) }),
        'error'
      )
      selectedFile.value = null
      return false
    }
    return true
  }

  const checkFileType = (file: File) => {
    const denied = filePolicy.value.groups.find(rules => !fileMatchesTypeRules(file, rules))
    if (denied) alertStore.showAlert(t('send.messages.fileTypeNotAllowed', { types: denied.join(', ') }), 'error')
    return !denied
  }

  const checkExpirationTime = (method: string, value: string): boolean =>
    isExpirationWithinLimit(method, value, config.value.max_save_seconds || 0)

  const checkUpload = () => {
    if (!selectedFile.value) return false
    if (!checkOpenUpload()) return false
    if (!checkFileSize(selectedFile.value)) return false
    if (!checkFileType(selectedFile.value)) return false
    if (!checkExpirationTime(expirationMethod.value, expirationValue.value)) return false
    return true
  }

  let fileSelectionGeneration = 0

  const handleFileSelected = async (file: File) => {
    if (isSubmitting.value || isCancelling.value) return
    uploadPhase.value = 'idle'
    resetUploadProgress()
    if (!checkOpenUpload()) return
    if (!checkFileSize(file)) return
    if (!checkFileType(file)) return
    const generation = ++fileSelectionGeneration
    selectedFile.value = file
    selectedFiles.value = []
    fileHash.value = ''
    const hash = await calculateFileHash(file)
    if (generation === fileSelectionGeneration && selectedFile.value === file) {
      fileHash.value = hash
    }
  }

  const handleFilesSelected = async (files: File[]) => {
    if (isSubmitting.value || isCancelling.value) return
    uploadPhase.value = 'idle'
    resetUploadProgress()
    if (!checkOpenUpload()) return
    const invalidFile = files.find((file) => !checkFileSize(file) || !checkFileType(file))
    if (invalidFile) return
    fileSelectionGeneration++
    selectedFiles.value = files
    selectedFile.value = null
    fileHash.value = ''
  }

  const handleFileDrop = async (event: DragEvent) => {
    if (isSubmitting.value || isCancelling.value) return
    if (!event.dataTransfer?.files || event.dataTransfer.files.length === 0) return
    const files = Array.from(event.dataTransfer.files)
    if (files.length === 1) {
      const file = files[0]
      if (!checkOpenUpload()) return
      if (!checkFileSize(file)) return
      if (!checkFileType(file)) return
      if (!checkExpirationTime(expirationMethod.value, expirationValue.value)) return
      const generation = ++fileSelectionGeneration
      selectedFile.value = file
      selectedFiles.value = []
      fileHash.value = ''
      const hash = await calculateFileHash(file)
      if (generation === fileSelectionGeneration && selectedFile.value === file) {
        fileHash.value = hash
      }
    } else {
      if (!checkOpenUpload()) return
      const invalidFile = files.find((file) => !checkFileSize(file) || !checkFileType(file))
      if (invalidFile) return
      fileSelectionGeneration++
      selectedFiles.value = files
      selectedFile.value = null
      fileHash.value = ''
    }
  }

  const handlePaste = async (event: ClipboardEvent) => {
    // Passwords, notes and local filters must never become a send draft.
    if (isEditablePasteTarget(event.target)) return
    if (isSubmitting.value || isCancelling.value) return
    const items = event.clipboardData?.items
    if (!items) return
    event.preventDefault()

    const file = getClipboardFile(items)
    if (file) {
      if (file.size === 0) {
        alertStore.showAlert(t('send.messages.emptyFileError'), 'error')
        return
      }
      if (
        !checkOpenUpload() ||
        !checkFileSize(file) ||
        !checkFileType(file) ||
        !checkExpirationTime(expirationMethod.value, expirationValue.value)
      ) {
        return
      }

      const generation = ++fileSelectionGeneration
      selectedFile.value = file
      selectedFiles.value = []
      fileHash.value = ''

      try {
        const hash = await calculateFileHash(file)
        if (generation === fileSelectionGeneration && selectedFile.value === file) {
          fileHash.value = hash
        }
        alertStore.showAlert(
          t('send.messages.fileAddedFromClipboard', { filename: file.name }),
          'success'
        )
      } catch (err) {
        alertStore.showAlert(t('send.messages.fileProcessingFailed'), 'error')
        console.error('File hash calculation failed:', err)
      }
      return
    }

    const textItem = items[0]
    if (!textItem) return

    sendType.value = 'text'
    textItem.getAsString((str: string) => {
      const trimmedStr = str.trim()
      if (!trimmedStr) return

      const textareaElement = document.getElementById('text-content') as HTMLTextAreaElement
      if (!textareaElement) {
        textContent.value += trimmedStr
        return
      }

      const insertion = insertTextAtSelection({
        text: textContent.value,
        insertText: trimmedStr,
        selectionStart: textareaElement.selectionStart,
        selectionEnd: textareaElement.selectionEnd
      })
      textContent.value = insertion.value

      setTimeout(() => {
        textareaElement.setSelectionRange(insertion.cursor, insertion.cursor)
        textareaElement.focus()
      }, 0)
    })
  }

  const getUnit = (value: string = expirationMethod.value) => {
    switch (value) {
      case 'day':
        return t('send.expiration.units.days')
      case 'hour':
        return t('send.expiration.units.hours')
      case 'minute':
        return t('send.expiration.units.minutes')
      case 'count':
        return t('send.expiration.units.times')
      case 'forever':
        return t('send.expiration.units.forever')
      default:
        return ''
    }
  }

  const handleSubmit = async () => {
    if (isSubmitting.value || isCancelling.value) return
    isSubmitting.value = true
    lastProgressSnapshot.value = { loaded: uploadedBytes.value, time: 0 }

    try {
      if (sendType.value === 'file' && !selectedFile.value && selectedFiles.value.length === 0) {
        alertStore.showAlert(t('send.messages.selectFile'), 'error')
        return
      }
      if (sendType.value === 'text' && !textContent.value.trim()) {
        alertStore.showAlert(t('send.messages.enterText'), 'error')
        return
      }
      if (!checkOpenUpload()) {
        return
      }
      if (expirationMethod.value !== 'forever' && !expirationValue.value) {
        alertStore.showAlert(t('send.messages.enterExpirationValue'), 'error')
        return
      }

      if (!checkExpirationTime(expirationMethod.value, expirationValue.value)) {
        const maxDays = Math.floor(config.value.max_save_seconds / 86400)
        alertStore.showAlert(t('send.messages.expirationTooLong', { days: maxDays }), 'error')
        return
      }

      const expireValue = expirationValue.value ? parseInt(expirationValue.value) : 1
      let response
      if (sendType.value === 'file') {
        response = await submitFile({
          publicNote: publicNote.value,
          selectedFile: selectedFile.value,
          selectedFiles: selectedFiles.value,
          expireValue,
          expire_style: expirationMethod.value,
          enable_chunk: Boolean(config.value.enable_chunk),
          collectionSupported: configStore.publicMeta.features?.collections === true,
          validateFileSize: checkFileSize
        })
      } else {
        response = await submitText({
          text: textContent.value,
          expireValue,
          expire_style: expirationMethod.value
        })
      }

      if (!response) return

      if (response?.code === 200) {
        const newRecord = buildSentRecord({
          response,
          sendType: sendType.value,
          textContent: textContent.value,
          selectedFile: selectedFile.value,
          selectedFiles: selectedFiles.value,
          expirationMethod: expirationMethod.value,
          expirationValue: expirationValue.value,
          translate: t,
          getUnit
        })
        newRecord.collectionId = (response.detail as import('@/types').FileUploadResponse)?.collection_id
        newRecord.publicationId = newRecord.collectionId ?? newRecord.publicationId ?? chunkControl.record?.publicationID
        newRecord.managementToken = chunkControl.collection?.managementToken ?? chunkControl.record?.managementToken
        newRecord.managementScope = currentUploadScope()
        const saved = fileDataStore.addShareDataRecord(newRecord)
        if (saved)
          chunkControl.acknowledge()
        if (options.isDelivery?.()) options.onDelivered?.()
        if (!saved) alertStore.showAlert(t('send.transfer.saveResultFailed'), 'warning')
        alertStore.showAlert(
          t('send.messages.sendSuccess', { code: newRecord.retrieveCode }),
          'success'
        )
        selectedFile.value = null
        selectedFiles.value = []
        textContent.value = ''
        publicNote.value = ''
        resetUploadProgress()
        uploadPhase.value = 'idle'
        selectedRecord.value = newRecord
        await sentRecordActions.copyLink(newRecord)
      } else {
        throw new Error(t('send.messages.serverError'))
      }
    } catch (error: unknown) {
      if ((error as { code?: string })?.code === 'UPLOAD_STOPPED') return
      uploadPhase.value = 'error'
      alertStore.showAlert(deliveryErrorMessage(error, t, t('send.messages.sendFailed')), 'error')
    } finally {
      uploadSpeed.value = 0
      refreshPendingUploads()
      isSubmitting.value = false
    }
  }

  const toggleDrawer = () => {
    showDrawer.value = !showDrawer.value
  }

  const viewDetails = (record: SentFileRecord) => {
    selectedRecord.value = record
  }

  const closeDetails = () => {
    selectedRecord.value = null
  }

  const deleteRecord = (id: number) => {
    const index = fileDataStore.shareData.findIndex((record) => record.id === id)
    if (index !== -1) {
      fileDataStore.deleteShareData(index)
    }
  }

  return {
    config,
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
    pickupWaitUrl: (record: PendingChunkUpload) => record.reservedCode && record.publicationID ? buildPickupWaitUrl(record.reservedCode, record.publicationID) : '',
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
    deleteRecord,
    copySentRecordCode: sentRecordActions.copyCode,
    copySentRecordLink: sentRecordActions.copyLink,
    copySentRecordWgetCommand: sentRecordActions.copyWgetCommand,
    getQRCodeValue: sentRecordActions.getQRCodeValue,
    getUnit,
    handleFileDrop,
    handleFileSelected,
    handleFilesSelected,
    handlePaste,
    handleSubmit,
    toggleDrawer,
    viewDetails
  }
}
