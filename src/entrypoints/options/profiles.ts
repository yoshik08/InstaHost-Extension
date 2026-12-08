/**
 * Dashboard: the "Editing settings for" bar and the "Profiles and accounts"
 * section. Lists are updated in place by key, so a storage change never
 * moves focus away from the control being used.
 */
import {
  DEFAULT_PROFILE_ID,
  PROFILE_NAME_MAX,
  type AccountRecord,
  type Directory,
  type ProfileRecord,
} from '../../core/accounts/directory';
import { Gallery, IndexedDbBackend } from '../../core/gallery/store';
import { handle, usedByText } from '../../core/accounts/view';
import {
  createProfile,
  deleteProfile,
  forgetAccount,
  linkAccount,
  renameProfile,
} from '../../core/settings/store';
import { h, uniqueId } from '../../ui/dom';

export interface DirectoryView {
  directory: Directory;
  /** Profile the dashboard is editing. */
  editingProfileId: string;
}

interface Keyed<T> {
  element: HTMLElement;
  update(item: T, view: DirectoryView): void;
}

/** Update `container` to show `items` in order, reusing elements by key. */
function reconcile<T>(
  container: HTMLElement,
  handles: Map<string, Keyed<T>>,
  items: readonly T[],
  keyOf: (item: T) => string,
  create: (item: T) => Keyed<T>,
  view: DirectoryView,
): void {
  const wanted = new Set(items.map(keyOf));
  for (const [key, keyed] of handles) {
    if (!wanted.has(key)) {
      keyed.element.remove();
      handles.delete(key);
    }
  }
  items.forEach((item, index) => {
    const key = keyOf(item);
    let keyed = handles.get(key);
    if (!keyed) {
      keyed = create(item);
      handles.set(key, keyed);
    }
    keyed.update(item, view);
    const at = container.children[index];
    if (at !== keyed.element) container.insertBefore(keyed.element, at ?? null);
  });
}

function setOptions(select: HTMLSelectElement, profiles: readonly ProfileRecord[], value: string): void {
  const same =
    select.options.length === profiles.length &&
    profiles.every((p, i) => select.options[i]?.value === p.id && select.options[i]?.text === p.name);
  if (!same) {
    select.replaceChildren(...profiles.map((p) => h('option', { text: p.name, attrs: { value: p.id } })));
  }
  select.value = value;
}

/**
 * An inline confirmation that replaces a destructive button until answered.
 * `onDone(true)` means the change was saved and the row is about to be
 * removed by the next storage update; focus must move elsewhere then.
 */
function confirmStrip(options: {
  question: string;
  confirmLabel: string;
  onConfirm(): Promise<unknown>;
  onDone(saved: boolean): void;
  onError(message: string): void;
}): HTMLElement {
  const cancel = h('button', { class: 'ih-btn', text: 'Cancel', attrs: { type: 'button' } });
  const confirm = h('button', { class: 'ih-btn ih-btn-danger', text: options.confirmLabel, attrs: { type: 'button' } });
  const strip = h(
    'div',
    { class: 'ih-confirm', attrs: { role: 'group', 'aria-label': options.question } },
    h('p', { text: options.question }),
    h('div', { class: 'ih-actions' }, confirm, cancel),
  );
  cancel.addEventListener('click', () => options.onDone(false));
  confirm.addEventListener('click', () => {
    confirm.disabled = true;
    options.onConfirm().then(
      () => options.onDone(true),
      () => {
        options.onError("Couldn't save that change.");
        options.onDone(false);
      },
    );
  });
  strip.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      options.onDone(false);
    }
  });
  queueMicrotask(() => cancel.focus());
  return strip;
}

function profileRow(
  profile: ProfileRecord,
  callbacks: {
    onError(message: string): void;
    onEdit(profileId: string): void;
    announce(text: string): void;
    /** Focus somewhere sensible after this row is removed. */
    onRemoved(): void;
  },
): Keyed<ProfileRecord> {
  let current = profile;
  const nameId = uniqueId('profile-name');
  const name = h('span', { class: 'ih-list-title', attrs: { id: nameId } });
  const badge = h('span', { class: 'ih-badge ih-badge-accent', text: 'Editing', attrs: { hidden: '' } });
  const usedBy = h('span', { class: 'ih-list-detail' });
  const edit = h('button', { class: 'ih-btn', text: 'Edit settings', attrs: { type: 'button' } });
  const rename = h('button', { class: 'ih-btn', text: 'Rename', attrs: { type: 'button' } });
  const remove = h('button', { class: 'ih-btn ih-btn-quiet-danger', text: 'Delete', attrs: { type: 'button' } });
  const actions = h('div', { class: 'ih-actions' }, edit, rename, remove);
  const slot = h('div', { class: 'ih-list-slot' });
  const element = h(
    'li',
    { class: 'ih-list-item', attrs: { 'data-profile': profile.id } },
    h('div', { class: 'ih-list-text' }, h('span', { class: 'ih-list-heading' }, name, badge), usedBy),
    actions,
    slot,
  );
  for (const button of [edit, rename, remove]) button.setAttribute('aria-describedby', nameId);

  const closeSlot = (focus: HTMLElement) => {
    slot.replaceChildren();
    actions.hidden = false;
    focus.focus();
  };

  edit.addEventListener('click', () => callbacks.onEdit(current.id));

  rename.addEventListener('click', () => {
    const inputId = uniqueId('rename');
    const input = h('input', {
      class: 'ih-input',
      attrs: { id: inputId, type: 'text', maxlength: String(PROFILE_NAME_MAX), autocomplete: 'off' },
    });
    input.value = current.name;
    const save = h('button', { class: 'ih-btn ih-btn-primary', text: 'Save', attrs: { type: 'submit' } });
    const cancel = h('button', { class: 'ih-btn', text: 'Cancel', attrs: { type: 'button' } });
    const form = h(
      'form',
      { class: 'ih-inline-form' },
      h('label', { text: `New name for “${current.name}”`, attrs: { for: inputId } }),
      h('div', { class: 'ih-actions' }, input, save, cancel),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const next = input.value.trim();
      if (!next) {
        input.focus();
        return;
      }
      renameProfile(current.id, next)
        .then(() => callbacks.announce(`Renamed to “${next.slice(0, PROFILE_NAME_MAX)}”.`))
        .catch(() => callbacks.onError("Couldn't rename the profile."))
        .finally(() => closeSlot(rename));
    });
    cancel.addEventListener('click', () => closeSlot(rename));
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSlot(rename);
      }
    });
    actions.hidden = true;
    slot.replaceChildren(form);
    input.focus();
    input.select();
  });

  remove.addEventListener('click', () => {
    actions.hidden = true;
    const deletedName = current.name;
    slot.replaceChildren(
      confirmStrip({
        question: `Delete “${deletedName}”? Its settings are removed and accounts that use it switch to the default profile.`,
        confirmLabel: 'Delete profile',
        onConfirm: () => deleteProfile(current.id).then(() => callbacks.announce(`Deleted “${deletedName}”.`)),
        onDone: (saved) => {
          if (saved || !element.isConnected) callbacks.onRemoved();
          else closeSlot(remove);
        },
        onError: callbacks.onError,
      }),
    );
  });

  return {
    element,
    update(next, view) {
      current = next;
      name.textContent = next.name;
      usedBy.textContent = `${next.id === DEFAULT_PROFILE_ID ? 'Default profile. ' : ''}${usedByText(view.directory, next.id)}`;
      const editing = view.editingProfileId === next.id;
      badge.hidden = !editing;
      edit.hidden = editing;
      remove.hidden = next.id === DEFAULT_PROFILE_ID;
    },
  };
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function accountRow(
  account: AccountRecord,
  callbacks: { onError(message: string): void; announce(text: string): void; onRemoved(): void },
): Keyed<AccountRecord> {
  let current = account;
  const nameId = uniqueId('account-name');
  const selectId = uniqueId('account-profile');
  const name = h('span', { class: 'ih-list-title', attrs: { id: nameId } });
  const seen = h('span', { class: 'ih-list-detail' });
  const select = h('select', { class: 'ih-select', attrs: { id: selectId } });
  const selectLabel = h('label', { class: 'ih-sr-only', attrs: { for: selectId } });
  const forget = h('button', {
    class: 'ih-btn ih-btn-quiet-danger',
    text: 'Forget',
    attrs: { type: 'button', 'aria-describedby': nameId },
  });
  const actions = h('div', { class: 'ih-actions' }, selectLabel, select, forget);
  const slot = h('div', { class: 'ih-list-slot' });
  const element = h(
    'li',
    { class: 'ih-list-item', attrs: { 'data-account': account.username.toLowerCase() } },
    h('div', { class: 'ih-list-text' }, name, seen),
    actions,
    slot,
  );

  select.addEventListener('change', () => {
    const profileId = select.value;
    const profileName = select.selectedOptions[0]?.text ?? '';
    linkAccount(current.username, profileId)
      .then(() => callbacks.announce(`${handle(current.username)} now uses the “${profileName}” profile.`))
      .catch(() => callbacks.onError("Couldn't change the profile."));
  });

  forget.addEventListener('click', () => {
    actions.hidden = true;
    const username = current.username;
    slot.replaceChildren(
      confirmStrip({
        question: `Forget ${handle(username)}? InstaHost deletes what it kept for this account and unlinks it from its profile. The profile stays. The account comes back the next time Instagram shows it, including in a tab that is open now.`,
        confirmLabel: 'Forget account',
        onConfirm: () =>
          forgetAccount(username.toLowerCase())
            // The gallery lives in IndexedDB, not storage.local: forget it too.
            .then(() => new Gallery(new IndexedDbBackend()).forget(username.toLowerCase()))
            .then(() => callbacks.announce(`Forgot ${handle(username)}.`)),
        onDone: (saved) => {
          if (saved || !element.isConnected) {
            callbacks.onRemoved();
            return;
          }
          slot.replaceChildren();
          actions.hidden = false;
          forget.focus();
        },
        onError: callbacks.onError,
      }),
    );
  });

  return {
    element,
    update(next, view) {
      current = next;
      name.textContent = handle(next.username);
      seen.textContent = next.lastSeen > 0 ? `Last seen ${dateFormat.format(next.lastSeen)}` : 'Linked by you';
      selectLabel.textContent = `Settings profile for ${handle(next.username)}`;
      setOptions(select, view.directory.profiles, next.profileId);
    },
  };
}

export interface ProfilesSection {
  element: HTMLElement;
  update(view: DirectoryView): void;
}

export function createProfilesSection(callbacks: {
  onError(message: string): void;
  onEdit(profileId: string): void;
}): ProfilesSection {
  const status = h('p', { class: 'ih-sr-only', attrs: { role: 'status' } });
  const announce = (text: string) => {
    status.textContent = text;
  };

  const profileList = h('ul', { class: 'ih-list', attrs: { 'aria-label': 'Settings profiles' } });
  const profileHandles = new Map<string, Keyed<ProfileRecord>>();
  const accountList = h('ul', { class: 'ih-list', attrs: { 'aria-label': 'Instagram accounts' } });
  const accountHandles = new Map<string, Keyed<AccountRecord>>();
  const noAccounts = h('p', {
    class: 'ih-muted',
    text: 'No Instagram account seen yet. Open instagram.com while signed in and InstaHost adds the account here.',
  });

  const newId = uniqueId('new-profile');
  const newInput = h('input', {
    class: 'ih-input',
    attrs: {
      id: newId,
      type: 'text',
      maxlength: String(PROFILE_NAME_MAX),
      placeholder: 'For example: Focus',
      autocomplete: 'off',
    },
  });
  const newForm = h(
    'form',
    { class: 'ih-inline-form' },
    h('label', { text: 'New profile', attrs: { for: newId } }),
    h(
      'div',
      { class: 'ih-actions' },
      newInput,
      h('button', { class: 'ih-btn ih-btn-primary', text: 'Create', attrs: { type: 'submit' } }),
    ),
    h('p', { class: 'ih-muted ih-small', text: 'A new profile starts with the default settings.' }),
  );
  newForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = newInput.value.trim();
    if (!name) {
      newInput.focus();
      return;
    }
    createProfile(name)
      .then(() => {
        newInput.value = '';
        announce(`Created “${name.slice(0, PROFILE_NAME_MAX)}”.`);
      })
      .catch(() => callbacks.onError("Couldn't create the profile."));
  });

  const accountsHeading = h('h3', { text: 'Instagram accounts', attrs: { tabindex: '-1' } });
  const profilesHeading = h('h3', { text: 'Settings profiles', attrs: { tabindex: '-1' } });
  const element = h(
    'section',
    { class: 'ih-category', attrs: { id: 'profiles', 'aria-labelledby': 'profiles-title' } },
    h('h2', { text: 'Profiles and accounts', attrs: { id: 'profiles-title', tabindex: '-1' } }),
    h(
      'div',
      { class: 'ih-card' },
      accountsHeading,
      h('p', {
        class: 'ih-muted',
        text: 'Each Instagram account you use in this browser has its own settings profile, so a change made for one account does not affect another. InstaHost reads the signed-in username from Instagram’s navigation bar. It never reads your password or cookies.',
      }),
      noAccounts,
      accountList,
    ),
    h(
      'div',
      { class: 'ih-card' },
      profilesHeading,
      h('p', {
        class: 'ih-muted',
        text: 'A profile is a set of settings. Link several accounts to one profile to share settings between them.',
      }),
      profileList,
      newForm,
    ),
    status,
  );

  return {
    element,
    update(view) {
      reconcile(
        profileList,
        profileHandles,
        view.directory.profiles,
        (p) => p.id,
        (p) => profileRow(p, { ...callbacks, announce, onRemoved: () => profilesHeading.focus() }),
        view,
      );
      const accounts = Object.values(view.directory.accounts).sort((a, b) => a.username.localeCompare(b.username));
      reconcile(
        accountList,
        accountHandles,
        accounts,
        (a) => a.username.toLowerCase(),
        (a) => accountRow(a, { onError: callbacks.onError, announce, onRemoved: () => accountsHeading.focus() }),
        view,
      );
      noAccounts.hidden = accounts.length > 0;
      accountList.hidden = accounts.length === 0;
    },
  };
}

export interface ProfileBar {
  element: HTMLElement;
  select: HTMLSelectElement;
  update(view: DirectoryView): void;
}

/** "Editing settings for [profile]": which profile the feature cards change. */
export function createProfileBar(onSelect: (profileId: string) => void): ProfileBar {
  const selectId = uniqueId('editing-profile');
  const select = h('select', { class: 'ih-select', attrs: { id: selectId, 'aria-describedby': `${selectId}-used` } });
  const usedBy = h('p', { class: 'ih-muted ih-small', attrs: { id: `${selectId}-used` } });
  select.addEventListener('change', () => onSelect(select.value));
  const element = h(
    'div',
    { class: 'ih-profile-bar' },
    h(
      'div',
      { class: 'ih-field ih-field-inline' },
      h('label', { text: 'Editing settings for', attrs: { for: selectId } }),
      select,
    ),
    usedBy,
  );
  return {
    element,
    select,
    update(view) {
      setOptions(select, view.directory.profiles, view.editingProfileId);
      usedBy.textContent = usedByText(view.directory, view.editingProfileId);
    },
  };
}
