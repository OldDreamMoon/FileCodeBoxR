export default {
  maxFileSize: "Maximum file size (MiB; 0 inherits site limit)",
  fileTypes: "File type whitelist (empty inherits)",
  fileTypesExample: ".pdf, .png, image/*",
  fileRulesHint: "The file limit must not exceed the current site limit of {size}. Separate up to 64 rules with commas or spaces. Files must also pass the site whitelist. Tightening affects uploads in progress; relaxing does not widen an existing session. Plain text keeps its existing rules.",
  effectiveFileRules: "Maximum per file: {size}. Site types: {site}. Code types: {code}. Both must allow the file. Tighter rules may block further upload or publication.",
  inheritTypes: "Inherit site rules",

  searchRemark: 'Search private notes', search: 'Search', currentStates: 'All current codes', select: 'Select', selectId: 'Select code #{id}', selected: '{count} explicitly selected (up to 100)', clearSelection: 'Clear selection',
  batchCreate: 'Create a batch', retryBatch: 'Recover pending batch', batchDisable: 'Disable selected', batchArchive: 'Archive selected', batchCount: 'Number of codes (1–100)',
  batchHint: 'Create independent codes with shared rules. Notes use your prefix plus a sequence number. The whole batch succeeds or none is created. A lost response can be recovered for 7 days.',
  pendingBatchHint: 'An unconfirmed batch is saved in this browser for this site. Retry its original parameters to recover the same codes. Fields are locked until the result is confirmed.',
  batchStorageFailed: 'The batch retry record could not be saved. No new request was sent. Enable browser storage and retry.',
  forgetBatch: 'Discard retry record', forgetBatchConfirm: 'The original batch may already exist. Check the list before creating another. Discard this local retry record?',
  batchConfirm: '{action} these {count} codes: {ids}? Uploads in progress will stop; published files remain. Archiving cannot be undone.',
  batchSucceeded: 'Succeeded', batchCreated: 'Created {count} independent codes. Reveal each code or link only when needed.', hideBatch: 'Hide batch results',
  exhaustion: { consumed: 'All uses consumed', reserved: 'Temporarily full with active uploads' },
  entryTitle: 'Send with a delivery code',
  entryDescription:
    'Enter a delivery code from the administrator to send a file or text. You will receive a regular pickup code after sending.',
  code: 'Delivery code',
  checking: 'Checking…',
  continue: 'Continue to send',
  regularSend: 'Back to regular sending',
  manageTitle: 'Delivery codes',
  manageDescription:
    'Give visitors permission to upload within a time and usage limit. Manage completed deliveries in Files.',
  create: 'Create delivery code',
  edit: 'Edit delivery code',
  showCurrent: 'View current codes',
  showArchived: 'View archived codes',
  remark: 'Note',
  status: 'Status',
  usage: 'Used / Limit',
  inProgress: 'Uploading',
  expiresAt: 'Delivery deadline',
  actions: 'Actions',
  unnamed: 'No note',
  share: 'Share code',
  viewFiles: 'View files',
  enable: 'Enable',
  disable: 'Disable',
  more: 'More',
  reset: 'Reset code',
  archive: 'Archive',
  loading: 'Loading…',
  empty: 'No delivery codes',
  total: '{count} delivery codes',
  previous: 'Previous',
  next: 'Next',
  maxCount: 'Delivery limit',
  save: 'Save',
  formHint:
    'Each completed file or text uses one delivery; a ZIP counts as one file. Notes are private to the administrator. File retention is selected on the send page.',
  shareHint:
    'Anyone with this code may upload within its deadline and usage limit. Share it only with intended senders.',
  link: 'Delivery link',
  copyLink: 'Copy link',
  copyCode: 'Copy code',
  qrCode: 'Show QR code',
  copied: 'Copied',
  copyFailed: 'Could not copy. Please copy manually.',
  loadFailed: 'Could not load delivery codes',
  saveFailed: 'Could not save delivery code',
  shareFailed: 'Could not read the code. You can reopen sharing from the list.',
  saved: 'Saved',
  invalid: 'This delivery code is invalid or expired',
  grantMissing:
    'This delivery authorization has expired or is not saved in this browser. Please enter the delivery code again.',
  storageUnavailable:
    'This browser cannot save the authorization. You can continue on this page; after a refresh, enter the code again.',
  using: 'Using delivery code #{id}',
  remaining: '{count} new deliveries available',
  deadline: 'Delivery deadline: {time}',
  changeCode: 'Use another code',
  enterCode: 'Enter a delivery code',
  resumeHint:
    'Uploads already started can continue before their deadline. Sending a different file uses another delivery.',
  filteredFiles: 'Showing files from delivery code #{id}',
  allFiles: 'View all files',
  errors: {
    DELIVERY_FILE_POLICY_INVALID: "Use a whole-byte file limit within the site limit and up to 64 valid extension or MIME rules.",
    DELIVERY_FILE_POLICY_DENIED: "The file fails the original or current site/code rules, or this older session has no policy record. Cancel the upload and start again.",

    DELIVERY_BATCH_CONFLICT: 'This batch identifier is already bound to different parameters. Recover the original batch.',
    DELIVERY_BATCH_EXPIRED: 'The creation or recovery window has ended. Check the original batch before starting a new one.',
    DELIVERY_NOT_FOUND: 'This code no longer exists.', DELIVERY_OPERATION_FAILED: 'Failed or unconfirmed; refresh before retrying.',
    DELIVERY_ACCESS_EXPIRED: 'The access token expired. Please retry to renew it.',
    DELIVERY_INVALID:
      'This delivery code is invalid, expired, disabled or archived. Existing uploads can still be checked or cancelled.',
    DELIVERY_SESSION_MISMATCH:
      'This upload belongs to a different delivery authorization. Use its original code and saved upload record.',
    DELIVERY_BACKEND_UNAVAILABLE:
      'Delivery codes currently require Local storage. Please contact the administrator.',
    DELIVERY_QUOTA_EXHAUSTED:
      'All deliveries have been used or reserved by uploads in progress. You can continue an existing upload before its deadline.',
    DELIVERY_INPUT_INVALID:
      'Choose a future deadline, a positive whole-number limit, and a note of at most 240 characters.',
    DELIVERY_EDIT_CONFLICT:
      'Archived codes are read-only. The limit must cover deliveries already used and reserved by active uploads.',
    DELIVERY_RESPONSE_INVALID:
      'The delivery authorization response was incomplete or did not match. Please retry.'
  },
  states: {
    active: 'Available',
    disabled: 'Disabled',
    expired: 'Expired',
    exhausted: 'Used or reserved',
    archived: 'Archived'
  },
  confirm: {
    disable:
      'Disabling this code stops uploads in progress. Published files are unaffected. Disable this code?',
    reset:
      'Resetting invalidates the old code, links and uploads in progress. Used deliveries are retained. Reset this code?',
    archive:
      'Archived codes cannot be enabled again, and uploads in progress will stop. Published files remain in Files. Archive this code?'
  }
}
