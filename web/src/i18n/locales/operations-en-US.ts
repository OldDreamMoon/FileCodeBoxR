export default {
  refresh: 'Refresh',
  previous: 'Previous',
  next: 'Next',
  loading: 'Loading…',
  states: {
    uploading: 'Uploading',
    verifying: 'Verifying',
    ready: 'Published',
    expired: 'Expired',
    cancelled: 'Cancelled',
    revoked: 'Revoked',
    failed: 'Failed',
    staged: 'Awaiting collection publication',
    missing: 'Upload record unavailable',
    removed: 'Cleaned up',
    cleanup_pending: 'Cleanup pending'
  },
  collections: {
    title: 'Collections',
    toggle: 'Show / hide collections',
    unit: 'Counted by collection, 20 per page. File lists and file totals include members; do not add collection counts to them. Terminal records remain available only during retention.',
    fileUnit:
      'File counts include collection members. Collection totals appear separately in collection management.',
    search: 'Pickup code or member filename',
    state: 'State',
    all: 'All',
    empty: 'No matching collections.',
    members: '{count} members',
    page: 'Page {page}, {count} collections',
    details: 'Collection details',
    member: 'Parent collection',
    created: 'Created',
    deadline: 'Share deadline',
    uploadDeadline: 'Upload deadline',
    stored: 'Stored / original members and original size',
    claims:
      '{count} member claim authorizations, not collection recipients or completed downloads.',
    pending:
      'Some objects await cleanup. Invalidated shares stay inaccessible; accounted space is released as cleanup succeeds.',
    memberHint:
      'Collection members are fixed. Download members or edit private admin notes from the file list. Renaming, changing codes or deadlines, and deleting individual members are unavailable.',
    memberBlocked:
      'Open the parent collection to inspect or revoke the whole share. Members cannot be modified or deleted individually.',
    note: 'Note visible to recipients',
    copyLink: 'Copy collection pickup link',
    copied: 'Collection link copied.',
    copyFailed: 'Copy failed. Please copy the link manually.',
    revoke: 'Revoke entire collection',
    confirm:
      'Revoke collection {code} and all {count} members? This invalidates the whole share and interrupts active transfers before cleaning stored objects.',
    revoked: 'Collection revoked.',
    revokedPending: 'Collection invalidated; some objects still await cleanup.',
    loadFailed: 'Could not load the collection. Refresh to retry.',
    revokeFailed: 'Revocation outcome is unconfirmed. Refresh to verify the collection state.'
  },
  capacity: {
    title: 'Capacity and pending cleanup',
    hint: 'Each refresh reads one capacity snapshot. Business usage, temporary budgets and pending subsets overlap and cannot be added as physical disk usage. The summary above may have a different refresh time.',
    observed: 'Snapshot: {time}',
    failed: 'Refresh failed. Any displayed snapshot is the previous result.',
    business: 'Business capacity',
    temporary: 'Chunk temporary storage',
    pending: 'Pending cleanup subsets',
    limit: 'Limit',
    used: 'Files used',
    reserved: 'Reserved',
    available: 'Available',
    unlimited: 'Unlimited',
    confirmed_bytes: 'Confirmed chunk bytes',
    physical: 'Physical temporary usage',
    unknown: 'Unknown (not scanned)',
    businessHint:
      'Used bytes include files awaiting cleanup and accounted cloud objects. {count} NAS references do not consume business bytes. Unlimited business capacity does not remove temporary limits.',
    temporaryHint:
      'Reservations budget chunks and merge output. Confirmed chunk bytes are part of that budget; unconfirmed writes and merge copies cannot be inferred from them.',
    files: '{count} file records, {size} accounted used bytes',
    uploads: '{count} upload / reservation records',
    uploadBytes: 'Including {size} business reservations',
    tempBytes: 'Including {size} temporary reservations',
    collections: '{count} collections awaiting cleanup',
    pendingHint:
      'These bytes are already included in the corresponding ledgers. Collections and uploads can reference the same members; do not add their counts. Physical residual size is unknown. Accounted space stays charged until cleanup succeeds.'
  }
}
