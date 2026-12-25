// "Keep on this device" and the snapshot file, on the page.
//
// The page's ledger normally dies with the tab. This module can keep it, opt-in: encrypted
// with a passphrase in IndexedDB (the vault), or as one encrypted file the user downloads
// (the snapshot). Both hold the imported files and the small settings, never a computed
// number: a restore hands the files back to the engine and compares the checksum it arrives
// at with the saved one (src/vault/vault.js). The format and the cryptography are in
// src/vault/container.js, every sentence shown here is in src/vault/words.js, and
// docs/DESIGN.md, section 9, says what this protects against and what it does not.
//
// The module keeps its own list of the session's files (the engine keeps parsed rows, not
// file bytes). app.js tells it what happens through the five functions installVault returns
// (imported, cleared, keeps, takes, mayStartOver), and lends it what it needs through `host`.
//
// Modes:
//   off        nothing is kept. Corrections, currency and the learning switch (while it is
//              off) live in localStorage.
//   locked     a vault exists and this tab has not opened it. The tab works, saves nothing,
//              and writes nothing to localStorage either.
//   unlocked   the vault mirrors this tab: every import, correction, currency change and turn
//              of the learning switch is saved. The data key is a non-extractable CryptoKey in
//              memory.
//   stale      another tab saved after this one read the vault. This tab stops saving.
import { h, button, closeButton, download } from './dom.js';
import { plural, localDay, countText as count } from './helpers.js';
import { VaultError } from '../vault/container.js';
import { idbStore } from '../vault/store.js';
import { createVault, writeSnapshot, openSnapshot, compareLedger, ledgerFacts } from '../vault/vault.js';
import { explain, restoredNotice, passphraseProblem, savedTime, savedWhen, byteSize, MIN_PASSPHRASE } from '../vault/words.js';

/** What the vault takes over from localStorage while it is on. */
export const PLAIN_SETTINGS = ['spendscape.overrides', 'spendscape.currency', 'spendscape.learning', 'spendscape.companies'];
export const SNAPSHOT_SUFFIX = '.spendscape';

const NO_LEDGER = Object.freeze({ rows: 0, checksum: '', totals: { rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0 } });
const NO_RECOVERY = 'There is no recovery. The passphrase is not stored anywhere and nobody can reset it: if it is forgotten, what it protects cannot be opened by you or by anyone.';
/** What a vault and a snapshot hold, in the same words wherever the page says it. */
const SAVED = 'the imported files with their dates, your category and company corrections, the currency and the learning switch';
const isSnapshotName = name => String(name ?? '').toLowerCase().endsWith(SNAPSHOT_SUFFIX);

/** A button of the status line; `title` says more than its one or two words do. */
function small(label, onClick, title = '') {
  const b = button(label, 'btn ghost small', onClick);
  b.title = title;
  return b;
}

/**
 * installVault({ line, landing, links, host }) → { imported, changed, cleared, keeps, takes, mayStartOver }
 *
 *   line      element on the dashboard for the one-line status and its buttons
 *   landing   element on the landing page for the unlock card or the status line
 *   links     element on the landing page for "Open a snapshot"
 *   host      what the page lends:
 *     settings()                 → { currency, overrides, learning, companies, day, demo } as they are now (demo: 'tokyo' while that demo is open)
 *     restore({ files, about, overrides, currency, learning, companies, day, demo }) → Promise<run | null>: replace the
 *                                open ledger
 *     hasLedger()                is a ledger open?
 *     importing()                → Promise that settles when the running import has ended and
 *                                imported() was called, or null when none is running
 *     notify(text, tone)         the dashboard's notice line ('info' or 'error')
 *     scratchEngine()            a second, empty engine client with ingest() and close()
 *   store     where the vault is kept (default: IndexedDB); tests pass their own
 */
export function installVault({ line, landing, links, host, store = idbStore() }) {
  const vault = createVault(store);
  const canEncrypt = Boolean(globalThis.crypto?.subtle);

  let mode = 'off';
  let canStore = true;         // false once the browser has refused to store anything here
  let imports = [];            // the session's files, in import order: [{ name, blob, made, opened }], the last two as fileDays() gives them
  /** @type {import('../vault/types.js').SavedLedger} */
  let facts = NO_LEDGER;       // rows, checksum and receipt totals of the open ledger
  let saving = 0;              // saves under way: one can start in the instant another ends
  let lastSaved = null;        // Date of the last successful save or restore
  let problem = '';            // why the last save failed, while it has not succeeded since
  let verified = null;         // did the last restore give the saved ledger? null: none yet
  let persisted = null;        // has the browser agreed not to evict the storage?
  let restoring = false;       // host.restore is running on our behalf
  let goneElsewhere = false;   // the vault this tab had open is no longer there, and not by its doing
  let locking = false;         // "Lock" was pressed and waits for an import and its save
  let leaving = false;         // "Lock" is loading the page afresh
  let landingNote = null;      // { text, tone } shown on the landing page
  let saveInFlight = Promise.resolve();   // settles when the save in flight, if any, has ended
  let adopting = Promise.resolve();       // settles when the restore in progress, if any, has ended

  // A copy of the list: an import that ends while this state is being written belongs to the next.
  const currentState = () => ({ ledger: facts, settings: host.settings(), imports: [...imports] });
  const keptBytes = () => imports.reduce((sum, i) => sum + i.blob.size, 0);

  // ---------- the dialog: one <dialog>, rebuilt for each question ----------

  const dialog = h('dialog', 'vault-sheet');
  dialog.setAttribute('aria-labelledby', 'vault-title');
  document.body.append(dialog);
  let working = false;         // a submitted form is running: the dialog may not be closed
  let settle = null;           // resolves the promise of the question on screen
  let opener = null;
  dialog.addEventListener('cancel', e => { if (working) e.preventDefault(); });
  dialog.addEventListener('click', e => { if (e.target === dialog && !working) dialog.close(); });
  dialog.addEventListener('close', () => {
    // The event arrives a moment after close() returns. If the next question is already on
    // screen, this event belongs to the one before it: leave the new one alone.
    if (dialog.open) return;
    // Browsers let a second Escape close a dialog whose "cancel" was refused. What the form is
    // doing goes on, and the page has to hear how it ends: the question comes back on screen.
    if (working) { dialog.showModal(); return; }
    const done = settle, back = opener;
    settle = opener = null;
    dialog.replaceChildren();   // typed passphrases do not stay in the document
    done?.(undefined);
    // The button that opened the dialog is often gone by now (the status line was redrawn
    // with other buttons): the focus then goes to the line's first control, not to the top.
    const home = line.offsetParent ? line : landing;
    (back?.isConnected ? back : home.querySelector('button, input'))?.focus();
  });

  /** One labelled passphrase field. */
  function field({ name, label, autocomplete }) {
    const input = h('input');
    input.type = 'password';
    input.name = name;
    input.id = `vault-${name}`;
    input.autocomplete = autocomplete;
    input.required = true;
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    const wrap = h('label', 'vault-field', h('span', '', label), input);
    wrap.htmlFor = input.id;
    // Chrome writes what is in a page's text fields to the profile, readable, so that it can
    // reopen the tab after a crash. Not password fields, and not fields that say autocomplete
    // "off": so a passphrase is never in a text field that does not say so, not for a moment.
    const reveal = on => {
      if (on) { input.autocomplete = 'off'; input.type = 'text'; } else { input.type = 'password'; input.autocomplete = autocomplete; }
    };
    return { wrap, input, reveal };
  }

  /**
   * A form: paragraphs, passphrase fields, an optional "I understand" box, and one action.
   *   run(values, say)   does the work; its value is what ask() resolves with. `say(text)`
   *                      updates the progress line. A throw is explained under the fields
   *                      and the form stays open.
   *   validate(values)   a sentence if the values cannot be used yet, '' otherwise
   * Returns { form, focus }.
   * @template Done
   * @param {{ lead?: (Node | string)[], fields?: { name: string, label: string, autocomplete: string }[],
   *   understand?: string, submit: string, danger?: boolean, validate?: (values: Record<string, string>) => string,
   *   run: (values: Record<string, string>, say: (text: string) => void) => Done | Promise<Done>, what?: string,
   *   onCancel?: () => void, onDone: (value: Done) => void, extra?: (Node | string)[] }} spec
   */
  function formOf({ lead = [], fields = [], understand, submit, danger = false, validate, run, what = 'vault', onCancel, onDone, extra = [] }) {
    const inputs = fields.map(field);
    const message = h('p', 'vault-msg');
    message.setAttribute('role', 'alert');
    message.hidden = true;
    const progress = h('p', 'vault-progress');
    progress.setAttribute('role', 'status');
    const go = h('button', `btn ${danger ? 'danger' : 'primary'}`, submit);
    go.type = 'submit';
    const actions = h('div', 'vault-actions', go);
    const cancel = onCancel && button('Cancel', 'btn ghost', onCancel);
    if (cancel) actions.prepend(cancel);
    let box = null, show = null;
    if (understand) {
      box = h('input');
      box.type = 'checkbox';
      box.required = true;
    }
    if (inputs.length) {
      show = h('input');
      show.type = 'checkbox';
      show.addEventListener('change', () => { for (const i of inputs) i.reveal(show.checked); });
    }
    const form = h('form', 'vault-form',
      ...lead.map(text => (typeof text === 'string' ? h('p', 'vault-lead', text) : text)),
      ...inputs.map(i => i.wrap),
      show && h('label', 'vault-check', show, h('span', '', inputs.length > 1 ? 'Show passphrases' : 'Show passphrase')),
      box && h('label', 'vault-check', box, h('span', '', understand)),
      message, progress, actions, ...extra);
    form.noValidate = true;
    const say = text => { progress.textContent = text; };
    const complain = text => { message.textContent = text; message.hidden = !text; };
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (working) return;
      const values = Object.fromEntries(inputs.map(({ input }) => [input.name, input.value]));
      const missing = inputs.find(({ input }) => !input.value);
      let invalid = '', target = null;
      if (missing) { invalid = 'Enter the passphrase.'; target = missing.input; }
      else if ((invalid = validate?.(values) ?? '')) target = (inputs.find(({ input }) => input.name === 'passphrase') ?? inputs[0]).input;
      else if (box && !box.checked) { invalid = 'Tick the box to confirm that you have read this.'; target = box; }
      if (invalid) { complain(invalid); target.focus(); return; }
      complain('');
      working = true;
      form.classList.add('is-working');
      for (const control of form.querySelectorAll('input, button')) control.disabled = true;
      let result, failed = null;
      try { result = await run(values, say); } catch (error) { failed = error; }
      working = false;
      say('');
      if (failed) {
        form.classList.remove('is-working');
        for (const control of form.querySelectorAll('input, button')) control.disabled = false;
        complain(explain(failed, what));
        if (failed.code === 'wrong-passphrase') { inputs[0]?.input.focus(); inputs[0]?.input.select(); }
        if (['conflict', 'gone', 'exists'].includes(failed.code)) missed = true;   // another tab was here
        lookAgain();
        return;
      }
      for (const { input } of inputs) input.value = '';
      onDone(result ?? true);
      // Not at once: a restore starts with this answer, and looks again itself when it is done.
      setTimeout(lookAgain, 0);
    });
    // A question that deletes something starts on Cancel: Enter pressed twice must not answer it.
    return { form, focus: () => (inputs[0]?.input ?? (danger && cancel ? cancel : go)).focus() };
  }

  /** Ask one question in the dialog. Resolves with run()'s value, or undefined if it was closed. */
  function ask(spec, from) {
    if (dialog.open) dialog.close();
    settle?.(undefined);
    return new Promise(resolve => {
      const finish = value => { settle = null; resolve(value); dialog.close(); };
      const { form, focus } = formOf({ ...spec, onCancel: () => dialog.close(), onDone: finish });
      const title = h('h2', 'vault-title', spec.title);
      title.id = 'vault-title';
      const close = closeButton('Close', () => { if (!working) dialog.close(); });
      dialog.replaceChildren(h('div', 'vault-panel', h('header', 'vault-head', title, close), form));
      settle = resolve;
      opener = from ?? document.activeElement;
      dialog.showModal();
      focus();
    });
  }

  /** A dialog that only offers choices: each is [label, description, action, { disabled, danger }]. */
  function menu(titleText, lead, choices, from) {
    if (dialog.open) dialog.close();
    settle?.(undefined);
    settle = null;
    const title = h('h2', 'vault-title', titleText);
    title.id = 'vault-title';
    const close = closeButton('Close', () => dialog.close());
    const list = h('ul', 'vault-choices', ...choices.filter(Boolean).map(([label, description, action, options]) => {
      const b = button(label, `btn ${options?.danger ? 'danger-ghost' : 'ghost'}`, () => { const back = opener; dialog.close(); action(back); });
      b.disabled = Boolean(options?.disabled);
      return h('li', '', b, h('span', 'vault-choice-note', description));
    }));
    dialog.replaceChildren(h('div', 'vault-panel', h('header', 'vault-head', title, close), ...lead, list));
    opener = from ?? document.activeElement;
    dialog.showModal();
    close.focus();
  }

  // ---------- what is on the page ----------

  function statusLine() {
    let tone = 'off', text, buttons = [];
    const snapshot = canEncrypt && small('Snapshot file', snapshotMenu);
    if (mode === 'unlocked') {
      buttons = [
        small('Lock', lockNow, 'Close the ledger and forget the key in this tab. The passphrase opens it again.'),
        small('Manage', manageMenu, 'Change the passphrase, export a snapshot, or turn this off'),
      ];
      if (locking) {
        tone = 'busy';
        text = 'Locking as soon as the running import is finished and saved…';
        buttons = [];
      } else if (problem) {
        tone = 'bad';
        text = `Not saved. ${problem}`;
        buttons.unshift(small('Try again', () => queueSave()));
      } else if (saving > 0) {
        tone = 'busy';
        text = 'Saving, encrypted, on this device…';
      } else {
        tone = verified === false ? 'warn' : 'good';
        text = ['Kept on this device, encrypted.',
          lastSaved && h('span', 'keep-part', ` Saved ${savedWhen(lastSaved)}.`),
          verified === false && h('span', 'keep-part', ' ⚠ Not identical to what was saved.')];
      }
    } else if (mode === 'locked') {
      tone = 'warn';
      text = 'The ledger kept on this device is locked. This tab is not saved.';
      buttons = [small('Unlock', unlockFlow), snapshot];
    } else if (mode === 'stale') {
      tone = 'bad';
      text = 'Stopped saving: the kept ledger was changed in another tab.';
      buttons = [small('Reload', () => location.reload())];
    } else if (!canEncrypt) {
      text = 'Not kept. This page cannot encrypt here (it needs https or localhost), so nothing can be saved.';
    } else if (!canStore) {
      text = 'Not kept. This browser will not store data for this page here; a snapshot file still works.';
      buttons = [snapshot];
    } else {
      // Said here as well: the notice that says it goes away with the next redraw of the page.
      text = goneElsewhere
        ? 'No longer kept: it was erased in another tab, or the browser cleared it. Closing this tab forgets this ledger.'
        : 'Not kept: closing this tab forgets this ledger.';
      buttons = [small('Keep on this device', turnOn), snapshot];
    }
    const dot = h('span', `keep-dot is-${tone}`);
    dot.setAttribute('aria-hidden', 'true');
    return h('div', `keep is-${tone}`, dot, h('span', 'keep-text', ...[text].flat()), h('span', 'keep-actions', ...buttons.filter(Boolean)));
  }

  /** The landing page's card while a vault is locked: the unlock form, in place. */
  function unlockCard() {
    const forgot = button('Forgotten the passphrase?', 'vault-link', eraseFlow);
    const { form } = formOf({
      fields: [{ name: 'passphrase', label: 'Passphrase', autocomplete: 'current-password' }],
      submit: 'Unlock',
      run: (values, say) => openVault(values.passphrase, say),
      onDone: restored => adopt(restored, 'vault'),
      extra: [h('p', 'vault-aside', 'Or carry on below without it: nothing from this visit is saved then. ', forgot)],
    });
    const title = h('h2', 'vault-card-title', '🔒 A ledger is kept on this device');
    return h('section', 'vault-card', title,
      h('p', 'vault-lead', 'It is encrypted. Its passphrase opens it and rebuilds the dashboard from the saved files.'), form);
  }

  function render() {
    line.replaceChildren(statusLine());
    const note = landingNote && h('p', `message is-${landingNote.tone}`, h('span', 'msg-text', landingNote.text));
    if (note) note.setAttribute('role', landingNote.tone === 'error' ? 'alert' : 'status');
    const top = mode === 'locked' ? unlockCard() : mode === 'off' ? null : statusLine();
    // Rebuilding the card would throw away a passphrase being typed into it.
    const typing = mode === 'locked' && landing.querySelector('.vault-card') && landing.contains(document.activeElement);
    if (!typing) landing.replaceChildren(...[top, note].filter(Boolean));
    else {
      landing.querySelector(':scope > .message')?.remove();
      if (note) landing.append(note);
    }
    landing.hidden = !landing.childElementCount;
    const open = canEncrypt && mode !== 'stale' && button('Open a snapshot file', 'vault-link', chooseSnapshot);
    links.replaceChildren(...(open ? [open] : []));
    links.hidden = !open;
  }

  /** Say something about the vault where the user is looking. */
  function tell(text, tone = 'info') {
    if (host.hasLedger()) { landingNote = null; host.notify(text, tone); } else landingNote = { text, tone };
    render();
  }

  // ---------- saving ----------

  function forgetPlainSettings() {
    try { for (const key of PLAIN_SETTINGS) localStorage.removeItem(key); } catch { /* no storage, nothing to remove */ }
  }

  function readPlainSettings() {
    try { return PLAIN_SETTINGS.map(key => [key, localStorage.getItem(key)]); } catch { return []; }
  }
  function putBackPlainSettings(entries) {
    try { for (const [key, value] of entries) if (value !== null) localStorage.setItem(key, value); } catch { /* no storage */ }
  }

  function queueSave() {
    if (mode !== 'unlocked') return saveInFlight;
    return (saveInFlight = save());
  }

  async function save() {
    saving++;
    render();
    try {
      // Read the state when the save starts, not when it was asked for: the page updates its
      // own settings just before or after telling us, and the latest is what must be saved.
      await Promise.resolve();
      await vault.save(currentState());
      lastSaved = new Date();
      problem = '';
      if (verified === false) verified = null;   // the vault now holds this tab's ledger and its checksum
      announce();
    } catch (error) {
      if (error?.code === 'conflict') mode = 'stale';
      else if (error?.code === 'gone') { mode = 'off'; goneElsewhere = true; }
      else problem = explain(error);
      if (mode !== 'unlocked') problem = '';
      tell(explain(error), 'error');
    } finally {
      saving--;
      render();
      lookAgain();
    }
  }

  /** Replay what a vault or snapshot holds in a second engine: does it give the ledger it was made from? */
  async function prove(saved, ledger, say) {
    if (!saved.imports.length) return;
    say('Checking it by opening it again…');
    const files = [];
    for (const import_ of saved.imports) files.push(await import_.file());
    const scratch = host.scratchEngine();
    try {
      const { run } = await scratch.ingest(files);
      if (!compareLedger(ledger, run).matches) throw new VaultError('unproven', 'The copy does not replay to the open ledger.');
    } finally {
      scratch.close();
    }
  }

  // ---------- flows ----------

  async function turnOn(from) {
    let state = currentState();
    const done = await ask({
      title: 'Keep this ledger on this device',
      lead: [
        `This saves ${SAVED} in this browser, encrypted with a passphrase you choose. Nothing is sent anywhere, and nothing readable is stored.`,
        h('p', 'vault-lead vault-warning', NO_RECOVERY),
      ],
      fields: [
        { name: 'passphrase', label: `Passphrase (${MIN_PASSPHRASE} characters or more)`, autocomplete: 'new-password' },
        { name: 'repeat', label: 'The same passphrase again', autocomplete: 'new-password' },
      ],
      understand: 'I understand that a forgotten passphrase cannot be recovered.',
      submit: 'Keep on this device',
      validate: v => passphraseProblem(v.passphrase, v.repeat),
      async run(values, say) {
        say('Encrypting…');
        state = currentState();
        const plain = readPlainSettings();
        try {
          await vault.create(values.passphrase, state);
          await prove(vault.contents(), state.ledger, say).catch(async error => {
            await vault.erase().catch(() => {});
            throw error;
          });
        } catch (error) {
          if (error?.code === 'unavailable') { canStore = false; render(); }   // refused only now, at the first write
          // Another tab that saw the vault for a moment has deleted the readable settings.
          if (error?.code !== 'exists' && error?.code !== 'conflict') { putBackPlainSettings(plain); announce(); }
          throw error;
        }
      },
    }, from);
    if (!done) return;
    forgetPlainSettings();
    announce();
    mode = 'unlocked';
    goneElsewhere = false;
    lastSaved = new Date();
    problem = '';
    verified = null;
    // Ask the browser not to evict what was just saved. Firefox asks the user, and answers
    // only when they do, so nothing here waits for it.
    try { navigator.storage?.persist?.().then(yes => { persisted = yes; }, () => {}); } catch { /* not offered here */ }
    const checked = state.imports.length ? ` It was opened again as a check: ${count(state.ledger.rows)} ${plural(state.ledger.rows, 'row')}, checksum ${state.ledger.checksum}, as on this page.` : '';
    tell(`Kept on this device, encrypted.${checked} From now on this page asks for the passphrase when it opens.`);
    // An import that was running when the question was answered can have ended since.
    if (facts !== state.ledger || JSON.stringify(host.settings()) !== JSON.stringify(state.settings)) queueSave();
  }

  /** Unlock the vault and decrypt its files. Resolves with { saved, files }. */
  async function openVault(passphrase, say) {
    for (let attempt = 1; ; attempt++) {
      say('Unlocking…');
      const saved = await vault.unlock(passphrase);
      try {
        say('Decrypting…');
        const files = [];
        for (const import_ of saved.imports) files.push(await import_.file());
        return { saved, files };
      } catch (error) {
        vault.lock();
        // Another tab saved while the files were being read: read what it saved.
        if (error?.code !== 'conflict' || attempt === 3) throw error;
      }
    }
  }

  async function unlockFlow(from) {
    const restored = await ask({
      title: 'Unlock the kept ledger',
      lead: host.hasLedger() ? ['This replaces the ledger open in this tab with the one kept on this device.'] : [],
      fields: [{ name: 'passphrase', label: 'Passphrase', autocomplete: 'current-password' }],
      submit: 'Unlock',
      run: (values, say) => openVault(values.passphrase, say),
    }, from);
    if (restored) await adopt(restored, 'vault');
  }

  /**
   * Hand restored files and settings to the page, then compare the ledger the engine built
   * with the saved one, and say which it is. `source` is 'vault' or 'snapshot'.
   */
  function adopt(restored, source) {
    const done = adoptNow(restored, source);
    adopting = done.catch(() => {});
    return done;
  }

  async function adoptNow({ saved, files }, source) {
    const wasUnlocked = mode === 'unlocked';
    if (source === 'snapshot') await saveInFlight;   // the ledger being replaced is still being saved
    restoring = true;
    // The files are new objects, dated now: their own dates are the ones they were saved with. A ledger
    // saved before those were kept says only that its files were no younger than the save.
    const savedOn = new Date(saved.savedAt);
    const about = saved.imports.map(({ made, opened }) => ({ made: made ?? null, opened: opened ?? (Number.isNaN(savedOn.getTime()) ? null : localDay(savedOn)) }));
    let run = null;
    try {
      const { overrides, currency, learning, companies, day, demo } = saved.settings ?? {};
      run = await host.restore({ files, about, overrides, currency, learning, companies, day, demo });
    } finally {
      restoring = false;
    }
    // Every restored file stays in the session, also one the engine no longer reads: a later
    // save must never drop a source because of how this version read it.
    imports = files.map((file, k) => ({ name: file.name, blob: file, ...about[k] }));
    facts = run ? ledgerFacts(run) : NO_LEDGER;
    if (source === 'vault') { mode = 'unlocked'; goneElsewhere = false; }
    if (mode === 'unlocked') navigator.storage?.persisted?.().then(yes => { persisted = yes; }, () => {});
    lastSaved = new Date(saved.savedAt);
    if (Number.isNaN(lastSaved.getTime())) lastSaved = null;
    problem = '';
    const verdict = run ? compareLedger(saved.ledger, run) : { matches: false, saved: saved.ledger, now: NO_LEDGER };
    let untouched = '';
    if (source === 'snapshot' && mode === 'unlocked' && !verdict.matches) {
      // Replacing a good vault with a snapshot that does not check out would lose the good one.
      // This tab goes on as one that has not opened the vault: it saves nothing.
      vault.lock();
      mode = 'locked';
      untouched = ' What was kept on this device was not replaced. It is locked again, and this tab is not saved.';
    }
    if (!files.length) {
      verified = null;
      tell(source === 'vault' ? 'Unlocked. Nothing is kept yet: files you import now are saved here.' : `That snapshot holds no files.${untouched}`);
    } else {
      verified = verdict.matches;
      const notice = restoredNotice(verdict, { files: files.length, savedAt: saved.savedAt });
      tell(source === 'snapshot' && verdict.matches ? notice.text.replace(/^Restored/, 'Opened the snapshot:') : notice.text + untouched.replace(' ', '\n'), notice.tone);
    }
    // An opened snapshot becomes what the vault keeps, if the vault was open and the snapshot
    // gave the ledger it was saved with. If not, the vault keeps what it has.
    if (source === 'snapshot' && wasUnlocked && verified) { verified = null; queueSave(); }
    render();
    lookAgain();
  }

  /**
   * Lock: forget the key, then load the page afresh. A reload is the one way to be sure that
   * nothing of the ledger stays in this tab: not in the page, not in the engine's worker.
   * The address loses "?demo", which would open the sample over the lock, and anything after a
   * "#": going to the same address with one is a jump inside the page, and the ledger would stay.
   */
  async function lockNow(from) {
    if (locking) return;
    // Files still being read are in neither the ledger nor the vault: locking now would drop
    // them without a word. So "Lock" waits, says so, and locks when they are saved.
    for (let running; (running = host.importing());) {
      locking = true;
      render();
      await running.catch(() => {});
      await adopting;   // the import may have been that of a snapshot being opened
      await saveInFlight;
    }
    if (locking) { locking = false; render(); }
    await saveInFlight;
    // The save that was waited for can have found that another tab changed or erased the vault.
    // This tab may then hold the only copy of its last change, and the notice has just said so.
    if (mode !== 'unlocked') return;
    if (problem && !await ask({
      title: 'Lock without saving?',
      lead: [`The latest change is not saved. ${problem}`,
        `Locking closes this ledger. What was kept before opens again${lastSaved ? ` (saved ${savedTime(lastSaved.toISOString())})` : ''}; the change since then is lost.`],
      submit: 'Lock and lose the change',
      danger: true,
      run: async () => true,
    }, from)) return;
    leaving = true;
    vault.lock();
    const url = new URL(location.href);
    url.searchParams.delete('demo');
    url.hash = '';
    location.replace(url);
  }

  // A browser may keep a page it has left in memory and bring it back whole with "Back": also
  // one with the ledger open, after the vault was locked on the page that followed it. Such a
  // page forgets the key as it is put away, and loads afresh, locked, if it comes back.
  let putAway = false;
  addEventListener('pagehide', event => {
    if (!event.persisted || (mode !== 'unlocked' && mode !== 'stale')) return;
    putAway = true;
    vault.lock();
    document.documentElement.style.visibility = 'hidden';
  });
  addEventListener('pageshow', () => { if (putAway) location.reload(); });

  function changeFlow(from) {
    return ask({
      title: 'Change the passphrase',
      lead: ['The kept files are not encrypted again: only the key that opens them is locked under the new passphrase. Copies made before, such as a backup or an exported snapshot, still open with the old one.', h('p', 'vault-lead vault-warning', NO_RECOVERY)],
      fields: [
        { name: 'current', label: 'Current passphrase', autocomplete: 'current-password' },
        { name: 'passphrase', label: `New passphrase (${MIN_PASSPHRASE} characters or more)`, autocomplete: 'new-password' },
        { name: 'repeat', label: 'The new passphrase again', autocomplete: 'new-password' },
      ],
      submit: 'Change passphrase',
      validate: v => passphraseProblem(v.passphrase, v.repeat),
      run: values => vault.changePassphrase(values.current, values.passphrase),
    }, from).then(done => {
      if (!done) return;
      announce();
      tell('The passphrase was changed. The old one no longer opens the kept ledger.');
    });
  }

  async function eraseFlow(from) {
    const open = host.hasLedger();
    const done = await ask({
      title: 'Turn off and erase',
      lead: [
        `This deletes ${SAVED} from this browser. It cannot be undone. Snapshot files you have exported are not touched.`,
        'The browser decides when the encrypted bytes are really gone from the disk. Until then, someone who has this device and the passphrase might still open them.',
        open ? 'The ledger open in this tab stays until you close the tab or choose “New file”.' : '',
      ].filter(Boolean),
      submit: 'Turn off and erase',
      danger: true,
      async run() {
        await vault.erase();
        forgetPlainSettings();
      },
    }, from);
    if (!done) return;
    announce();
    mode = 'off';
    verified = null;
    problem = '';
    lastSaved = null;
    tell('Erased. This page keeps nothing on this device now.');
  }

  function manageMenu(from) {
    const files = `${count(imports.length)} ${plural(imports.length, 'file')}, ${byteSize(keptBytes())}`;
    const saved = lastSaved ? ` Last saved ${savedTime(lastSaved.toISOString())}.` : '';
    const eviction = persisted === true
      ? 'The browser has agreed not to clear it on its own.'
      : 'The browser may clear it when the device is short of space, or after weeks without a visit: a snapshot file is the copy that stays.';
    menu('Kept on this device', [
      h('p', 'vault-lead', `This browser keeps ${SAVED}, encrypted with your passphrase: ${files}.${saved}`),
      h('p', 'vault-lead', eviction),
    ], [
      ['Change passphrase', 'Needs the current one.', changeFlow],
      ['Export snapshot', 'One encrypted file with everything in this ledger, to keep or to move.', exportFlow, { disabled: !imports.length }],
      ['Open snapshot', 'Replace this ledger, and what is kept here, with a snapshot file.', chooseSnapshot],
      ['Turn off and erase', 'Delete what this browser keeps for this page.', eraseFlow, { danger: true }],
    ], from);
  }

  function snapshotMenu(from) {
    menu('Snapshot file', [
      h('p', 'vault-lead', `A snapshot is one encrypted file that holds ${SAVED}. It opens in Spendscape on this device or another, with the passphrase you give it.`),
    ], [
      ['Export snapshot', 'Write this ledger to a .spendscape file.', exportFlow, { disabled: !imports.length }],
      ['Open snapshot', host.hasLedger() ? 'Replace the ledger open in this tab with a snapshot file.' : 'Open a .spendscape file.', chooseSnapshot],
    ], from);
  }

  async function exportFlow(from) {
    let state = currentState();
    const blob = await ask({
      title: 'Export a snapshot',
      what: 'snapshot',
      lead: [
        `This writes ${SAVED} to one encrypted file (${count(imports.length)} ${plural(imports.length, 'file')}, ${byteSize(keptBytes())}). Before you get it, it is opened again to check that it gives this ledger.`,
        h('p', 'vault-lead vault-warning', NO_RECOVERY),
      ],
      fields: [
        { name: 'passphrase', label: `Passphrase for the file (${MIN_PASSPHRASE} characters or more)`, autocomplete: 'new-password' },
        { name: 'repeat', label: 'The same passphrase again', autocomplete: 'new-password' },
      ],
      submit: 'Export snapshot',
      validate: v => passphraseProblem(v.passphrase, v.repeat),
      async run(values, say) {
        say('Encrypting…');
        state = currentState();
        const written = await writeSnapshot(values.passphrase, state);
        await prove(await openSnapshot(written, values.passphrase), state.ledger, say);
        return written;
      },
    }, from);
    if (!blob) return;
    download(`spendscape-${localDay(new Date())}${SNAPSHOT_SUFFIX}`, blob, 'application/octet-stream');
    tell(`Snapshot exported (${byteSize(blob.size)}) and checked: opened again, it gives ${count(state.ledger.rows)} ${plural(state.ledger.rows, 'row')}, checksum ${state.ledger.checksum}.`);
  }

  const picker = h('input');
  picker.type = 'file';
  picker.accept = SNAPSHOT_SUFFIX;
  picker.hidden = true;
  picker.id = 'snapshotInput';
  picker.addEventListener('change', () => {
    const [file] = picker.files;
    picker.value = '';
    if (file) openFlow(file);
  });
  document.body.append(picker);
  let pickerOpener = null;
  function chooseSnapshot(from) {
    pickerOpener = from ?? null;
    picker.click();
  }

  async function openFlow(file) {
    const replaces = [
      host.hasLedger() && 'Opening it replaces the ledger open in this tab.',
      mode === 'unlocked' && 'It also replaces what is kept on this device.',
      mode === 'off' && Object.keys(host.settings().overrides).length > 0 && 'The category corrections remembered in this browser are replaced by those in the file.',
    ].filter(Boolean).join(' ');
    const restored = await ask({
      title: 'Open a snapshot',
      what: 'snapshot',
      lead: [h('p', 'vault-lead', h('span', 'vault-file', file.name), ` · ${byteSize(file.size)}`), replaces].filter(Boolean),
      fields: [{ name: 'passphrase', label: 'Passphrase of this file', autocomplete: 'current-password' }],
      submit: 'Open snapshot',
      async run(values, say) {
        say('Unlocking…');
        const saved = await openSnapshot(file, values.passphrase);
        say('Decrypting…');
        const files = [];
        for (const import_ of saved.imports) files.push(await import_.file());
        return { saved, files };
      },
    }, pickerOpener);
    if (restored) await adopt(restored, 'snapshot');
  }

  // ---------- noticing other tabs ----------

  let missed = false;   // another tab said something while this one was in the middle of its own work
  const busy = () => working || restoring || saving > 0;
  /** After that work: look now, if there was something to see. */
  function lookAgain() {
    if (!missed || busy()) return;
    missed = false;
    look();
  }

  /** Has the vault appeared, changed or gone since this tab last looked? */
  async function look() {
    if (busy()) { missed = true; return; }
    try {
      if (mode === 'unlocked') {
        const now = await vault.check();
        if (busy()) { missed = true; return; }
        if (now === 'same' || mode !== 'unlocked') return;
        if (now === 'gone') { vault.lock(); goneElsewhere = true; }
        mode = now === 'gone' ? 'off' : 'stale';
        tell(explain(new VaultError(now === 'gone' ? 'gone' : 'conflict', '')), 'error');
      } else if (mode === 'off' || mode === 'locked') {
        const there = await vault.exists();
        if (busy()) { missed = true; return; }
        const next = there ? 'locked' : 'off';
        if (next === mode) return;
        mode = next;
        if (there) forgetPlainSettings();   // a vault was turned on in another tab
        render();
      }
    } catch { /* storage refused: the next save says so */ }
  }
  // Tabs of this site tell each other when the vault appears, changes or goes (a message
  // inside the browser, not a request), and each looks again when it comes back into view.
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('spendscape-vault') : null;
  channel?.addEventListener('message', look);
  const announce = () => channel?.postMessage('changed');
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
  // Ask before the tab closes on a change that is not saved, an import that would have been, or
  // a vault being made.
  // A browser shows no such question on a page nobody has touched, and Chrome logs an error there.
  addEventListener('beforeunload', e => {
    const unsaved = saving > 0 || problem || (working && mode === 'off') || (mode === 'unlocked' && host.importing());
    if (unsaved && !leaving && navigator.userActivation?.hasBeenActive !== false) e.preventDefault();
  });

  // ---------- start ----------

  render();
  const ready = (async () => {
    if (!canEncrypt) return;
    try {
      if (await vault.exists()) {
        mode = 'locked';
        forgetPlainSettings();   // a vault is on: nothing readable is left beside it
      }
    } catch {
      canStore = false;
    }
    render();
  })();

  return {
    /** Resolves once the page knows whether a vault exists. */
    ready,

    /** An import loaded rows: `list` is what was handed to the engine, `run` its answer, `about` the files' days. */
    imported(list, run, about) {
      if (restoring) return;
      // The receipts of this call are the last ones; a file with an error on its receipt was not read.
      const receipts = run.files.slice(-list.length);
      list.forEach((item, k) => {
        if (receipts[k]?.error) return;
        imports.push({ name: receipts[k]?.name ?? String(item.name), blob: item instanceof Blob ? item : new Blob([item.text]), made: about?.[k]?.made ?? null, opened: about?.[k]?.opened ?? null });
      });
      facts = ledgerFacts(run);
      landingNote = null;
      if (mode === 'unlocked') queueSave(); else render();
    },

    /** Something that belongs to this ledger and to no other changed (the day it is counted from). */
    changed() {
      if (mode === 'unlocked' && !restoring) queueSave();
    },

    /** The page threw its ledger away ("New file"). */
    cleared() {
      if (restoring) return;
      imports = [];
      facts = NO_LEDGER;
      verified = null;
      goneElsewhere = false;
      if (mode === 'unlocked') queueSave(); else render();
    },

    /**
     * Should this setting stay out of localStorage? True whenever a vault exists: the vault
     * saves it instead when it is unlocked, and nothing readable is written when it is not.
     */
    keeps(key) {
      if (mode === 'off' || !PLAIN_SETTINGS.includes(key)) return false;
      if (!restoring) queueSave();   // a restore saves once, when all of it is in place
      return true;
    },

    /**
     * Files chosen or dropped: is this module dealing with them, so that they are not imported?
     * A snapshot among them is opened here. While a question about the vault is on screen or
     * being carried out nothing is taken in: an import behind it would change the ledger the
     * question is about, and a snapshot would replace the question.
     */
    takes(list) {
      if (restoring) return false;   // the restore itself hands its files to the page
      if (dialog.open || working) {
        const text = `Nothing was opened or imported. ${working ? 'Wait until this is done' : 'Answer or close this question'}, then drop the ${plural(list.length, 'file')} again.`;
        const place = dialog.querySelector('.vault-msg');
        if (dialog.open && place) { place.textContent = text; place.hidden = false; } else tell(text, 'error');
        return true;
      }
      const snapshots = list.filter(item => isSnapshotName(item?.name));
      if (!snapshots.length) return false;
      if (!canEncrypt) tell(explain(new VaultError('unavailable', '')), 'error');
      else if (list.length > 1) tell('A snapshot is opened on its own: choose the .spendscape file alone.', 'error');
      else openFlow(snapshots[0]);
      return true;
    },

    /** "New file" with the vault open would delete the kept files too: ask first. */
    async mayStartOver(from) {
      if (mode !== 'unlocked' || !imports.length) return true;
      const sure = await ask({
        title: 'New file',
        lead: [`This clears the ledger in this tab and also deletes the ${count(imports.length)} kept ${plural(imports.length, 'file')} from this device. Your corrections, the currency and the learning switch stay. Export a snapshot first if you want a copy.`],
        submit: `Delete the kept ${plural(imports.length, 'file')} and start again`,
        danger: true,
        run: async () => true,
      }, from);
      return Boolean(sure);
    },
  };
}
