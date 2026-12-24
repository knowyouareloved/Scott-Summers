// What the page says about the vault and the snapshot file. Pure functions, so every sentence
// is tested without a browser; src/ui/vault.js puts them on the page.

const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
const count = n => Number(n).toLocaleString();

/**
 * One plain sentence for a failure. `what` is 'vault' (the ledger kept on this device) or
 * 'snapshot' (a file being opened or written). A wrong passphrase is an ordinary thing to
 * happen and is worded that way.
 */
export function explain(error, what = 'vault') {
  const snapshot = what === 'snapshot';
  switch (error?.code) {
    case 'wrong-passphrase':
      return `That passphrase does not open ${snapshot ? 'this snapshot' : 'the ledger kept on this device'}. Nothing was changed. Check Caps Lock, the keyboard layout and spaces at the ends, then try again.`;
    case 'damaged':
      return snapshot
        ? 'This snapshot file is damaged or incomplete, so it was not opened. Nothing was changed. Try another copy of the file.'
        : 'The ledger kept on this device is damaged and cannot be opened. If you have a snapshot file, erase the kept ledger and open the snapshot instead.';
    case 'newer':
      return `This ${snapshot ? 'snapshot' : 'ledger'} was written by a newer version of Spendscape (format ${error.version}; this page reads older formats only). Reload the page to get the newest version, then open it again.`;
    case 'not-a-snapshot':
      return 'That file is not a Spendscape snapshot. Snapshots end in .spendscape; a bank CSV goes into the drop area instead.';
    case 'unavailable':
      return 'This browser will not let the page encrypt or keep data here. That happens in some private windows, when site data is blocked, and on pages not served over https.';
    case 'conflict':
      return 'The kept ledger was changed in another tab, so this tab has stopped saving. Reload this tab to open what was saved there; what only this tab has is lost then.';
    case 'gone':
      return 'The kept ledger is no longer on this device: it was erased in another tab, or the browser cleared it. This tab is not saving any more.';
    case 'exists':
      return 'A ledger is already kept on this device; another tab turned that on. Reload this tab to unlock it.';
    case 'full':
      return 'This device has no room left to keep the ledger. What was saved before is still there; the latest change is in this tab only.';
    case 'locked':
      return 'The kept ledger is locked. Unlock it with its passphrase first.';
    case 'unreadable':
      return `${error.file} can no longer be read from the disk (moved, changed or deleted since it was imported), so nothing was saved. Import that file again.`;
    case 'unproven':
      return `The ${snapshot ? 'snapshot' : 'saved copy'} was opened again as a check and did not give the ledger in this tab, so it was not ${snapshot ? 'written' : 'kept'}. A file has probably changed on disk since it was imported: choose “New file” and import the files again.`;
    default:
      return `That could not be finished: ${String(error?.message ?? error).replace(/\.$/, '')}.`;
  }
}

const receipt = facts => `${count(facts.totals.rowsRead)} read = ${count(facts.totals.loaded)} loaded + ${count(facts.totals.duplicates)} duplicates + ${count(facts.totals.quarantined)} quarantined`;
const facts = ledger => `${count(ledger.rows)} ${plural(ledger.rows, 'row')}, checksum ${ledger.checksum || '(none)'}`;

/** "21 Dec 2026, 10:00" in the reader's locale; '' for a time that cannot be read. */
export function savedTime(iso, locale) {
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) return '';
  return time.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

/** "10:00" for a time on the day of `now`, "21 Dec 2026, 10:00" for any other day. */
export function savedWhen(time, now = new Date(), locale) {
  if (time.toDateString() !== now.toDateString()) return savedTime(time.toISOString(), locale);
  return time.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

/**
 * What to say after a restore, from compareLedger's verdict. { tone, text }: 'info' when the
 * rebuilt ledger is the saved one, 'error' and both sets of facts when it is not.
 * @param {ReturnType<typeof import('./vault.js').compareLedger>} verdict
 * @param {{ files?: number, savedAt?: string, locale?: string }} [options]
 */
export function restoredNotice(verdict, { files, savedAt, locale } = {}) {
  const from = `${count(files)} ${plural(files, 'file')}`;
  if (verdict.matches) {
    const when = savedTime(savedAt, locale);
    return { tone: 'info', text: `Restored ${from}. ✓ ${facts(verdict.now)}: identical to what was saved${when ? ` on ${when}` : ''}.` };
  }
  const text = [
    '⚠ This is not the ledger that was saved.',
    `Saved: ${verdict.saved ? `${facts(verdict.saved)} (${receipt(verdict.saved)})` : 'nothing on record'}.`,
    `Restored now from the same ${from}: ${facts(verdict.now)} (${receipt(verdict.now)}).`,
    'The files were decrypted intact, so they are being read differently than when they were saved: by a newer version of Spendscape, or because two-digit years are read against the current year.',
  ].join('\n');
  return { tone: 'error', text };
}

/** The least a passphrase must be. Length is what makes guessing slow; see docs/DESIGN.md. */
export const MIN_PASSPHRASE = 10;

/**
 * How many characters a person would say this is. An emoji of a family is 11 code units, and
 * an accent typed on its own is one more: neither makes a passphrase longer. Accents, joiners
 * and skin tones are left out and what remains is counted.
 */
const charactersIn = text => [...text.normalize('NFC').replace(/[\p{M}\p{Cf}\u{1F3FB}-\u{1F3FF}]/gu, '')].length;

/** Why a new passphrase is not accepted yet, or '' when it is. */
export function passphraseProblem(passphrase, repeat) {
  // Phone keyboards add a space after a word, and copying drops one: with no way to recover a
  // passphrase, one that depends on a space nobody can see is a trap.
  if (passphrase !== passphrase.trim()) return 'The passphrase starts or ends with a space, which is easy to lose later. Leave that space out.';
  if (charactersIn(passphrase) < MIN_PASSPHRASE) return `Use at least ${MIN_PASSPHRASE} characters. Four or five unrelated words are easy to type and hard to guess.`;
  // Compared the way the key is derived (container.js): é is the same typed as one key or as two.
  if (passphrase.normalize('NFKC') !== repeat.normalize('NFKC')) return 'The two passphrases are not the same.';
  return '';
}

/** "1.2 MB", for the size of what is kept. */
export function byteSize(bytes) {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 999_950) return `${(bytes / 1000).toFixed(bytes < 10_000 ? 1 : 0)} kB`;
  return `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;
}
