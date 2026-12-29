import { readStored, writeStored } from '../game/storage';
import { MAX_NAME_LENGTH, parseTableCode } from '../online/protocol';
import { getElement } from './dom';

const NAME_KEY = 'roulette-board:online-name';

export interface OnlineDialog {
  /** Opens the dialog, with a code from an invite link if there is one. */
  open: (code?: string) => void;
  /** Shows that the browser is connecting, also when the dialog was closed before. */
  showConnecting: () => void;
  /** We have a seat. Only a new table still needs the code on the screen, to invite others. */
  showJoined: () => void;
  /** Why there is no table, e.g. a wrong code. */
  showProblem: (text: string) => void;
  destroy: () => void;
}

/** Opens or joins an online table. At a table, it shows the code to invite others. */
export function createOnlineDialog(
  getCode: () => string,
  events: {
    opened: () => void;
    closed: () => void;
    create: (name: string) => void;
    join: (name: string, code: string) => void;
    /** Closed before the table answered. */
    cancelled: () => void;
    leave: () => void;
  }
): OnlineDialog {
  const dialog = getElement('online-dialog', HTMLDialogElement);
  const btnOpen = getElement('btn-online-table', HTMLButtonElement);
  const btnClose = getElement('btn-close-online', HTMLButtonElement);
  const form = getElement('online-form', HTMLFormElement);
  const nameInput = getElement('online-name', HTMLInputElement);
  const codeInput = getElement('online-code', HTMLInputElement);
  const btnCreate = getElement('btn-create-table', HTMLButtonElement);
  const btnJoin = getElement('btn-join-table', HTMLButtonElement);
  const status = getElement('online-status', HTMLElement);
  const tableView = getElement('online-table', HTMLElement);
  const tableCode = getElement('online-table-code', HTMLElement);
  const btnCopy = getElement('btn-copy-invite', HTMLButtonElement);
  const inviteLink = getElement('online-invite', HTMLInputElement);
  const btnLeave = getElement('btn-leave-table', HTMLButtonElement);
  const copyLabel = btnCopy.textContent;
  let isConnecting = false;
  let isNewTable = false;

  nameInput.maxLength = MAX_NAME_LENGTH;
  const storedName = readStored(NAME_KEY);
  nameInput.value = typeof storedName === 'string' ? storedName : '';

  function sync(): void {
    const code = getCode();
    form.hidden = code !== '';
    tableView.hidden = code === '';
    tableCode.textContent = code;
    btnCopy.textContent = copyLabel;
    for (const field of [nameInput, codeInput, btnCreate, btnJoin]) field.disabled = isConnecting;
    if (code === '') return;
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('table', code);
    inviteLink.value = url.href;
  }

  function setStatus(text: string, isError = false): void {
    status.textContent = text;
    status.classList.toggle('is-error', isError);
  }

  function open(code = ''): void {
    if (!isConnecting) setStatus('');
    sync();
    if (code) codeInput.value = code;
    if (dialog.open) return;
    dialog.showModal();
    events.opened();
  }

  function showConnecting(): void {
    isConnecting = true;
    setStatus('Connecting to the table');
    open();
  }

  function showProblem(text: string): void {
    isConnecting = false;
    open(codeInput.value);
    setStatus(text, true);
  }

  function readName(): string {
    const name = nameInput.value.trim();
    writeStored(NAME_KEY, name);
    return name;
  }

  function join(e: Event): void {
    e.preventDefault();
    const code = parseTableCode(codeInput.value);
    if (!code) {
      setStatus('A code has five letters and numbers.', true);
      return;
    }
    isNewTable = false;
    showConnecting();
    events.join(readName(), code);
  }

  async function copyInvite(): Promise<void> {
    try {
      await navigator.clipboard.writeText(inviteLink.value);
      btnCopy.textContent = 'Copied';
    } catch {
      // Not allowed, or not a secure page: select the link to copy it by hand
      inviteLink.select();
    }
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  btnOpen.addEventListener('click', () => open(), { signal });
  btnClose.addEventListener('click', () => dialog.close(), { signal });
  btnCreate.addEventListener(
    'click',
    () => {
      isNewTable = true;
      showConnecting();
      events.create(readName());
    },
    { signal }
  );
  form.addEventListener('submit', join, { signal });
  btnCopy.addEventListener('click', () => void copyInvite(), { signal });
  inviteLink.addEventListener('focus', () => inviteLink.select(), { signal });
  btnLeave.addEventListener(
    'click',
    () => {
      dialog.close();
      events.leave();
    },
    { signal }
  );
  dialog.addEventListener(
    'close',
    () => {
      if (isConnecting) {
        isConnecting = false;
        events.cancelled();
      }
      events.closed();
    },
    { signal }
  );

  return {
    open,
    showConnecting,
    showJoined: () => {
      isConnecting = false;
      setStatus('');
      if (isNewTable) open();
      else dialog.close();
    },
    showProblem,
    destroy: () => listeners.abort(),
  };
}
