import type { SentFileRecord } from '@/types'
import { copyRetrieveCode, copyToClipboard } from '@/utils/clipboard'
import { buildSentRecordQrValue, buildWgetCommand } from '@/utils/share-url'

type CopyNotify = (message: string, type: 'success' | 'error') => void

export function createSentRecordActions(notify: CopyNotify, unavailable: () => string = () => '此记录属于其他站点，请在原站点使用。') {
  const copy = (record: SentFileRecord, command = false) => {
    const link = buildSentRecordQrValue(record)
    if (!link) { notify(unavailable(), 'error'); return Promise.resolve(false) }
    return copyToClipboard(command ? buildWgetCommand(record.retrieveCode, record.filename, record.collectionId ?? record.publicationId, !!record.collectionId) : link, { notify })
  }
  return {
    copyLink: (record: SentFileRecord) =>
      copy(record),
    copyCode: (record: SentFileRecord) =>
      copyRetrieveCode(record.retrieveCode, { notify }),
    copyWgetCommand: (record: SentFileRecord) =>
      copy(record, true),
    getQRCodeValue: (record: SentFileRecord) => buildSentRecordQrValue(record)
  }
}
