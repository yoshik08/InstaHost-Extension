/**
 * Dashboard: "Backup and restore". Saves settings profiles and account links
 * to a file, optionally protected by a password, and merges a backup file
 * back in. Files are created and read in this page; nothing is uploaded.
 */
import { BackupError, createBackupFile, describeBackup, isEncryptedBackup, readBackupFile, type BackupData, type BackupErrorCode } from '../../core/settings/backup';
import { exportSettings, importSettings } from '../../core/settings/store';
import { ALL_SETTINGS } from '../../features/catalog';
import { h, uniqueId } from '../../ui/dom';

const ERRORS: Record<BackupErrorCode, string> = {
  'not-a-backup': 'That file is not an InstaHost settings backup.',
  'newer-version': 'That backup comes from a newer InstaHost. Update InstaHost first.',
  'password-needed': 'This backup is protected. Enter its password.',
  'wrong-password': 'Wrong password, or the file was changed after it was saved.',
  damaged: 'That backup file is damaged.',
};

export const MIN_PASSWORD = 8;

export function backupFilename(now = new Date()): string {
  return `instahost-settings-${now.toISOString().slice(0, 10)}.json`;
}

function field(label: string, input: HTMLInputElement, hint?: string): HTMLElement {
  const id = uniqueId('backup-field');
  input.id = id;
  const hintEl = hint ? h('p', { class: 'ih-muted ih-backup-hint', text: hint, attrs: { id: `${id}-hint` } }) : null;
  if (hintEl) input.setAttribute('aria-describedby', `${id}-hint`);
  return h('div', { class: 'ih-backup-field' }, h('label', { text: label, attrs: { for: id } }), input, hintEl);
}

export function createBackupSection(): HTMLElement {
  const status = h('p', { class: 'ih-backup-status', attrs: { role: 'status' } });
  const say = (text: string) => {
    status.textContent = text;
  };

  // --- Export ---
  const password = h('input', { class: 'ih-input', attrs: { type: 'password', autocomplete: 'new-password' } });
  const repeat = h('input', { class: 'ih-input', attrs: { type: 'password', autocomplete: 'new-password' } });
  const save = h('button', { class: 'ih-btn ih-btn-primary', text: 'Download backup', attrs: { type: 'button' } });
  save.addEventListener('click', async () => {
    const secret = password.value;
    if (secret && secret.length < MIN_PASSWORD) return say(`Use a password of at least ${MIN_PASSWORD} characters, or none.`);
    if (secret !== repeat.value) return say('The two passwords are different.');
    save.disabled = true;
    say(secret ? 'Encrypting…' : 'Preparing…');
    try {
      const text = await createBackupFile(await exportSettings(), secret);
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const link = h('a', { attrs: { href: url, download: backupFilename() } });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      password.value = '';
      repeat.value = '';
      say(secret ? 'Protected backup saved. Keep the password safe: it cannot be recovered.' : 'Backup saved.');
    } catch {
      say("Couldn't create the backup.");
    } finally {
      save.disabled = false;
    }
  });

  // --- Import ---
  const file = h('input', { class: 'ih-input', attrs: { type: 'file', accept: '.json,application/json' } });
  const importPassword = h('input', { class: 'ih-input', attrs: { type: 'password', autocomplete: 'current-password' } });
  const passwordField = field('Backup password', importPassword);
  passwordField.hidden = true;
  const load = h('button', { class: 'ih-btn', text: 'Import backup', attrs: { type: 'button' } });
  const confirmRow = h('div', { class: 'ih-actions', attrs: { hidden: '', role: 'group', 'aria-label': 'Confirm import' } });
  let text = '';

  file.addEventListener('change', async () => {
    confirmRow.hidden = true;
    const chosen = file.files?.[0];
    text = chosen ? await chosen.text() : '';
    passwordField.hidden = !isEncryptedBackup(text);
    say(chosen ? '' : 'No file chosen.');
  });

  load.addEventListener('click', async () => {
    if (!text) return say('Choose a backup file first.');
    load.disabled = true;
    say('Reading…');
    let data: BackupData;
    try {
      data = await readBackupFile(text, importPassword.value, ALL_SETTINGS);
    } catch (error) {
      load.disabled = false;
      return say(error instanceof BackupError ? ERRORS[error.code] : ERRORS.damaged);
    }
    load.disabled = false;
    const question = h('p', { text: `Merge ${describeBackup(data)} into this browser? Profiles with the same name in the backup replace yours; everything else is kept.` });
    const yes = h('button', { class: 'ih-btn ih-btn-primary', text: 'Merge settings', attrs: { type: 'button' } });
    const no = h('button', { class: 'ih-btn', text: 'Cancel', attrs: { type: 'button' } });
    confirmRow.replaceChildren(question, yes, no);
    confirmRow.hidden = false;
    yes.focus();
    no.addEventListener('click', () => {
      confirmRow.hidden = true;
      load.focus();
      say('Import cancelled.');
    });
    yes.addEventListener('click', () => {
      importSettings(data)
        .then(() => say('Settings imported.'))
        .catch(() => say("Couldn't import the settings."))
        .finally(() => {
          confirmRow.hidden = true;
          importPassword.value = '';
          load.focus();
        });
    });
  });

  return h(
    'section',
    { class: 'ih-category', attrs: { id: 'backup', 'aria-labelledby': 'backup-title' } },
    h('h2', { text: 'Backup and restore', attrs: { id: 'backup-title', tabindex: '-1' } }),
    h(
      'div',
      { class: 'ih-card' },
      h('h3', { text: 'Save a backup' }),
      h('p', {
        class: 'ih-muted',
        text: 'A file with your settings profiles and which Instagram account uses which. It holds no history, usage or Instagram data. With a password it is encrypted (AES-256); without one anyone with the file can read your settings.',
      }),
      field('Password (optional)', password, `At least ${MIN_PASSWORD} characters. It cannot be recovered if lost.`),
      field('Repeat password', repeat),
      h('div', { class: 'ih-actions' }, save),
    ),
    h(
      'div',
      { class: 'ih-card' },
      h('h3', { text: 'Restore from a backup' }),
      h('p', { class: 'ih-muted', text: 'Merges the backup into the settings here. Nothing is deleted.' }),
      field('Backup file', file),
      passwordField,
      h('div', { class: 'ih-actions' }, load),
      confirmRow,
    ),
    status,
  );
}
