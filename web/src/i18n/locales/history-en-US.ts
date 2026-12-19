export default {
  search: 'Search filename or pickup code',
  type: 'Record type',
  count: 'Showing {shown} of {total}',
  localOnly: 'Searches local records only; does not claim files or query the server.',
  types: {
    all: 'All',
    file: 'Files',
    text: 'Text',
    collection: 'Collections',
    unknown: 'Legacy (type unknown)'
  },
  links: {
    hint: 'Paste a pickup code or a complete link from this site, then click Retrieve.',
    bound: 'The original publication identity is preserved. Editing the code clears this identity.',
    invalid:
      'Unsupported share link. Use a pickup or waiting link from this site. Raw download URLs, delivery links and duplicate parameters are not supported. Paste again or edit the code before retrieving.',
    foreign:
      'This link belongs to another site or deployment path. No request was sent there. Open the original site or enter a code for this site.'
  },
  backup: {
    title: 'Back up and restore sent records',
    hint: 'Includes published sent records and existing management credentials held by this browser. Excludes file bodies, received content, login details and unfinished uploads. Restore does not renew or revive shares; management still requires server validation.',
    scope:
      'Exports all {count} sent records, including {managed} with management credentials, regardless of the search filter.',
    exportList: 'Review export list',
    encrypt: 'Encrypt backup with a passphrase (recommended)',
    password: 'Passphrase (12–128 characters)',
    confirmation: 'Repeat passphrase',
    plaintext:
      'Management credentials can be read directly from this unencrypted file. Keep it on a trusted device; do not publish it or send it with shared files.',
    acknowledge:
      'I understand this backup contains share management authority and will keep the file and passphrase private. An encrypted backup cannot be recovered if I lose its passphrase.',
    export: 'Export backup',
    exported: 'The browser was asked to save the backup. Please verify the file was saved.',
    file: 'Choose a local backup (up to 2 MiB and 200 records)',
    importPassword: 'Decryption passphrase (blank for an unencrypted backup)',
    preview: 'Read and preview',
    previewCount:
      '{total} records in the file; {added} can be added. Only records belonging to this site are restored. Existing records and credentials are preserved.',
    restore: 'Confirm merge into local records',
    imported: 'Records merged and saved locally.',
    outcomes: {
      importable: 'Can import',
      duplicate: 'Duplicate; keeping existing record',
      conflict: 'Identity or credential conflict; skipped',
      foreign: 'Different site; skipped',
      unknownSite: 'Unknown site; skipped',
      invalid: 'Invalid fields; skipped'
    },
    errors: {
      format: 'Invalid backup format, version or fields.',
      size: 'Backup exceeds 2 MiB or 200 records.',
      password: 'Enter a valid passphrase. Export requires 12–128 characters.',
      confirmation: 'Passphrases do not match.',
      crypto:
        'Backup encryption is unavailable in this browser context. Use HTTPS, or explicitly choose an unencrypted export.',
      decrypt: 'Could not decrypt: incorrect passphrase, damaged file or modified data.',
      operation: 'Backup operation failed. Original records are unchanged.',
      storage:
        'Browser storage failed. Original records are unchanged. Check space and permissions, then retry.',
      changed:
        'Local storage changed or contains records that could not be loaded. Nothing was overwritten. Reload and preview again.',
      full: 'The merged result exceeds 200 records. Nothing was imported or evicted. Organize local records before previewing again.',
      empty: 'No new records to add.',
      authority: 'Could not verify the original share authority or state. Please retry.'
    },
    verified: 'Current server share: {code} · {name}',
    refreshFirst: 'Refresh management status and verify the server share before making changes.'
  }
}
