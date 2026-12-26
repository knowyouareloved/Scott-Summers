# Design notes

Why Spendscape's engine looks the way it does. Each section is a question, what I chose,
what I rejected, and the evidence. Numbers marked *(BENCH.md)* are produced by
`npm run bench`, the tables in section 10 by `npm run bench:learn`, the study tables in
section 11 by `npm run bench:forecast`; the rest are
one-off measurements made while designing, and say so where they cannot be reproduced.

Contents:
- [1. Why keep the old code at all?](#1-why-keep-the-old-code-at-all)
- [2. Why columns and a dictionary?](#2-why-columns-and-a-dictionary)
- [3. Why integer cents in a Float64Array?](#3-why-integer-cents-in-a-float64array)
- [4. Why multiset de-dup with max-count semantics?](#4-why-multiset-de-dup-with-max-count-semantics)
- [5. Why does every rejected row get a reason?](#5-why-does-every-rejected-row-get-a-reason)
- [6. What if a file cannot say how to read itself?](#6-what-if-a-file-cannot-say-how-to-read-itself)
- [7. Why one worker and not a pool?](#7-why-one-worker-and-not-a-pool)
- [8. Why monthly footers, and why no "pruning" claim?](#8-why-monthly-footers-and-why-no-pruning-claim)
- [9. Keeping the ledger between visits: the vault and the snapshot file](#9-keeping-the-ledger-between-visits-the-vault-and-the-snapshot-file)
- [10. Learning categories from corrections](#10-learning-categories-from-corrections)
- [11. How is spending forecast, and why so simply?](#11-how-is-spending-forecast-and-why-so-simply)
- [12. Where does the time go?](#12-where-does-the-time-go)
- [13. What I decided not to build](#13-what-i-decided-not-to-build)
- [14. How correctness is checked](#14-how-correctness-is-checked)
- [15. Upstream: from a merchant to the company behind it](#15-upstream-from-a-merchant-to-the-company-behind-it)
- [16. The month in progress, day by day: studied, not shipped](#16-the-month-in-progress-day-by-day-studied-not-shipped)
- [17. Which day is it?](#17-which-day-is-it)
- [18. Plan ahead: why paths?](#18-plan-ahead-why-paths)
- [Known limits](#known-limits)

## 1. Why keep the old code at all?

v1 was about 950 lines of JavaScript working on row objects on the main thread, and it was
correct for one clean file. I kept every v1 function unchanged (`src/csv.js`,
`src/categorize.js`, `src/analyze.js`) and made it the **oracle**: the engine has to agree
with it. The engine still calls v1's category rules, merchant key and formatting helpers, so
there is one copy of those; v1's parser and analysis functions are run only by the tests and
the benchmark.

"Agree" means two different things:

- **Compute parity is strict.** Given the same accepted rows, every kernel equals its v1
  function to the cent, in the same key and array order (`tests/kernels.test.js`,
  `tests/detect.test.js`, and `bench/check.mjs` at 100,000 rows).
- **Ingest parity holds only on clean input.** On messy input v1 is wrong, so the new
  parser deliberately disagrees, and each disagreement is a test named `divergence: …`
  that shows v1's answer next to the new one (`tests/ingest.test.js`). Examples: v1
  loads `31/02/2026`, reads `12,500` as 12.50, loses every row after a stray quote,
  drops unusable rows without counting them, and loads a row whose debit and credit cells
  are both filled as the difference of the two (the engine quarantines it).

Compute parity has a few named exceptions too, where v1 has a bug the kernels do not copy:
a merchant whose key is literally `constructor` makes v1 throw, override values that are not
categories are ignored, and the month-over-month insight leaves out a trailing partial month
(an export that stops on the 7th otherwise reports "Housing fell 100%"). Each has a test.

Rejected: fixing v1 in place. That would have moved the oracle while building against it.

## 2. Why columns and a dictionary?

A bank statement repeats itself. The 1M-row benchmark input has 225,771 distinct
descriptions (a generator setting, and BENCH.md also sweeps it). Storing each description
once and a `Uint32` code per row means categorisation (the regexes in `merchantKey`) runs
once per distinct description, and a category correction rewrites a few dictionary entries
instead of re-categorising every row.
At 1M rows the engine finishes in about a quarter of v1's time and keeps under a quarter of
the memory; with the heap capped at 768 MB v1 runs out of memory and the engine finishes
*(BENCH.md)*. That run is a stress test of the design: at the size of one person's bank
history the first version was already instant.

## 3. Why integer cents in a Float64Array?

Floats of currency units give sums that depend on row order, which breaks any claim that
import order does not matter. Integer cents are exact. `Int32Array` was the obvious
container and it is wrong: amounts are stored ×100 for every currency, so a single ¥21.5M
row is 2.15 billion and overflows it silently. A `Float64Array`
holds integers exactly up to 2⁵³ and was as fast for the group-bys when I tried both. Ingest
refuses amounts above 100,000,000,000.00, so sums of cents stay exact in practice.

## 4. Why multiset de-dup with max-count semantics?

A CSV has no transaction ids, so de-dup has to work from content, and two identical
coffees on one day are real. The row key is (day, cents, description); if a key appears
k₁ times in the ledger and k₂ times in a new file, the ledger keeps max(k₁, k₂). That
single rule gives all three properties I wanted, and `tests/ledger.test.js` checks each:
`merge(A, A) = merge(A)`, `merge(A, B) = merge(B, A)`, and overlapping slices of a file in
any order rebuild exactly that file.

Order had to come from content too. My first idea was to sort by (day, file, line), but
"file" is an arrival index, so two import orders would disagree. Canonical order is day,
then description, then cents, and the ledger's dictionary is kept sorted so the merge is a
numeric two-pointer pass and the raw columns are identical for any import order. Lineage
(source file and line) is kept per row but is not part of the checksum.

## 5. Why does every rejected row get a reason?

The headline is an identity, not a speed: **rows read = loaded + duplicates + quarantined**,
for every file, always. A row that cannot be used is set aside with its line number, raw
text and one of nine reason codes, and the page shows them.

`rows read` is computed as accepted plus quarantined, so the identity cannot fail and is not
the evidence. The evidence is that `rows read` equals an independent count of the data rows:
the generator's own count for the demo's 460 rows and for a 100,000-row dirty benchmark file,
and a line-by-line count for the fixtures. The benchmark gate also compares the reasons with
the kinds of dirt the generator wrote. The receipt on the page shows each reason in the
engine's own words (one table of sentences, `REASONS` in `src/engine/ingest.js`).

## 6. What if a file cannot say how to read itself?

A file whose dates never pass the 12th does not show whether it is day-first or month-first,
and a column of `1,234` does not show whether the comma is a decimal mark. Deciding per file
with a silent default is wrong: one export cut into 1–12 January and 9–28 January is then
read two ways, lands rows in December and de-duplicates nothing, while both import orders
still agree with each other, so a commutativity test passes.

Each file reports whether its date order and decimal mark were decided by its own rows.
The same holds for where a two-digit year stands and for the sign rule: whether amounts are
signed as written, take their sign from a `Type` column, or belong to a card statement that
writes charges without a minus sign. A card statement is recognised only by something the
file shows: a `Purchase` or `Sale` on an unsigned amount, a "payment, thank you" line with a
minus where the other amounts mostly have none, credits marked `CR` beside unsigned charges, or
the header row of an American Express, Apple Card or Discover export; the receipt says which. A file that only looks like one (no
minus anywhere and a few payment lines) is read as one, says "assumed", and lends nothing.
An undecided file borrows from decided files (same header row first; date order also from
any decided day/month file), and when a later import settles an earlier file, that file is
re-read and the ledger rebuilt, so grouping and order still cannot change the result. If
nothing decides, the default is used and the receipt says so in amber. When a re-read changes
an earlier file's reading, the page says so in a line that stays in view under the top bar,
because numbers already on screen have moved. A rebuild happens only when a reading really changes, not on
every import. The cost is memory: the engine keeps each distinct file's parsed rows so it can
re-read them (a re-import of the same content shares them).

## 7. Why one worker and not a pool?

At a million rows the whole pipeline takes about 2.7 seconds (parse 1,438 ms, merge 452 ms,
categorise 382 ms, aggregates and detection 234 ms; BENCH.md), which would freeze the page, so
all of it runs in one worker. A pool would not help: the aggregate stage is the smallest of
the four, splitting it was slower in a one-off trial because the columns have to be copied,
and GitHub Pages cannot send the COOP/COEP headers that SharedArrayBuffer needs. The worker
is a ~25-line shell around `engine.handle`; if it cannot start, the client runs the same
engine in-process and replays what it has seen (`?engine=sync` forces that path, and the
browser test runs both). A replay reads the files again, and one may have been deleted or changed
since, so its rows, checksum and rows read are compared with the last ledger that was answered;
if they differ the page says so and answers nothing from the smaller ledger.

## 8. Why monthly footers, and why no "pruning" claim?

Each month keeps a small rollup (rows, spend, per-day totals, min/max charge). The ridge chart
("Every month, day by day", `src/ui/range.js`) is drawn from those footers and reads zero rows,
and a test checks footer = scan for every month. I do not claim footers make filters faster: for "one month" the
stored partition offsets (or a binary search for a single day) already give the exact row
range. Footers earn their place on the opposite query, every month by every day.

## 9. Keeping the ledger between visits: the vault and the snapshot file

By default the ledger dies with the tab. *Keep on this device* and the snapshot file are the
two ways to keep it. The code and these notes call the first one the vault; the page only ever
says that the ledger is kept on this device.

There are two good reasons against storing a ledger: a stored one cannot be unit-tested in
Node, and a persisted format on a site that deploys `main` as-is has to be migrated from the
first visitor on. Both are about storing *the ledger*, and that is not what is stored.

**The sources are stored, not the answers.** The engine is deterministic: the same set of
files gives the same rows in the same order with the same checksum, in any import order
(section 4). So the files are the ledger. "Keep on this device" saves each imported file's
bytes and the small settings (category corrections, display currency, the learning switch),
encrypted. Opening it
hands the files back to the engine, which builds the ledger again, and the page compares what
the engine arrives at with what was written down inside the encrypted part when it was saved:
row count, content checksum and the receipt totals (rows read = loaded + duplicates +
quarantined; the checksum covers loaded rows only, the totals cover the rest). If they are
equal the page says so with the checksum. If they are not, it says that, as an error, with
both sets of numbers.

That answers both. There is no stored column format to migrate: a new engine
version reads the same files. If it reads them *differently*, that is exactly what the
comparison reports, instead of old numbers being shown as if they were current. And all of it
is tested in Node: the container, the storage logic against an in-memory store, and the round
trip through the engine (`tests/vault.test.js`; the same suite runs in each browser, where the
storage contract is also run against real IndexedDB).

It is off by default, and nothing changes for someone who never turns it on.

### What it protects against, in plain words

It protects against **someone who gets the stored bytes**: a laptop that is lost or stolen
while this page is closed, a copy or backup of the browser profile, another account or an
administrator reading the profile folder, a disk thrown away. What they find is ciphertext.
To read it they must guess the passphrase, and every guess costs 600,000 rounds of
HMAC-SHA-256. They also cannot change it unnoticed: a changed byte anywhere fails to open.

It does **not** protect against:

- **Malware, or a browser extension that can read this page.** It sees the screen, the
  memory and the keyboard. No page can defend against the machine it runs on.
- **Someone at the unlocked tab.** There is no timer that locks it. "Lock" reloads the page;
  so does closing the tab.
- **A weak passphrase.** The attacker guesses offline, as fast as their hardware allows.
  PBKDF2 is the only password function WebCrypto has; it is not memory-hard, so a graphics
  card tries guesses far faster than this page derives one key. Length is the defence that is
  left, which is why the page asks for ten characters or more and suggests several words.
- **A forgotten passphrase.** It is stored nowhere. There is no recovery, by design, and the
  page says so before anything is saved and asks for a tick.
- **This site's own code being replaced.** GitHub Pages serves whatever is on `main`. Code
  that reads the passphrase as it is typed would defeat all of this, as it would for any web
  page that encrypts in the browser.
- **Going back in time.** Someone who can write to the profile can put back an older,
  complete copy of the vault. It opens, and nothing says it is old.
- **Another page of the same site address.** Browsers keep storage per origin, and a GitHub Pages
  address is one origin for all of its owner's projects. A page of another project there can
  delete the vault or read its ciphertext, and can read the settings that are stored while the
  vault is off.
- **Copies the vault never had.** The bank exports in the Downloads folder are still plain
  files. While the vault is unlocked the ledger is in memory, and an operating system may
  write memory to its swap file.
- **Loss.** A browser may delete a site's storage when the disk is nearly full, Safari's
  tracking prevention deletes what a site's scripts stored after seven days of use without a
  visit to the site, and a private window drops it when it closes. The snapshot file is the
  copy that stays.

### The container, byte by byte

One format serves the browser's storage and the snapshot file (`src/vault/container.js`).
Integers are big-endian.

```
passphrase ─PBKDF2-HMAC-SHA-256─► passphrase key ─unwraps─► data key ─AES-256-GCM─► records
```

**Header, 124 bytes.**

| offset | size | field |
|---:|---:|---|
| 0 | 8 | magic `89 53 50 4E 44 0D 0A 1A` (`\x89SPND\r\n\x1a`) |
| 8 | 2 | format version, `1` |
| 10 | 1 | key derivation, `1` = PBKDF2-HMAC-SHA-256 |
| 11 | 1 | cipher, `1` = AES-256-GCM with a 12-byte nonce and a 16-byte tag |
| 12 | 4 | PBKDF2 iteration count (600,000 when written by this version) |
| 16 | 16 | salt, random, new with every passphrase |
| 32 | 12 | nonce of the wrapped data key |
| 44 | 48 | the 32-byte data key encrypted under the passphrase key, then its 16-byte tag; bytes 0 to 43 are the additional authenticated data |
| 92 | 32 | SHA-256 of bytes 0 to 91 |

The magic starts with a byte above 127 and contains a line ending and a control-Z, the way
PNG's does, so a transfer that mangles binary files breaks the first eight bytes and the file
is refused as "not a snapshot" rather than as a wrong passphrase. The digest at the end is
not a secret and not a defence. It is there for one sentence on the page: without it a
damaged header and a wrong passphrase are the same event (the data key fails to unwrap), and
the person looking at the page needs to know which of the two happened.

**A record** is `nonce (12) ‖ ciphertext ‖ tag (16)`: AES-256-GCM under the data key, with a
fresh random nonce every time, and the record's id (6 bytes) as additional authenticated
data. Record 0 is the manifest. Every other id is a random 48-bit number, written once and
never reused or rewritten. A record therefore opens only under the id it was written for: two
records exchanged, or one put in another's place, fail.

**The manifest** (record 0) is UTF-8 JSON:

```
{ "format": 2, "savedAt": "2026-12-21T10:00:00.000Z",
  "ledger":   { "rows": 379, "checksum": "e9f65cda973fc88d",
                "totals": { "rowsRead": 460, "loaded": 379, "duplicates": 68, "quarantined": 13 } },
  "settings": { "currency": "EUR", "overrides": { "merchant key": "Category" }, "learning": true,
                "day": { "day": "2026-06-15", "lastRow": "2026-06-12" } },
  "contents": [ { "digest": "…64 hex…", "bytes": 6397, "records": [218005461596232] } ],
  "imports":  [ { "name": "statement.csv", "content": 0, "made": "2026-06-14", "opened": "2026-06-15" } ] }
```

`contents` has one entry per distinct file content: its size, the ids of its records in
order (each holds at most 1 MiB of the file), and a digest, which is the SHA-256 of the
SHA-256 digests of its chunks. `imports` is the list of files in import order, each pointing
at a content, so a file imported twice or under two names is stored once and the receipt
still shows every import. Because the manifest is authenticated and names every record by id
and in order, nothing else has to be: dropping, adding, repeating or reordering records is
detected against it. `settings.learning` was added without a new format number: a manifest
without it is read as learning on, which is what such a save had. The days (`made` and `opened` of
each import, and `day` in the settings, all left out where there is nothing to say: section 17) did
bring a new number, 2: read without it, an older page would have dropped them at its next save. A
manifest without any day is still written, and read, as format 1.

**A snapshot file** (`.spendscape`) is:

| offset | size | field |
|---:|---:|---|
| 0 | 124 | the header |
| 124 | 4 | record count N |
| 128 | 10 × N | index: for each record its id (6 bytes) and its length (4 bytes) |
| 128 + 10N | | the records, in index order; the first is the manifest |

and it ends with the last record. The reader checks that to the byte before it asks for a
passphrase: a file that is cut short, has bytes left over or whose index does not add up is
"damaged".

**In IndexedDB** the same bytes sit in one database (`spendscape-vault`), one object store
(`records`): the header under the key `header`, each record under its id, and under `tag` a
random 8-byte token that is replaced on every save (how two tabs notice each other, below).

**What can be read without the passphrase.** The header fields above; for each record its
random id, its nonce and its length; how many records there are; in IndexedDB the tag and the
database's name. Nothing else: no file name, no date, no description, no amount, no currency,
no row count, and no count of saves. Sizes are not hidden: a record is 28 bytes longer than
the piece of file in it, so the stored bytes show roughly how many files there are and how
big each is. Padding them was out of scope. The browser's own storage files also carry the
time they were last written.

`tests/vault.test.js` pins every byte of that description: the offsets, a flip of every
single byte of a snapshot (each is detected: the first eight as "not a snapshot", the version
as "newer" or, if it becomes zero, "damaged", every other one as "damaged"; never as a wrong
passphrase and never as success),
a cut at every length, and records swapped, dropped, added or repeated.

### The choices

- **A random data key, wrapped by the passphrase key.** The alternative is to encrypt the
  records with the passphrase key directly. Then a changed passphrase means encrypting every
  file again, and doing so atomically across many records. With a wrapped key it rewrites the
  header: 124 bytes, one write. Both keys are non-extractable `CryptoKey`s, held in memory
  only. The data key is generated, wrapped and unwrapped inside WebCrypto (`wrapKey`,
  `unwrapKey`), so its bytes are never in a JavaScript value; it is extractable only for the
  two moments WebCrypto requires that, when it is first wrapped and when it is wrapped again
  under a new passphrase (which needs the current one).
- **600,000 PBKDF2 rounds.** It is the count OWASP's password-storage guidance gives for
  PBKDF2-HMAC-SHA-256 (2023). Measured here, five derivations each on the two cores this was
  built on: 81 to 177 ms in Chromium 158, 123 to 149 ms in Firefox 155, 114 to 137 ms in
  WebKit 26.6. That is one unlock a visit; a phone will take several times longer, and I have
  not measured one. The count is in the header, so a later version can raise it for new
  vaults and still open old ones. A header asking for more than ten million rounds is refused
  as damaged rather than worked on for minutes. The passphrase is normalised (Unicode NFKC)
  before it is used, so `é` typed as one key or as `e` and an accent is the same passphrase.
  Its ten characters are counted as a person would (an emoji of a family is 11 code units),
  and a new one may not start or end with a space, which a phone's keyboard adds and nobody
  sees. A snapshot whose index claims more than 100,000 records (100 GB) is refused before
  the index is read, because that happens before any passphrase and four million entries held
  the page for eight seconds.
- **A shown passphrase stays out of the profile.** "Show passphrase" makes the field a text
  field, and Chrome writes what is in text fields to its `Sessions` folder, readable, to reopen
  tabs after a crash. A field that says `autocomplete="off"` is left out, so a shown one says
  that. `npm run test:vault` types a passphrase, shows it, and searches the profile on disk.
- **Random 96-bit nonces.** A nonce must never repeat under one key. With random nonces the
  chance of a repeat stays below one in four billion for the first four billion records
  written; a vault writes a handful per import.
- **1 MiB chunks, and a turn for the page after each.** The cipher is not the problem:
  AES-GCM does 4 MiB in about 5 ms in all three engines. The problem is the thread it is
  called from. WebCrypto works off the main thread, but it copies its input on the thread
  that calls it, and awaiting it does not give the page a turn. Measured in Chromium on the
  1,000,000-row file (47.8 MB), on a busy machine: one SHA-256 call over the whole file
  stalled the page for 130 to 190 ms; building the restored file from all its chunks at once,
  50 to 80 ms; and a loop of awaited decrypt calls on 4 MiB chunks ran as a single task of 200
  to 280 ms. So a file is read, hashed, encrypted and decrypted 1 MiB at a time, a restored
  file grows one chunk at a time, and after every chunk the code posts itself a message and
  waits for it, which is a task of its own. With that, on the same 47.8 MB, no task over 50 ms
  was left in sealing or opening, and the longest gap between 5 ms timers was 6 to 17 ms in
  Chromium, Firefox and WebKit. It also means a file is never in memory whole on its way into
  the vault.
- **A save is one atomic commit.** New data records are written first, each in its own
  transaction; they mean nothing until one last transaction replaces the manifest and deletes
  the records it stopped naming. A save that fails or is interrupted leaves the previous save
  intact, and its orphaned records are deleted at the next unlock. To that unlock, the
  records of a save another tab is still writing look like orphans too. So the commit checks
  that every record it names is still there, in the same transaction, and the save writes
  them again if not; and nothing is deleted once another tab has committed. A full disk is that case:
  the page says the change was not saved and offers to try again, and the vault still opens
  to the last save (tested in Chrome with the origin's quota set to 600 kB).
- **Two tabs.** Every commit first checks that the tag in storage is the one this tab last
  saw. A tab that finds another tag stops saving and says the ledger was changed in another
  tab; it overwrites nothing, and a reload opens what the other tab saved. Tabs also tell
  each other through a `BroadcastChannel` (a message inside the browser, not a request), so
  the second tab usually knows before it tries. I did not merge the two tabs' work: imports
  would commute, but corrections and "New file" do not, and a wrong merge of someone's
  finances is worse than a refused save.
- **Nothing is dropped without a word.** "Lock", and closing the tab, ask first when the last
  change could not be saved. While files are still being read, "Lock" waits until they are saved
  and says so, and closing the tab asks. Files dropped while a question about the vault is on screen are
  refused in that question. A snapshot that does not give the ledger it was saved with is
  shown and never replaces what is kept: the vault is locked again, untouched.
- **Settings move into the vault.** Corrections are merchant names; they are personal data
  too. While a vault exists the three `localStorage` items (corrections, currency, and the
  learning switch while it is off) are removed and nothing is written there, whether the vault
  is unlocked (they are saved inside it) or locked (a tab used without unlocking saves nothing
  at all). After "Turn off and erase" they are not written back; the next correction is stored
  the old way.
- **A copy is proven before it is relied on.** Turning the vault on, and every snapshot
  export, ends by opening what was just written and replaying it through a second engine in
  its own worker; only if that gives the ledger on screen is the vault kept or the file
  handed over. It costs one more pass of the engine and catches the case a checksum inside
  the file cannot: a bank export that was changed on disk after it was imported.
- **Asking "is a ledger kept here?" leaves nothing behind.** The page asks on every visit.
  Opening a database to look would create it, and opening and aborting, which I tried first,
  creates no database but left 49 to 74 kB of empty storage area in Firefox and Chrome. The
  page lists the origin's databases instead, which touches nothing.

### What it costs

Every number here was measured on two cores shared with other work (load average 5 to 9), so
read them as upper bounds and trust the proportions more than the milliseconds.

`npm run bench:vault -- --full` (Node 22, in memory, medians of 5 and 3):

| rows | file | records | seal | open | engine replay |
|---:|---:|---:|---:|---:|---:|
| 100,000 | 4.8 MB | 6 | 341 ms | 155 ms | 612 ms |
| 1,000,000 | 47.8 MB | 47 | 780 ms | 323 ms | 4,802 ms |

Seal and open each include one key derivation. The cryptography is the small part: a restore
is dominated by the engine reading the files again, which is the price of storing sources.

On the page (Chromium 158, IndexedDB, three runs each):

| | 100,000 rows a file (4.8 MB) | 1,000,000 rows (47.8 MB) |
|---|---:|---:|
| importing the file, vault off | 1.2 to 2.2 s | 3.4 to 5.6 s |
| turning the vault on: encrypt, write, reopen and replay as a check | 1.4 to 2.0 s | 3.9 to 5.0 s |
| saving a second imported file | 0.1 to 0.2 s | |
| unlock to the verified dashboard | 1.2 to 2.2 s (two files) | 3.4 to 4.8 s |
| … of which the engine's replay | 0.6 to 1.0 s | 2.3 to 3.3 s |
| longest main-thread task while the vault worked | 74 to 113 ms | 53 to 111 ms |
| longest main-thread task of the import itself | 256 to 533 ms | 255 to 680 ms |

The vault's longest task is not cryptography (that is the 6 to 17 ms above): it is the second
engine's answer being unpacked for the check, the same message the page unpacks after every
import. One run each in the other engines, same files: Firefox 155 turned the vault on in
2.1 s and unlocked in 5.7 s at 100,000 rows a file, 16.9 s and 11.3 s at 1,000,000 (its
engine replay alone is 8.1 s there); WebKit 26.6 took 3.7 s and 4.1 s, and 10.9 s and 8.9 s.

The vault's limits are listed with all the others, under [Known limits](#known-limits).

## 10. Learning categories from corrections

The word list knows about a hundred brands and words. A correction used to change one merchant
and nothing else, so someone with nine CONSUM branches in their statement corrected nine
merchants. Now a merchant is filed like the corrected merchants whose names it resembles
(`src/engine/learn.js`), if the resemblance is strong enough. It runs in the tab, on the
corrections alone, and it is on by default, because in the benchmark below it helps at every
number of corrections tried and the gain is clear of the intervals.

**What it does not do is most of the story.** Nearly all of the gain is one thing: the other
branches of a brand that was already corrected. It learns next to nothing about trades (that a
`PELUQUERIA` is a hairdresser) from the number of corrections a person makes, and at 100
corrections about 47% of the merchants in the benchmark are still filed wrongly.

### How it works

1. **Words.** A description is cut into words; card boilerplate, processors' prefixes (`SQ *`,
   `PAYPAL *`), months, numbers, articles and 41 large Spanish and British towns are dropped.
   Unlike the merchant key, the text after an asterisk is kept.
2. **Weights.** A word weighs by how rare it is among the ledger's distinct texts (inverse
   document frequency). This uses every description, corrected or not, and is how the engine
   finds out that `ltd` or the user's own suburb says little.
3. **Likeness.** The squared cosine between the weighted words of a description and those of a
   correction: 1 when they say the same, 0 when they share no word, never counted above 0.99.
4. **Score.** Reasons for one category add up as independent chances do, `1 - (1 - a)(1 - b)`.
   As odds, the best category is set against all the others plus one part for "none of
   these". Below 0.66 the guess is dropped and the word list's category stays.

Rules around it: an explicit correction always wins; only money going out is refiled; a learned
`Income` is dropped, as the word list's is for money out; a guess may replace a word-list
category as well as `Other`, because the list matches parts of words (`WATERSTONES` is
Utilities for its "water", and anything in `ZARAGOZA` is Shopping for its "zara"). With no corrections,
or with the switch off, every category is exactly the first version's, and tests hold it to that.

Everything is worked out again from the set of corrections and the set of descriptions, and
corrections are gone through in the order of their keys. So the same files and corrections give
the same categories whatever the order, with wrong corrections made, changed and taken back on the way
(a property test does that). Categories were never part of the ledger's checksum and are not
now. The vault stores the corrections, as before, and nothing that was learned: a restored
ledger learns the same again (tested in Node and in the browser).

### Every guess says where it comes from

A learned row is marked in the table. The mark opens the trace sheet, which shows the words
that matched, the corrections they matched with how alike each is, the corrections that spoke
against it, and what the word list would have said. The score is made of exactly the
likenesses listed, and a test recomputes it from them. "Keep" or another category in the same
sheet makes it an explicit correction, which is new training data.

### Measured

`npm run bench:learn`. There is no public set of bank descriptions with true categories that I
could use, so the people are invented (`bench/learn-gen.mjs`): 400 merchants each, in English and
Spanish, written with store numbers, towns, card suffixes, processor prefixes, dates and
cut-off lines. 35% are names the word list was written for, 20% branches of chains it does not know,
25% independent shops named after their trade, 20% names that say nothing. **Those shares are my
assumptions.** The simulated user corrects the k busiest merchants that are filed wrongly, and
one correction in fifty is a slip. Scoring is on merchants never corrected, one vote each. The
intervals are 95%, from resampling the 60 people.

| corrections | word list alone | with learning | difference, points | changed by learning | changes that are right |
|---:|---:|---:|---:|---:|---:|
| 5 | 38.1% | 38.6% | +0.5 (0.4 to 0.7) | 0.5% (0.4 to 0.7) | 99.6% (98.6 to 100.0) |
| 10 | 38.5% | 39.5% | +1.0 (0.8 to 1.3) | 1.0% (0.8 to 1.3) | 99.8% (99.3 to 100.0) |
| 25 | 40.0% | 42.2% | +2.2 (1.9 to 2.5) | 2.3% (2.0 to 2.5) | 97.8% (94.8 to 99.8) |
| 50 | 42.4% | 45.9% | +3.6 (3.2 to 3.9) | 3.7% (3.3 to 4.0) | 97.0% (94.9 to 98.7) |
| 100 | 47.3% | 52.9% | +5.6 (5.2 to 5.9) | 5.8% (5.5 to 6.2) | 96.6% (95.0 to 98.0) |

(The word list's own share rises with k because the corrected merchants, which it had wrong,
leave the held-out set.) By kind of name:

| corrections | names | share of held-out | word list alone | with learning | changed | right |
|---:|---|---:|---:|---:|---:|---:|
| 50 | known to the list | 36% | 98.1% | 98.2% | 0.1% | 75.0% |
| 50 | chain | 17% | 11.3% | 31.4% | 20.5% | 97.8% |
| 50 | trade | 26% | 11.2% | 11.7% | 0.5% | 92.4% |
| 50 | says nothing | 20% | 8.2% | 8.2% | 0.1% | 20.0% |
| 100 | known to the list | 41% | 98.3% | 98.3% | 0.2% | 30.9% |
| 100 | chain | 16% | 13.4% | 46.5% | 33.6% | 98.7% |
| 100 | trade | 24% | 13.7% | 14.9% | 1.3% | 93.2% |
| 100 | says nothing | 19% | 9.7% | 9.7% | 0.4% | 24.4% |

Where it does touch a name the list knows, or one that says nothing, it is often wrong; the
overall figure is good because it rarely does. By category, at 50 corrections, two are below
the target, on few cases: 76% right for Housing (19 changes in all 60 worlds, interval 45 to 100)
and 79% for Subscriptions (19 changes, 46 to 100). The script prints the whole table.

If the assumptions are wrong (50 corrections):

| world | word list alone | with learning | difference, points | changes that are right |
|---|---:|---:|---:|---:|
| as above | 42.4% | 45.9% | +3.6 (3.2 to 3.9) | 97.0% (94.9 to 98.7) |
| 10% names that say nothing | 46.9% | 51.2% | +4.3 (3.9 to 4.7) | 98.4% (97.2 to 99.3) |
| 40% names that say nothing | 33.7% | 35.9% | +2.3 (2.0 to 2.6) | 97.1% (95.6 to 98.5) |
| no slips | 42.4% | 46.1% | +3.7 (3.3 to 4.0) | 99.1% (98.4 to 99.6) |
| 1 correction in 10 a slip | 42.4% | 45.7% | +3.4 (3.0 to 3.7) | 93.8% (91.2 to 96.0) |
| 150 merchants instead of 400 | 52.9% | 56.1% | +3.2 (2.7 to 3.6) | 98.6% (96.2 to 100.0) |

A slip is copied to the other branches of its merchant, so a careless user gets more than one
wrong change in twenty.

### The threshold

The target was fewer than one wrong change in twenty. The generator's brands, trades and towns
are split into two halves, 'dev' and 'test', which share a few everyday words (`SHOP`, `CAR`,
`HOTEL`), the first names and the filler of shop names, and no brand, trade or town. The rule, fixed for every method alike: the lowest threshold at which at least 96% of
the changes are right on 60 dev worlds over all k, and at least 95% at each k from 10 up. It
gives 0.66 (`npm run bench:learn -- --calibrate`). The tables above use the other half. The
score is not a probability, and the page does not print it as one.

| threshold (dev worlds) | k = 10 | k = 25 | k = 50 | k = 100 |
|---:|---:|---:|---:|---:|
| 0.40 | 92.3% right (1.3% changed) | 90.5% (3.1%) | 85.0% (5.5%) | 80.2% (9.2%) |
| 0.50 | 94.7% (1.2%) | 95.3% (2.7%) | 92.5% (4.3%) | 89.3% (7.0%) |
| **0.66** | 95.7% (1.0%) | 97.2% (2.2%) | 96.5% (3.6%) | 95.8% (5.2%) |
| 0.80 | 95.3% (0.8%) | 96.7% (1.7%) | 97.1% (2.7%) | 96.8% (4.1%) |

### What else was measured

Points gained over the word list on the test worlds, and in brackets the share of changes that
are right. Each method has its own threshold by the same rule (`bench/learn-rivals.mjs`).

| method | threshold | k = 5 | k = 10 | k = 25 | k = 50 | k = 100 |
|---|---:|---:|---:|---:|---:|---:|
| multinomial naive Bayes, with a "none of these" class | 0.88 | +0.0 (100%) | +0.0 (100%) | +0.0 (100%) | +0.1 (100%) | +0.1 (100%) |
| softmax regression on words and 4- and 5-letter pieces | 0.66 | +0.3 (100%) | +0.7 (99%) | +1.6 (97%) | +2.9 (97%) | +5.0 (98%) |
| nearest corrections, plain cosine | 0.89 | +0.4 (100%) | +0.8 (100%) | +1.7 (98%) | +2.8 (98%) | +4.7 (97%) |
| **nearest corrections, squared cosine** | 0.66 | +0.5 (100%) | +1.0 (100%) | +2.2 (98%) | +3.6 (97%) | +5.6 (97%) |

- The first version was the softmax regression. The benchmark showed a plain nearest-corrections
  baseline doing as well with no fitting at all, and squaring the cosine, tried on the dev worlds,
  put it ahead. So the test worlds had been looked at once, for the softmax, before the final
  method was chosen on the dev worlds.
- **Weak labels**, the word list's own categories as extra examples, passed at no threshold
  when they counted like corrections. Letting them only speak against a guess changed little on the
  dev worlds (between -0.1 and +0.3 points), and would have made a guess depend on something other
  than the user's corrections. Left out.
- **Pieces of words**, so that `PELUQUEROS` could meet `PELUQUERIA`, changed nothing for the
  shipped method on the dev worlds; marking the first and last word made it worse. Left out.

### Cost

At 1,000,000 rows (225,771 distinct descriptions, two shared cores) the first correction reads
every description once, about 0.3 s, and so does each import that brings new rows once there are
corrections. After that a correction, retraining included, takes about 7 ms in the categorise stage,
against 3 ms with learning off (`npm run bench:learn` prints both). It keeps 1 MB for that ledger.
Retraining goes over the distinct texts and never over the rows. What a whole correction costs,
with the totals recomputed, is in section 12.

### What it cannot learn

Most things: trades from a few examples, synonyms, anything but words. The list is under
[Known limits](#known-limits), with the other limits of the page.

## 11. How is spending forecast, and why so simply?

The page says where the current month's spending will end and what each of the next three
months will cost, each as a range that should hold 8 times in 10, and next to it how the same
method did when it was replayed on this ledger's own past. A forecast without that replay
would be decoration, so a ledger too short to be replayed gets a sentence instead of a chart.

**The method** (`src/engine/forecast.js`) asks one question of every month: how much is still
to come after day d? The answer has two parts.

- *Bills.* A merchant whose last three charges are each one month after the one before, or
  each three months after the one before, with the largest at most 25% above the smallest;
  or whose last two charges are twelve months apart and within 10% of each other, with no
  other charge from that merchant in between, nor in the year before unless it too came
  twelve months earlier. Only the last 24 months count. A bill is added in the
  months its schedule says, at its latest amount. Two charges a month apart are never a bill:
  two trips to the same furniture shop look exactly like that. A yearly bill has to be
  believed after two charges or it would need three years of history, so its two charges
  must agree more closely. A bill that did not come in a month it was due has stopped: it is
  in no forecast, and its old charges are taken out of the medians below.
- *Everything else.* The median, over the last six complete months, of what each spent after
  its day d with the bills left out.

A later month is the question with d = 0. The month in progress is what is spent so far plus
the answer for today, where a bill due this month counts as still to come until it has been
charged or is more than three days later than it has been.

**The range** is built only on what is still to come; what is spent already is known to the
cent and is no part of it. Every replayed forecast leaves a miss,
(√actual − √expected) ÷ √(a typical month), and the range is

    spent so far + (√expected ∓ t·s·√typical)²

with the spread s of the misses measured separately below and above the forecast, because a
month overshoots (a laptop, a holiday) further than it undershoots. Square roots, because
money still to be spent cannot go below zero, because a month with nothing in it is then a
number like any other (a logarithm has no answer for it), and because on that scale a miss on
the 3rd and a miss on the 25th are of one size: what is left of a month varies roughly with
how much of it is left. Dividing by a typical month (everything else plus the monthly bills)
makes a miss mean the same for a household that spends 800 a month and one that spends 8,000.
A short ledger has few misses, so s starts from a prior of 0.1 (about ±20% of a month) that
counts as three misses and is outvoted as real ones arrive, and t is the Student-t quantile
for 3 + n degrees of freedom, which is wider when n is small.

**One function for the forecast and for its replay.** `forecastAt()` makes the forecast of
"the ledger as it ended there": with the months before, the bills that could be known then,
the misses measured by then, and "today" on the day of the last row there was. It is called
once for today and once for every replayed month, so the replay has no method of its own that
could drift from the real one. Three things follow, each with a test:

- On a ledger without a row every day, a replayed month in progress stands on the day of its
  last row, as the real page would have, not on the calendar day
  (`backtest: on a ledger without a row every day…`).
- A replayed range rests on the 24 forecasts before it, also when the ledger is longer than
  the replay. The engine therefore makes the forecasts of up to 48 months back, shows and
  scores the last 24, and reads the rows of 73 months at most: 48 back to the oldest of
  those forecasts and 24 more for its bills, with its six months of medians inside them
  (`backtest: on a ledger longer than the replay reaches…`).
- A two-months-ahead miss is not known until a month after the next forecast goes out, so it
  may not shape that forecast's range (the first replay written got this wrong).

What "equal" means exactly: a replayed forecast made after month M for a month k months later
is what the page shows for that month on any day on which M is its newest complete month. Two
exceptions are stated in the tests. The method can produce a number from three complete
months, and the replay scores it, but the page shows no forecast until there are four, so
that at least one month has been checked. And a replayed month whose window was mostly empty
has no forecast at all, as the page would have had none.

**Why this and not something cleverer.** I measured before choosing. `npm run bench:forecast`
simulates 1,800 households of nine kinds, cuts each ledger at a random day, and scores every
rule on the months that were held back *(the tables in this section that are not marked
otherwise are its output, seed 11)*:

| rule | all households | (median error) | the six everyday kinds | big shift, strong trend, strong season |
|---|---:|---:|---:|---:|
| the last complete month again | 17.9% | 11.6% | 17.8% | 18.0% |
| mean of the last 6 months | 16.5% | 11.9% | 14.3% | 20.1% |
| median of the last 3 months | 15.6% | 10.2% | 14.7% | 17.2% |
| median of the last 12 months | 17.5% | 10.6% | 13.0% | 24.8% |
| median of the last 6 months | 15.9% | 10.2% | 13.5% | 19.8% |
| **shipped: bills on their schedule + median of everything else, 6 months** | **14.6%** | **8.7%** | **12.9%** | **17.4%** |

(Total error ÷ total spending over 5,400 forecasts of the next three months.) The mean is
dragged by one-offs and the last month repeats them. A longer window is better while life
stays the same (12 months: 13.0%) and much worse when it does not (24.8%); six months is the
middle, and four of the six have to agree before the forecast moves. Taking the bills out
helps most in the first days of a month, when the question is whether the rent has arrived:

| the ledger stops on | forecasts | spent so far + median rest of the month | **shipped: + bills still due** |
|---|---:|---:|---:|
| day 1 to 3 | 133 | 13.4% | **10.8%** |
| day 4 to 7 | 191 | 12.2% | **10.3%** |
| day 8 to 15 | 365 | 9.9% | **9.6%** |
| day 16 on | 631 | 4.8% | **4.9%** |

**What each change was worth.** The forecast was built twice, separately, and this is the
first entry with the second one's better ideas carried into it one at a time. The same study
was run before and after each step, on the code of that step (rows one, three and four are
commits of this repository; row two and the three "without" rows were measured on working
copies and cannot be reproduced from a commit):

| step | next three months: error ÷ spending | (median error) | month in progress, by day: 1–3 / 4–7 / 8–15 / 16 on | 80% range held, next months: everyday / hard | month in progress: everyday / hard |
|---|---:|---:|---:|---:|---:|
| the first entry: regular charges + median, ranges as forecast × exp(∓t·s) | 15.1% | 9.8% | 11.2 / 11.3 / 10.1 / 4.9% | 83.5 / 79.4% | 82.5 / 81.1% |
| one function for forecast and replay, replay cut at the last row *(measured, not a commit)* | 15.1% | 9.8% | 11.2 / 11.3 / 10.1 / 4.9% | 83.4 / 79.4% | 84.7 / 82.2% |
| + the range on what is still to come, on square roots | 15.1% | 9.8% | 11.2 / 11.3 / 10.1 / 4.9% | 83.8 / 79.5% | 82.0 / 79.7% |
| + bills on a schedule: quarterly, yearly, stopped ones dropped (**shipped**) | 14.6% | 8.7% | 10.8 / 10.3 / 9.6 / 4.9% | 84.8 / 79.7% | 82.9 / 80.4% |
| shipped, without yearly bills | 15.0% | 9.3% | 11.1 / 11.0 / 9.8 / 4.9% | 83.6 / 79.4% | 82.4 / 80.0% |
| shipped, without quarterly bills | 14.8% | 9.2% | 10.9 / 10.6 / 9.9 / 4.9% | 84.8 / 79.9% | 82.7 / 79.5% |
| shipped, without dropping stopped bills | 14.6% | 8.8% | 10.8 / 10.3 / 9.6 / 4.9% | 84.9 / 80.0% | 82.5 / 80.8% |

With about 3,600 and 1,800 forecasts behind the two "next months" figures and about 880 and
440 behind the two "month in progress" ones, a difference under one point (two for the month
in progress) is noise. Read that way: the restructuring and the new range changed no point
forecast and no coverage beyond noise, and were made for correctness (the three tests above,
and the two below). Scheduling yearly and quarterly bills is the one change that made the
forecast better. Dropping stopped bills made no measurable difference here, where the
subscriptions that stop cost 3 to 60 a month; it is kept because a bill that is gone has no
business in a median of what is to come. Two honest caveats. The simulator's yearly and
quarterly bills come on a fixed day at a fixed price, which is the easy case for the rule.
And one thing did get worse: with better points the ranges asked for at 50% became too wide
(61% inside for everyday households, from 58%), see the last table.

The two fixes the range change was made for cannot show in a study of ordinary households,
so they are tests. A ledger cut on the 10th with 50,000 spent that day used to get a range
that reached 16,000 above what was spent, where 1,300 was right; now the range around what
is still to come is the same to the cent with and without the purchase
(`forecast: the range of a month in progress…`). A year in which
five months hold a salary and nothing else used to be forecast as 2,032 with a range up to
36,379, because an empty month was a miss by a factor of twenty; now the range ends below
twice the forecast and reaches down towards nothing, which has happened five times
(`forecast: months without spending…`).

Rejected, each after a one-off trial on the same kind of simulation (made on the first entry,
before the changes above; not reproducible from the repository):

- **Letting each ledger pick its own window** (3, 6 or 12 months, whichever its replay liked
  best). 15.2% against 15.8% for a fixed six: half a point, for a second mechanism and a
  replay that has to choose inside itself to stay honest.
- **A level-shift rule** (use three months when the last three all lie above or all below
  the three before). 15.4% against 15.8%, and worse on steady households, where it fires by
  chance one time in ten.
- **A trend or a season term.** Not built. A ledger holds one or two Decembers, and they are
  also where the one-offs are; a seasonal factor from two months is a guess the range would
  then be asked to hide. The cost of leaving it out is in the last column of the first table.
- **One spread for both sides of the range.** It missed 3% of the time below and 12% above:
  too wide where nothing happens and no wider where it matters. Two spreads, at the same
  width: 5% and 10%.
- **Reading the range straight off the sorted misses** once there are nine or more. Better
  balanced, but a fifth wider, and still no answer below nine misses, so it would have been
  a second mechanism beside the first.
- **Two charges as enough for a monthly bill** (the second entry's rule, so that a new rent
  counts a month sooner). Two purchases at one shop a month apart, 560 and 570, then became a
  bill of 570 in every month ahead, inside a narrow range. Three charges cost one month of
  waiting after a move; the new rent is in the median meanwhile.
- **The second entry's range**, a weighted mean and a Student-t interval over the spread of
  the last twelve months themselves. Simpler to state, but it gives a zero-width range to a
  ledger whose months are identical and has no way to say how the forecast has done.

**Does the range mean what it says?** On months that were held back:

| level asked for | households | next months: inside | below / above | month in progress: inside | below / above |
|---|---:|---:|---:|---:|---:|
| 50% | the six everyday kinds | 61.4% | 17.9% / 20.7% | 54.3% | 26.8% / 18.9% |
| 50% | big shift, strong trend, strong season | 55.1% | 20.9% / 24.0% | 51.4% | 27.6% / 20.9% |
| 80% | the six everyday kinds | 84.8% | 5.1% / 10.2% | 82.9% | 10.4% / 6.7% |
| 80% | big shift, strong trend, strong season | 79.7% | 7.9% / 12.4% | 80.4% | 10.9% / 8.7% |
| 95% | the six everyday kinds | 94.3% | 1.0% / 4.8% | 94.1% | 3.2% / 2.6% |
| 95% | big shift, strong trend, strong season | 91.4% | 3.3% / 5.3% | 94.2% | 3.1% / 2.7% |

At 80%, the level the page uses, the range holds a little more often than it claims for
everyday households and as often as it claims for the hard ones. It is too wide at 50% and a
little too narrow at 95%: real misses have heavier tails than the bell curve the t quantile
assumes, so the middle is over-covered and the far end under-covered. With 4 or 5 complete
months the 80% range of the next months held 86.9% of the time, with 6 to 11 months 83.3%,
with 12 or more 82.9% (month in progress: 80.4%, 84.6%, 81.6%). The prior's weight (3) was
chosen on this simulator by the first entry, and its size is that entry's 0.2 on the
logarithmic scale carried over as 0.1 on square roots; it was not tuned again. The unit tests
hold both to account on a different simulator (150 households) and on 60 of the sample
statements of `src/sample.js`: the 80% range must hold between 72% and 95% of the time there,
and the 50% and 95% ranges must be near their levels too (`tests/forecast.test.js`, "out of
sample"). None of that is a real bank statement; see the limits.

**The verdict on the card.** Under the months the card sums up the replay of the first
forecast shown, in money: how many landed inside, what the aim is (8 in 10), and the average
miss, for a month ahead beside that of "next month will cost what last month did", including
when that rule wins. That sentence is always on screen. The chart, the sentences about the
later months and the method are in one disclosure under it, open on a wide screen and closed
on a phone, where they are two screens long. When five or more
forecasts were replayed and so few landed inside that a range which really held 80% of the
time would do that badly less than one time in twenty, the card says in words, above the
tiles, that the ranges have not held and should be read as too narrow. The test is cautious
on purpose: in the study it fired for 22 of the 1,627 ledgers long enough to be judged, and
for 1 of the 180 whose spending had halved or doubled, because the replayed ranges widen as
the misses come in. It tells of a past the ranges failed on, not of a change that has just
happened.

**Options.** `horizon` is honoured from 1 to 24 months and `level` anywhere between 0 and 1.
A value outside that is not replaced by a default: the result is `insufficient` with a reason
that names the option, so that nobody is handed an 80% range who asked for another. The
function never throws.

**Cost.** It runs on every import that changes the ledger, in the worker (a category
correction keeps the forecast it has: section 12), so it reads only what the replay can reach
(the rows of the last 73 months at most, however long the ledger is), keeps a running total
per day of each month, and collects the charges of the few merchants that are ever a bill.
A miss is a fact about the past and is worked out once. Measured warm in Node 22 on a shared
two-core machine (three sittings of 7 runs each): about 1 ms at 100,000 rows, 4 to 5 ms at a
million rows over ten years with 500 merchants, 2 to 3 ms at 300,000 rows with 60,000
merchants; under load the million-row case took 10 to 20 ms. The first call in a fresh
process costs about 10 ms at 100,000 rows, before the loops are compiled. That is two to
four times what the first entry cost, the price of making 48 months of forecasts instead of
24 and of bills with a schedule.

## 12. Where does the time go?

Version 3 added three features to an engine that had been tuned for one job. Before changing
anything for speed I profiled five things a person does (`node --cpu-prof` on the engine at
100,000 and 1,000,000 generated rows; a request waterfall and a main-thread profile in
Chromium for the page), fixed what the profiles showed, largest first, and stopped when the
next fix would have bought under about 5%. The before and after figures, with the method and
the spread, are in [BENCH.md](../BENCH.md#measured-outside-this-script); every answer is
unchanged (the first version's oracle tests, the checksum and the forecast study are as they
were). The machine has two cores and was shared, so a single timing means little: versions
were run in turn, several rounds, and medians are quoted.

**First import.** At 1,000,000 rows (2.2 s) the time is spread thin:

| share of the import | stage |
|---:|---|
| 53% | parse: finding lines and cells, reading dates and amounts, building the description dictionary |
| 20% | dedupe: sorting the file's dictionary and its rows into canonical order, the two-pointer merge, the checksum |
| 16% | categorise: the merchant key and the word list, once per distinct description |
| 10% | aggregate: every sum, recurring charges, unusual charges and the forecast (the forecast: under 2%) |

Garbage collection is about 9%, spread over the stages. The largest single line is the
dictionary lookup of each row's description, about 15% of the import, and the copy that
detaches a new description from the file's text is another 8%. I measured a plain object and
a hash table of my own over the character codes in place of the `Map`: 518 and 507 ms against
515 ms for a million rows, so that is what touching 225,771 scattered strings costs and it
stays. Sorting the file's dictionary with the built-in string order instead of a
comparator, then mapping codes back, was 199 against 195 ms: no gain, not adopted. The
merchant key is the first version's function and is not mine to change. What did help the
import was in the last stage: see the correction below. Net: 2,414 to 2,192 ms at 1,000,000
rows and 250 to 233 ms at 100,000, which is also where version 2 stood (2,294 and 242).

**The same file again** cost half a first import (1,172 ms at 1,000,000 rows): the file was
recognised by its content and not parsed, but then merged row by row to find that every row
was a duplicate, and the batch and every result were built again from a ledger that had not
changed. Now a content that was merged before, and still reads as it did, only adds its
receipt; and whenever an import leaves no new row and no new description (that case, or an
export that lies wholly inside the ledger) the batch, what was learned, the forecast and every
other result stand. 77 ms, which is hashing 47.8 MB of text to recognise it. The test compares
the short way with one long call that takes no shortcut: receipts, rows with their lineage,
quarantine and results are equal.

**One category correction** (learning on, 50 corrections standing) took 251 ms at 1,000,000
rows, and 62% of that went into the baselines that unusual charges are measured against,
nearly all of it in two sorts per merchant and per category, for a median and a median
deviation. A median does not need a sort.
The baselines now select it (quickselect, falling back to a sort if the pivots go badly, so a
file built to defeat the pivot costs a sort and no more), which gives the same number. After
that, more than half of what remained was work no category can change: the headline sums, the daily
totals, the monthly footers, the forecast, which charges recur (a category only labels them)
and each merchant's own baseline. Those are kept with the batch's rows and used again; a new
import starts from nothing. 251 to 64 ms at 1,000,000 rows, 28 to 9 ms at 100,000. Most of
what is left (60%) is still the unusual charges: grouping the rows by category, the
categories' baselines, and the pass that compares every charge with its baseline.

**Unlocking a vault** at 1,000,000 rows is 2.8 s, and 2.5 s of it is the engine importing the
decrypted file with the corrections in place; the key takes 80 ms and decrypting and decoding
47.8 MB about 200 ms. There is one pass, not two: the second engine that replays a copy runs
when a vault is first made and when a snapshot is exported, to prove the stored bytes before
anyone relies on them, and that proof is the point of it. The unlock got faster only by what
the import got faster (3,183 to 2,833 ms).

**First paint of `?demo`.** With no network delay the numbers are on screen about 370 ms after
navigation. One load before the changes, traced request by request (530 ms that time, on a
busy machine): 40 ms for the HTML and the stylesheets; 130 ms for the page's 34 modules (five
levels of imports, each discovered only when the level above has arrived); 130 ms for the
worker to load the engine's 21 modules a second time; 45 ms for the engine's first import,
cold; 115 ms to draw the dashboard and fetch the first table rows; 30 ms to the second frame.
Of 700 ms profiled on the main thread, 294 were idle (waiting for modules and for the worker),
221 were the browser's own work (parsing, compiling, style, layout, paint) and 185 the page's
script, 50 of them drawing. So the page mostly waits. Two things were changed:

- The worker was created when the last page module had arrived, and the page then sat idle
  while it loaded. `src/prestart.js`, a two-line module ahead of `src/app.js`, starts it at
  once, and the client takes it together with anything it said in the meantime
  (`src/engine-worker.js`). With no network delay this is inside the noise of this machine
  (438 to 375 ms as the median of seven rounds, together with the next item); through an
  HTTP/2 server that answers 40 ms late, the numbers are on screen at 630 ms instead of 824.
- The charts asked for a month's name a few hundred times and built a new formatter each
  time: 24 of the 50 ms spent drawing. One formatter per locale now.

Not adopted: a `modulepreload` list (first paint later with no delay, and no gain on top of
the early worker with one); and nothing was done about the modules the worker fetches again,
because a server that lets them be cached, as GitHub Pages does, serves them from the cache
(50 requests instead of 64).

**What got slower than version 2, and stays so.** The page downloads 52 files and 228 kB
gzipped (50 and 204 when the times above were taken) where version 2's downloaded 36 and 139 kB. With corrections in place an import also
learns from them: about 8% on the import, and setting 50 corrections at once costs 60 ms at
100,000 rows where version 2 took 27. Without corrections nothing is learned and nothing is
paid.

## 13. What I decided not to build

- **A SQL console.** A blank prompt is a poor first screen, and a parser plus its error
  states is the largest bug surface on the list. The page shows the query behind each
  number instead (click any total).
- **Approximate quantile sketches.** Using a sketch for the anomaly baselines changed
  which charges were flagged, so it could not pass the oracle.
- **Budgets.** They are about what someone intends, not about the ledger. The forecast and the
  learning are here because each could come with its own evidence (sections 10 and 11).
- **Storing anything derived.** The vault (section 9) keeps the imported files and the
  settings; every number on the page, the forecast and every learned category included, is
  computed again from them.

## 14. How correctness is checked

The tests say what the code should do. This section is about how I know the tests would
notice if it stopped doing it, and what else is run against the code besides them. The scores
and counts come from commands in the repository: the long ones are also a workflow that is
started by hand (`.github/workflows/deep.yml`), the short ones run on every pull request. The
experiments with bugs planted by hand were done once, and are told as such.

**Mutation testing: do the tests notice a bug?** `npm run mutate` takes StrykerJS's standard
mutants (a flipped comparison, a condition forced true, an emptied string, a removed block)
for every file of `src/engine` and `src/vault`, draws a seeded sample in proportion to each
file's size, plants each mutant in a copy of the repository and runs the unit suites against
it. A mutant no test notices has survived.

| | sources | mutants | sampled | detected | score | 95% interval |
|---|---|---:|---:|---:|---:|---|
| version 2, as measured before this work | `src/engine` | 5,203 | 501 | 422 | 84.2% | 80.8–87.2% |
| version 3, first run, before any test was written for it | `src/engine`, `src/vault` | 7,668 | 505 | 414 | 82.0% | 78.4–85.1% |
| version 3 with tests written for it, the sample its survivors were read from | `src/engine`, `src/vault` | 8,093 | 504 | 455 | 90.3% | 87.4–92.6% |
| the same tree, **mutants nobody had looked at** | `src/engine`, `src/vault` | 8,093 | 133 | 120 | **90.2%** | 84.0–94.2% |
| after the last review round, **another fresh sample** | `src/engine`, `src/vault` | 8,456 | 75 | 64 | **85.3%** | 75.6–91.6% |

**The last two rows are the ones to believe.** The third is not an unbiased score: tests were
written for survivors of that very sample, which raises it by construction. The fourth is another
seed, fixed before the run, with the 13 mutants it shared with the third row left out (with them:
133 of 146). The fifth is a third seed, on the code as it was after three reviewers had changed it.
Each was given 20 minutes and no test was written from its survivors. Both intervals overlap that
of version 2, so they do not show that the tests got better; they say that between 8 and 9 of 10
small bugs are noticed, in nearly twice as much code.

The first three rows use seed 20261221, the others 7 and 8. A changed tree has other mutants, so
compare intervals, not decimals; they are Wilson intervals. The last three rows were run with
`--browser`: the half of `src/vault/store.js` that talks to IndexedDB cannot be reached under
Node, so a mutant there that survives gets the same suites inside Chrome, which is where CI
runs them too. That accounts for 5 detections in the third row (without them 89.3%) and 1 in
the fourth. The second row was run without it.

How the tests got there: each survivor in the engine was run against the original on one to
two thousand generated inputs, and those that changed an answer were pinned
(`tests/mutants.test.js`, `tests/vault.test.js`): 31 of version 2's 79, among them `"LIDL "`
and `"LIDL"` no longer one description, `15.00)` loaded as an amount and December refused in
a compact date, and then those of version 3. The engine was right in all of them and
unguarded.

49 mutants of the third row's sample survived. Reading them one by one showed that the
generated inputs had missed some: five more do change an answer (a tick under "Debit" read as
money in, for one). Those five have tests now, planted and seen to fail, and are still counted
as survivors above because the sample was not run again. The other 44, by my reading:

| | | |
|---:|---|---|
| 30 | same answer | a shortcut or an early exit removed, a loop one step past the end of a typed array, a filter that `billFrom()` repeats more strictly, an initial value replaced before anything reads it |
| 3 | cannot be reached by an import | what a row of exactly 0.00 would be filed as: such rows are quarantined |
| 5 | accepted, storage | the database's name, and the wording and paths of errors IndexedDB raises only when it is broken; `tests/browser.mjs` covers the name and a full disk against a real browser |
| 6 | accepted, small | which of two equal amounts is listed first, a verdict exactly on its threshold, notes in rare layouts of the debit and credit columns, the zero padding of a digest |

`npm run mutate -- --report` lists the survivors of a run. "Same answer" is a judgement from
reading, not a proof.

**Fuzzing: rules that must hold for any input.** `npm run fuzz` generates seeded cases and
checks each against rules, not against expected output: one file balances (read = loaded +
duplicates + quarantined), changes nothing when it is imported again, and reads a clean row
added at its end whatever stands before it; two files, and three files that lend each other
their date order and decimal mark, give one checksum and one dashboard in every import order,
in one call or several; a statement and its twin with white space round every cell are one
ledger; a file's bytes in UTF-8, UTF-16 and Windows-1252 are read back as the text that was
written, and damaged bytes never throw; a fuzzed ledger sealed in the vault, written as a
snapshot and opened again gives every file back byte for byte and replays to the ledger that
was saved, and one flipped bit anywhere is refused as a `VaultError`; after random
corrections, turns of the learning switch and repeated imports the engine equals a new
engine given everything from the start, nothing throws, and every forecast has
0 ≤ low ≤ point ≤ high.

| run | cases | rows read | rules broken | hangs |
|---|---:|---:|---:|---:|
| every pull request (`npm run fuzz`) | 2,000 | 30,550 | 0 | 0 |
| long, seed 20261221 (`-- --long`) | 20,000 | 1,872,130 | 0 | 0 |
| seed 7 (`-- --seed=7 --n=5000`) | 5,000 | 80,696 | 0 | 0 |

A fuzzer that finds nothing may be blind, so it was tried on bugs planted in a copy one at a
time, 400 cases each. The first version of the generators missed 6 of 13. They were extended
because of that (padded cells, a clean last row, shops with branches), and one planted edit
that changed nothing was replaced, so what follows shows what the fuzz can see now and is not
a blind test of it: 13 of 15 are found. The two missed are a record that fails to decrypt read
as empty (the size check behind it still refuses the file, so nothing wrong comes out) and a
wrong pivot year for two-digit years (the engine stays consistent with itself, and only a test
that knows the right year can object). A failure is cut down to the
smallest input that still breaks the same rule and written to `.fuzz/repros/` with the
command that runs it again.

Two bugs came out of writing it, both fixed and both among the 13. Trying real encodings by
hand, before the byte cases existed, showed that a Windows-1252 file was read as broken UTF-8
(Known limits has what remains). The padded-cell cases then found that a date with a no-break
space at its end was refused, while the same space round an amount was not.

**Shortcuts against no shortcuts.** The engine skips and reuses work (section 12), and the
danger of that is an old answer. `tests/patrol-engine.test.js` plays random sessions of imports
(new, known, overlapping, contradicting, broken and empty files), corrections, the learning
switch, the currency, resets and restores, and after every step compares everything the engine
can be asked with a new engine given the same files and settings, and its results with the first
version's functions. Every test run plays 60 sessions of 24 steps; 3,600 more were played by hand
and no answer was old. Of 15 bugs planted in the shortcuts it finds 10; the other 5 I read as
changing no answer. It also runs sessions through the page's client with the worker dying
at a random moment.

**Types, without a rewrite.** The data shapes are written down once as JSDoc types
(`src/engine/types.js`, `src/vault/types.js`: file result, ledger, receipt, batch, results,
footers, forecast result, run receipt, the store and the manifest) and
`npm run typecheck` runs `tsc --noEmit --checkJs` over the source as it is. Nothing is
compiled and those two files are never loaded. It is two passes:

| pass | covers | relaxed | why |
|---|---|---|---|
| `tsconfig.json` | `src/engine`, `src/vault`, the worker | `noImplicitAny`, `useUnknownInCatchVariables` | the public surface is annotated, not every inner parameter (553 reports in this pass, 1,197 in the other); a caught value is used as an `Error` |
| `tsconfig.page.json` | all of `src/` | the same, and `strictNullChecks` | the page reads elements that `index.html` always has; most of the 110 reports it would add ask for a guard that can never fire |

Both end with 0 errors. There is no `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`, and
three explicit `any`: `later()` in `src/engine/text.js`, for the fields of a file scan that
are set by the header row before anything reads them (each use says what guarantees the
order), and two values that arrive from outside and are checked at run time, the message
handed to `engine.handle` and the file handed to `readInput`. The first version's files are
frozen and cannot be annotated; the 12 reports the compiler makes about them (8 about one
variable that starts as `null`, 4 in the charts) are counted and not failed on.

Writing the types down found four mistakes, all fixed, the first three with a test: a file the vault
handed back returned another file's content after a later save had reordered the manifest
(and threw after `lock()`); locking during a save reported the file being saved as
unreadable; `push()` after `finish()` on a file parser threw a `TypeError`; and
`ledgerFromTransactions` built a receipt without three fields every other receipt has.

**Accessibility.** `npm run test:a11y` runs axe-core 4.14 against the real page at 390×844
and 1280×800, light and dark, in twelve states each: landing, the demo dashboard, the plan with a changed bill, a trace
sheet, the vault's dialog (form, refused form, choices), a kept ledger, the locked landing
page, learned categories and the sheet that explains one.

| | audits | elements in violation | left undecided by axe |
|---|---:|---:|---:|
| before | 40 | 114 | 72 |
| now | 40 | 0 | 0 |

Before: the currency select had no name on a phone, the dashboard had no `h1`, the run
strip's summary, the range's month labels and the forecast's columns had an `aria-label`
that replaced their visible text with other words, and the "learned" mark was 4.47:1. axe
cannot decide colour contrast where a background is a gradient or lies under another
element, which is most of the dashboard: 736 elements over the 40 audits. Those
are measured, not waved through: each is photographed with its text and with the text made
transparent, the computed text colour is laid over every pixel that was under it, and the
lowest ratio must reach AA. The lowest on the page is 4.78:1. To see that the
measurement can fail, the muted text colour was made lighter in a copy: 36 of the 120 checks
failed, 20 by axe's own rule and 16 by the pixel measurement. What this does not cover: nobody
has listened to the page with a screen reader, and keyboard order is checked by
`tests/browser.mjs` for the charts only.

## 15. Upstream: from a merchant to the company behind it

The card answers two questions: which companies on the Tokyo Stock Exchange did this money go to, and
what is known about them. The companies' figures come from [Tokyo Comps](../../tokyo-comps/),
which reads them from annual reports.

**How do the figures get here, if the page may not ask another site?** As a file in this repository.
`npm run sync:companies` checks the file Tokyo Comps publishes and copies it to `data/companies.json` with its
checksum; CI checks the copy again (`tools/snapshot-rules.mjs`). The page fetches it from its own site after
the first import and hands it to the engine. A visitor's merchants are compared with it in the tab. Nothing
about them goes out, and the browser test that fails on any request to another origin runs with the card open.

**How is a name matched?** Against a list written by hand (`src/engine/company-aliases.js`), once per distinct
description, on the statement's own words. A name has to stand on its own, the longest one wins, and names
known to be somebody else's are listed too. There is no similarity score between strings: 「ライオン」 is not
nearly 「イオン」, it is another company.

**What happens when a name is not certain?** It becomes a question. A bank's own line, a short or shared name,
a line that names two companies and a top-up of a travel card (what it is spent on is not seen) are shown under
"Is this the same company?" and are in no sum until somebody says yes. A wrong match that is counted is worse than
a right one that is asked about, because nobody looks for it. Every counted match shows the words it rests on,
and one menu changes or removes it. The names are those of shops in Japan, so in a ledger without a single line in Japanese nothing is counted by name alone:
a McDonald's in Madrid is not McDonald's Holdings Japan, and "Workman" may be a plumber. There every name that would have counted is a question. The corrections are kept where the category corrections are: in the vault when
there is one, otherwise in the browser's storage.

**What is an answer about?** The rows its line showed, and no others. It is kept under the merchant key, the company the name
pointed to and the name that was found, not under the merchant key alone. That key keeps Latin letters only, so every line with
"ATM" in it is the merchant "atm" and JR East and JR Central are both "jr": kept by merchant, "Yes" to a bank fee of ¥220 counted
every cash withdrawal for AEON, and "None of these" under JR East removed JR Central. An answer stored in that first form is dropped
when it is read, and its question is asked again: dropping costs one click, widening would put a wrong sum on the card.

**Why is the unmatched part in the headline?** "¥751,540 went to 13 companies" reads like all of it. The card
says next to it how much went elsewhere, and that some of that may only be names it does not know.

**Your next month at one company** is the forecast of section 11 on these payments alone: every other row counts
as zero, so a month without a visit is a zero and not a gap. That method was made for a whole household. On a
sparse series its median is often zero, so the card gives a range only where there was a payment in each of the
last six complete months, with its replay beside it, and otherwise says "too irregular to forecast". The rule was tested in the lab of Tokyo Comps
on simulated households (12,792 merchants of 600 households, one confirmation run): with a payment in all six months the
80% range held 87% of the time; with four or five, 72%, missing mostly the months in which nothing was bought; with two or
three, 62%. Four or five would just pass the 70% line, but real shopping is less tidy than the simulator, so the card
asks for six.

**The company's next year** is a range from Tokyo Comps, with the count of how often such ranges held
before. The card refuses the range when there is no such count, when fewer than 70% or more than 90%
held over all companies tested, and when the report on that year should be out by now (three months after the year has ended). A sector's own
count is printed beside it but does not decide, by a rule set before the test: a few dozen forecasts can look good or bad by
luck. So electronics, which held 47 of 49, still carries the sentence that the ranges ran somewhat too narrow, and the card says why. The other way round is said more plainly: where the sector's own printed count is itself under 70% (railways held 40 of 84), the range is still shown by that rule, and the card says that for this sector the ranges held far less often than intended, with both counts, instead of "somewhat too narrow". How it is made and
tested: [RESEARCH.md](../../tokyo-comps/docs/RESEARCH.md).

**What do the two forecasts have to do with each other?** One is made from your rows, the other from
annual reports, and neither is an input of the other. Whether a company's figures say anything about one person's spending, or the
spending about the shares, was not tested, because no data here could test it. So the card claims neither and says so. It uses one hue for all
companies and no colour that could be read as good or bad, and gives no advice.

**The Tokyo demo** (`src/demo-tokyo.js`) is one invented person's year in yen, at real shops. It brings its own currency
and category corrections, because the word list of the first version knows no Japanese. They apply while the demo is open;
the visitor's own come back with "New file", and nothing tried in the demo is remembered.

**Rejected.** Guessing with a similarity threshold (see above). Asking a company database on the internet (it would learn
where somebody shops). Share prices: the card is about spending, a price beside it would look like a hint, and the
quote feed does not allow passing its prices on. A chart of the two forecasts together: it would draw the arrow that
nobody tested.

## 16. The month in progress, day by day: studied, not shipped

**The answer first:** late in a month the figure the card shows is beaten by plain addition, so the planned view by day
was not built, and no number on the page changed. All of it is simulation: the households are made up by the project
that wrote the method, and no real statement was tested.

**The question.** The forecast card already says where a month in progress may end (section 11). On days 5, 10, 15, 20
and 25 of a month, does that figure beat the rules anyone could apply by hand, and does its range hold as often as it
says? The bar was written down before any run ([NOWCAST.md, Part H](../../tokyo-comps/docs/NOWCAST.md)). There were two
runs of 1,800 households from this project's own simulator; the second was made once, after everything was fixed. Had
the figure passed, the card would have gained a record by day. It passed on neither run.

**What held.** The figure missed far less than "last month's total" and than "spending so far × days in the month ÷ days
gone" on every day. Its 80% range held for 82 to 85% of everyday households' months and 76 to 82% of the hard ones',
inside the 75 to 90% asked for. The range narrowed from about 37% of a typical month on day 5 to 13% on day 25, as it
must: it is only about the days still to come.

**What failed.** Plain addition, "spent so far + what the rest of a month usually brings", was level with the figure from
mid-month and better late. The figure missed by 2.4% and 5.4% more on days 20 and 25 in the first run, 2.8% and 5.3% in
the second, where the limit set in advance was 2%.

**Why.** The engine counts the month from the last row in the file, not from the day the file was made, and in three to
four simulated households in ten the last row is before that day. A version that is told the day lost nothing to
addition, but was not enough better than the shipped figure to replace it (5% on one day of five; three were needed).
Giving the forecast the statement's date was put to the owner as a proposal, with these counts, and accepted: section 17.
The by-day view is still not built.

What the view would have looked like is kept as a prototype with made-up numbers (`tests/proto/month.html`), which no page
links to.

## 17. Which day is it?

The forecast of a month in progress has to know how far into the month it is. Until version 3.2 that was the day of
the last row, and section 16 shows what it cost. Now it is the day the statement was made, wherever something says so
(`src/engine/statement-day.js`).

**Where does an honest date come from?** Nothing in a CSV has to say. Every source can be wrong, each in its own way:

| source | how it goes wrong |
|---|---|
| a title line above the header, or a day in the file's name | the period asked for can end after the day it was asked |
| the file's own date | copying, unzipping and some phones replace it with a later day; a browser that does not know it answers "now" |
| the day it is opened here | an old file opened today |
| the ledger's last row | the quiet days after it are lost |

All but the last share one property: they are never *earlier* than the day the rows reach. So the earliest of them that is not
before the file's last row is the best of them. That one rule also reads a May statement downloaded in the middle of
June as ending in May, and a file named for the whole month but made on the 14th as made on the 14th. The day a file is
opened is only ever a limit, never an answer.

**When is it believed?** A day in a title line or in the name was put there by whoever made the export, and is taken up to a
month after the last row. The file's own date is taken only when the silence it implies is one this ledger has had before: no longer than its longest gap
between two rows in the last year (gaps over a month are holes between exports), and three days in any ledger. An old
export whose date was lost claims months of silence. It is not believed, the last row counts as it did before, and the
card asks, with the reason that fits the source. So the page never quietly takes today for the day of an old file; the worst it can do unasked is to count a
few quiet days too many, and the line under the forecast names the day, who said so, and the last row.

**Which file is asked?** Only those that reach the ledger's last row. An older or narrower export knows less than the ledger
does. Among those, the latest day counts, because the same export made again a week later shows that nothing happened until then. The
answer depends on the set of files and not on their order.

**What the person says goes first**, for as long as the ledger ends with the row it was said of. It is kept with the ledger (in the
vault or a snapshot, never in the browser's readable storage), and so are each file's date and the day it was first
opened, as calendar days and not as moments. A ledger opened weeks later or in another time zone is counted from the
day it was, and a file taken out of the vault, which the browser dates "now", is not mistaken for a new one. A ledger saved
before this existed has no days: its files say nothing, and the last row counts until somebody says otherwise. A manifest with days in it is
format 2, so that an older copy of the page, which would drop them at its next save, says that it is newer and
touches nothing.

**What changes with the day.** The month in progress, its range and its replay: each earlier month is now cut on the same day of the
month, where it used to be cut on its last row by then. Months ahead move only when the day completes a month or
begins one. Upstream's own forecasts are told the same day. Rows, sums, the checksum, recurring and unusual
charges do not know about it. Without a known day everything is as before, which the oracle shows: its first 42
cases are unchanged to the byte. 12 new ones were given a day, and so were 1,651 of 3,400 random ledgers; both
implementations agree on all of them.

**Did it help?** On the simulated households of section 16, measured again with the method as it ships
(`tokyo-comps/lab/household/statement_day.py`). Both seeds had been looked at before, so this describes the decision
and is no new evidence for it. Miss as a share of a typical month, everyday kinds, first seed (second seed):

| day | last row counts | the day is known | plain addition | 80% range held, day known: everyday | hard |
|---:|---:|---:|---:|---:|---:|
| 5 | 10.7% (10.8%) | 10.7% (10.9%) | 13.0% (13.0%) | 82.9% (83.6%) | 80.5% (78.7%) |
| 10 | 8.4% (8.9%) | 8.1% (8.7%) | 8.4% (9.0%) | 85.8% (83.9%) | 81.0% (77.3%) |
| 15 | 7.3% (7.4%) | 7.2% (7.3%) | 7.3% (7.3%) | 84.7% (83.2%) | 81.2% (77.3%) |
| 20 | 6.1% (5.8%) | 6.0% (5.6%) | 6.0% (5.6%) | 82.5% (84.0%) | 78.5% (79.3%) |
| 25 | 4.2% (4.2%) | 3.9% (3.9%) | 3.9% (4.0%) | 83.4% (82.9%) | 82.0% (79.0%) |

The loss to plain addition late in the month is gone. The gain is small, and it is not a skill beyond addition.

**Not built.** A date read out of the rows ("statement balance", pending rows): banks word those too differently. A question
at every import: most files say enough, and a question nobody needs teaches people to click it away.

## 18. Plan ahead: why paths?

"What will next month cost?" has an answer in section 11: a number and a range. "How likely is it that I stay under 12,000
until December?" has not, because ranges of single months do not add up: three months that are each likely to stay under 2,000
are not likely to stay under 6,000 by the same measure, and a yearly bill in November belongs to one of them. Paths add up.
So the Plan ahead card draws 1,000 possible futures, day by day, and counts (`src/engine/plan.js`).

**What is a future made of?** Three things that behave differently, each from the person's own rows.

- *Bills* come on days they have come on before, at their latest price. A price changes about as often as this ledger's prices have
  changed; one that has moved the same way nearly every time, by at most 6%, goes on creeping. The rules for what is a bill are those of
  section 11, and one more: a merchant that charged once in each of the last four months, always within the same week, is a bill
  at any amount (electricity), and draws from its last six.
- *Everyday spending* is drawn two weeks at a time from the last 52 weeks and laid on the same weekdays, so that a busy
  fortnight stays one. Drawing single days would average busy and quiet stretches away and make the fan too narrow.
- *Irregular amounts* (above 8% of a typical month and four usual rows) come at the rate they came at, in sizes like those that came.
  The rate itself is uncertain, most of all when few were seen, and each future draws its own.

**Where does everyday spending stand today?** The answer decides most of a fan's width. The level is estimated on periods of 28 days counted back from
today: four of each weekday in every one, and no half month at the end. It is a local level with a slope, on logarithms, by the
Kalman filter, for five amounts of wandering that are weighed by how well they explain the rows; every future draws its own
level, slope, wandering and noise from what is known. A test works the same answer out the long way round, as one big
normal distribution. Old weeks are divided by the level of their own time, so a week from before a pay rise is not laid on today
at its old size.

**And seasons?** Section 11 rejected them, because a ledger holds one or two Decembers. Here a calendar month gets a factor only
when it was seen in two years and lay on the same side of the level in both, pulled towards none by how noisy the ledger is.
Until then it makes the futures less certain of that month and moves nothing.

**What if?** Each part of a future draws from a random stream of its own, seeded by the ledger's checksum, the future's number and,
for a bill, its merchant. So cancelling one bill leaves every other number in all 1,000 futures where it was. The difference is computed future by
future, and its range is how much that bill itself is uncertain (its price can change). Two independent simulations would have differed
by chance by more than a subscription costs. A test takes 50 futures apart day by day to see that only that bill moved.
The same ledger gives the same futures again, in any import order. (Two browsers can differ in the last digits, because their logarithms do.)

**Does it hold?** It was tested before it was shown, against a bar signed before the confirmation run:
[PLAN-AHEAD.md](PLAN-AHEAD.md). Six months ahead passed, eleven did not, so the card stops at six and says so. Beside every fan stands the
record of the same function on the person's own earlier months, with counts, and with the remark that such plans overlap. When fewer than 6 in
10 of five or more earlier plans held, a caution stands right under the chance, with the count and which way they missed. A fan that
is right gets it by chance too, in 6 to 15 cases of 100, so it says "may". The seven futures in the picture are
chosen evenly by where they end; the first seven of a thousand once all lay in one half of the fan.

**What it costs.** Nothing on an import: the page asks for a plan when the dashboard is drawn, and for its record after that. On two years of an ordinary
account, 1,000 futures take about 45 ms on the two shared cores this was built on, and 0.2 to 0.35 s with the processor slowed down four to six
times, which is the nearest thing to a phone here; the record takes 0.15 s, and 0.6 to 1 s slowed down. In the worker, so the page does not wait. A phone has not been measured. Typing an
amount costs nothing: the totals of all futures are on the page and are counted there.

**Rejected.** *Simulating month totals* from the misses of section 11: it cannot place a bill, nor follow a cancelled one. *A trend for everything*: a slope
has to earn its place against a prior of none, and fades. *Bills that end by chance*, and new ones that begin: the two nearly cancel, both are small, and the
person knows better. *Colours for "safe" and "over"*: how much somebody spends is not for this page to judge, so there is one hue, and lines. *Keeping the
amount somebody typed*: it is nobody's business, also not the browser's; it goes with the tab.

## Known limits

Upstream:

- The list of names is written from memory of how statements look; no real Japanese statement was available. On 103 lines its
  author wrote after the rules were frozen, 58 of 66 that name a listed company were counted right, 6 were missed and 2 were
  counted wrongly. That measures the rules, not real statements. A shop that is missing from it is in "the other part" without a word. Franchise shops count for the brand's company, although part
  of the money stays with the shop's owner.
- One merchant key can cover two companies: Japanese text is not part of the key when Latin letters stand beside it
  (「JR東日本 …」 and 「JR西日本 …」 both have the key "jr"). They are matched apart and answered apart. A line in which no
  name was found cannot be given a company by hand.
- The figures are as old as the last copy of the file. The card shows the newest filing date in it.

Reading files:

- Supported input is a CSV (comma, semicolon, tab or pipe) with a header row that names a
  date, a description and an amount (or debit and credit) column in English or Spanish; the
  plain German and French exports are also in the tests. Up to nine lines of title text above
  the header are skipped and the receipt says so. Other languages and files with no header
  row are refused with the headers that were found.
- A file's bytes are read as UTF-8; as UTF-16, by its byte order mark, or without one when
  nearly every second byte is zero, which text that is mostly Japanese is not; and when they
  are not valid UTF-8, as Shift-JIS if they form runs of Japanese characters in it, otherwise
  as Windows-1252 (`src/engine/decode.js`). Windows-1252 is a guess that is right for Western
  European banks: a Central European, Greek or Cyrillic single-byte export, EUC-JP, or Shift-JIS
  with nothing but half-width katakana or words of one or two characters shows wrong letters in
  its descriptions (its dates and amounts still load), and a header in such letters is not found.
  The receipt says when the encoding was guessed, and that the guess looks wrong when the file
  holds four letters in a row beyond ASCII or a byte Windows-1252 does not have; most Polish or
  Czech files have neither. A Windows-1252 file whose only non-ASCII bytes happen to form valid
  UTF-8 (`Ã©` written on purpose) is read as UTF-8. Japanese header names are not known, so a
  Shift-JIS export needs its three columns named in English.
- Which column is which is decided from the header row alone, so a constant `Description`
  beside a varying `Memo` stays the description, and a file whose `Merchant Name` is filled on
  card rows only shows the merchant name on those rows and the `Transaction Details` text on
  the others. Looking at the rows would let two slices of one export choose differently.
- When a file has two amount columns, the one named for the account's currency (`Billing
  Amount`, `Amount (USD)`, a plain `Amount`) is read and the receipt says how many rows of the
  other column differ; if the names do not tell them apart the leftmost is read.
- An ambiguous file that is the only thing imported so far is read with the default
  (day/month/year; `1,234` as 1234) and flagged on its receipt. Its numbers change if a later
  file proves the other reading; the page then says which file was read again. A month/day
  export with no day above 12, imported alone, cannot be told from a day/month one.
- When decided files disagree (a month-first export from one bank, a day-first one from
  another, same header row), an undecided file falls back to the default, so importing the
  second bank can move rows of an earlier file to other months. The receipt and the notice
  line say so; nothing picks the "closer" lender.
- A two-digit date such as `26/01/05` is read year-first only when a row of the file is a
  real date that way alone; otherwise the file is read by what its dates look like, is not
  marked decided, lends its order to no other file, and its receipt says what was assumed. One
  row dated years ahead (`15/01/28` in 2026) no longer turns a day/month file year-first: where
  the years take fewer values than the days and most dates read with the year last, that row
  is quarantined instead. A file too small to show that picture (`15/01/26` and `15/01/28`
  alone) is still read year-first.
- A two-digit year that would fall more than a year ahead, or before 1970, is quarantined as
  `bad_date` instead of being read as 19xx.
- Card statements. A statement that writes charges without a minus sign is read as one only
  when the file shows it (section 6). What stays out of reach: a file where every amount is
  unsigned and no line is a "payment, thank you" loads its charges as money in, with a receipt
  note when the file has five or more rows (`no row…` or `only N of M rows of this file were read as money out`); a file that is
  only assumed to be a card statement lends that to no other file, so a slice of it without a
  payment line is read as written; a slice that holds mostly refunds does not borrow the card
  reading either, because a file borrows it only when at most half of its amounts carry a
  minus that no word explains (otherwise a current account sharing the header row would be
  turned upside down). `Sale` counts as a charge, so a seller's export with unsigned sales is
  read as a card statement; the receipt says so. A "payment … thank you" or "pago … gracias"
  line with a minus proves a card statement only where the amounts without a minus are at least
  as many as those with a minus that nothing explains, because people write those words on
  transfers; a current account of three or four rows can still meet that and be read upside
  down, with the receipt saying why. And an account that only receives money (no minus
  anywhere) with a few "payment received" lines is assumed to be a card statement: its income
  loads as spending, and the receipt says "assumed".
- Debit and credit columns whose credit cells are written with a minus (Citi's card export
  writes payments that way) load those rows as money out, with a receipt note; nothing in one
  row tells that convention from a reversed credit.
- A `Type` column signs the amounts only when its words are known (debit/credit). A row it
  calls a debit is money out however it is signed; a slice of a typed export that has no
  debit row, imported alone, is read as written and corrected once a file with the same
  header settles the rule.
- An amount written with both parentheses and a minus sign, such as `(-5.00)`, is quarantined
  as `bad_amount`, because exports disagree on whether it means minus five or plus five.
  Letters next to an amount load only if they are `DR`, `CR` or a known currency code or
  abbreviation; anything else (`4.50 OUT`, `4.50 DEB`) is quarantined.
- A row with both its debit and its credit cell filled with a non-zero amount is quarantined
  as `bad_amount`: it may be a totals line or a reversal, and the difference of the two cells
  (what the first version loads) is neither.
- A `Status`, `State` or `Estado` column is read for two things only. Rows marked declined,
  reverted, failed, cancelled, rejected or voided are quarantined as `not_completed`. Rows
  marked pending are loaded and counted on the receipt; if the bank later posts one with
  another date or amount, both copies stay.
- Identical rows on the same day from two different accounts (same date, description and
  amount in two files) are merged as duplicates, because a row's identity is its day,
  description and amount and nothing says which account a file belongs to; the receipt counts
  them as duplicates.
- A stray opening quote later answered by a stray closing quote exactly at a cell boundary
  cannot be told apart from a legal multi-line cell.
- Dates before 1900 or after 2199 and amounts above 100,000,000,000.00 are refused.

Size and memory:

- The page reads each file as one string (the parser can take chunks; the app does not use
  that yet).
- The engine keeps the parsed rows of every distinct file so it can read them again.
  Importing the same content again adds a receipt and no second copy. Descriptions are copied
  out of the file's text, so a decided file does not keep that text alive; an undecided file
  keeps its scan, which holds the text. Measured in Node 22 on 100,000 rows of 40 characters:
  53 bytes a row with 500 distinct descriptions and about 120 when every description is
  distinct; 164 and 241 for the same files while undecided (also in the header comment of
  `src/engine/engine.js`).
- Importing many undecided files one call at a time is quadratic in the number of files; one
  call with all the files is the fast way.

Privacy, and how it is enforced:

- A content-security policy in `index.html` stops the page from connecting to any other
  origin. The engine's worker is outside a `<meta>` policy, and GitHub Pages cannot send the
  header that would cover it, so the worker is held to the claim by a test instead:
  `tests/browser.mjs` loads the demo in headless Chrome and fails on any request to another
  origin from the page or a worker.
- What is stored is tested the same way, not promised. The test dumps everything the origin
  holds (every IndexedDB database, object store, key and value, `localStorage`,
  `sessionStorage`, cookies) and searches it, as UTF-8 and as UTF-16, for every cell of the
  demo files of five characters or more, the file names and a corrected merchant. With the
  vault off it must hold the category corrections, the display currency and the learning
  switch (the test turns it off, the one position that is stored) and nothing else, zero
  bytes of other storage. With the vault on, `localStorage` must be empty and nothing may be
  readable. After "Turn off and erase" nothing may be left at all, the switch included. The
  search is shown to work first: it has to find the corrected merchant while that is still
  in `localStorage`. Section 9 says what the vault protects against and what it does not.
- The strip's reason sentences come from the engine's module, so the page loads
  `src/engine/ingest.js` and the reader modules it imports on the main thread as well; the
  engine still runs in the worker.

The vault and the snapshot (section 9):

- **No recovery, no hint, no reset.** Stated before the user commits; repeated here.
- **Sizes are visible** (section 9), and so is the fact that a vault exists.
- **Changing the passphrase does not change the data key.** It locks the same key under the
  new passphrase. Someone who copied the stored bytes before the change and knows the old
  passphrase can open that copy, and has the key to anything saved later. The old header can
  also outlast the change on the disk itself: it was still in the profile's files afterwards in
  Chromium and in Firefox (not in WebKit). After a passphrase
  that may have leaked, the answer is "Turn off and erase" and then "Keep on this device"
  again, which makes a new key for everything saved from then on.
- **The passphrase is an ordinary string while it is typed.** The fields are emptied and
  removed when the dialog closes, but JavaScript cannot wipe a string from memory.
- **Erase asks the browser to delete.** The object store is cleared and the database deleted,
  and the test finds no database, no key and no item afterwards. When the bytes are physically
  overwritten on the disk is up to the browser and the drive. In Chromium 158 the encrypted
  records and the wrapped key were still in the profile's files after an erase and after the
  browser was closed, so the passphrase would still open them for someone who has the disk; in
  Firefox 155 and WebKit 26.6 the same search found nothing. The question before an erase says so. What was ever written was
  ciphertext.
- **A restore can differ from what was saved, and then says so.** The engine reads two-digit
  years against the current year, so a file with such dates can be read differently in a
  later year; a newer version of Spendscape may read a file differently on purpose. The page
  shows the ledger as it reads now, with an error line giving both checksums. The files
  themselves are intact in that case (they decrypted and authenticated). The saved checksum
  is replaced at the next save.
- **Only the first save and every export are proven by a replay.** A file added while the
  vault is on is read for the vault a moment after the engine read it and is not replayed
  again until the next unlock, which does compare.
- **A file that failed to import is not kept**, so a ledger restored from a mixed import
  shows no receipt row for it.
- **After a restore the tab holds the decrypted files in memory** (as `Blob`s, which the
  engine's replay log also references), where a fresh import holds handles to files on disk.
  A browser may move large blobs to a temporary file of its own.
- **Opening a snapshot replaces the open ledger**, and what the vault keeps if it is
  unlocked; it is not merged in. "New file" with the vault unlocked deletes the kept files,
  after asking.
- **One vault per browser profile and site.** No sync between devices; the snapshot file is
  how a ledger moves.
- **Password managers** may offer to remember the passphrase, because the fields say what
  they are (`new-password`, `current-password`). That stores it in the password manager,
  which is the user's decision to make.
- **Not run on a phone or in Safari itself**, like the rest of the page (under "The page").

Plan ahead:

- No change of life is seen coming. On simulated households whose life changed in the months ahead the likely range held about half the time, and one time in
  five where all spending halved or doubled.
- It takes four complete months without a gap of more than 31 days, and reads nothing from before such a gap. When the
  statement is said to be made more than 31 days after its last row there is no plan either. Between four and
  eleven months, yearly bills and seasons are unknown to it.
- A bill it does not recognise (a changing name, a payment by the 31st that slips to the 1st) is everyday or irregular spending: its sum is about right, its day is not.
- A bill goes on until it has missed a month. New subscriptions, and a price rise somebody has read about, are not in it: "What if" is for the second.
- "What if" offers bills of steady price only, one at a time, from the next charge on.
- Income is no part of it: it says what may be spent, not what will be left.
- The chance is a count of simulated futures. On simulated households it was right on average; for one person it is as good as the record under it, which is a dozen
  or two overlapping plans.

The forecast:

- No trend and no season. A December is forecast like any other month, and a household whose
  spending grows a few percent every month is forecast low (section 11, last column of the
  first table). The range widens after such months; it does not see them coming.
- A bill is found by calendar month and by merchant name. One that is paid on the 31st and
  then on the 1st has a month with none and a month with two: it counts as stopped, then as
  no bill at all, until it has again come three times in a row a month apart, and is forecast
  with everything else by its median meanwhile. A bill whose price moves by more than 25%
  between three charges (an electricity bill in winter) is not a bill either, and one whose
  merchant text changes from month to month is not recognised as one merchant.
- A new monthly or quarterly bill counts from its third charge, so a new rent is in the
  median, not on the schedule, for its first two months. A yearly bill counts from its second
  charge, and only if the two are twelve calendar months apart and within 10%: an insurance
  that rose by 15% arrives as a surprise above the forecast. Two purchases at one merchant a
  year apart at nearly the same price, with nothing in between, are taken for a yearly bill.
- The months ahead are forecast from complete months. A price that changes in the month in
  progress, or a stopped bill that comes back in it, moves them only once that month is
  complete; until then the trace of each forecast names the newer charge.
- A bill that is more than three days later than it has been is not expected any more in the
  month in progress. If it does arrive, the month ends above its forecast by that charge.
- A month with no rows is treated as not exported, not as a month of zero spending. A month
  counts as complete when the ledger has rows in its first three days (or in the month
  before) and in its last three (or in the month after); a hole inside a month between two
  exports cannot be seen and makes that month look cheap.
- The day a statement was made is known only where a title line, the file's name, the file's own date or the
  person says it (section 17); otherwise the last row counts, and an export made on the 20th whose last row is
  from the 17th is forecast as of the 17th. A file copied within a few days of its last row is taken to be
  as young as the copy. Banks post card payments days late: on the day of an export the last two or three days
  may still be incomplete, and count as quiet. Several accounts in one ledger share one day.
- Recurring charges, "next expected" and the insights still count from the last row.
- The replay is what the page would have shown from the rows this ledger has now. Rows that
  a later export added to an old month were not on the page then.
- The range assumes the months ahead resemble the months replayed. After a change of life
  (a move, a new job) it is too narrow until four of the last six months have seen the
  change: on simulated households whose spending halves or doubles for good, the 80% range
  of the next months held 66% of the time. The card's warning does not catch this: it speaks
  of a past the ranges failed on, and fired for 1 of those 180 households.
- With 4 or 5 complete months the range is mostly the starting assumption of about ±20% of a
  month, which comes from simulated households and not from real statements. The card says
  so while fewer than six forecasts have been replayed.
- The level is honoured best at 80%. Asked for 50%, the range held 51 to 61% of the time;
  asked for 95%, 91 to 94%. `horizon` can be raised to 24, but the starting assumption does
  not widen with distance, and a forecast a year ahead has few replays of that distance, or
  none, behind its range.
- Every number of the study comes from households simulated for this project, beside the
  method they test. No real bank statement has been forecast and scored.
- Refunds count as income (as everywhere on the page), so a month with a large refund is not
  forecast lower. Category corrections do not change the forecast: it reads merchants and
  amounts, not categories.
- The forecast is worked out again on every import that changes the ledger and on every
  unlock; it is never stored, in the vault, in a snapshot or anywhere else. (While the rows
  stand, the engine keeps it in memory with the other answers that read no category.)

Learning from corrections (section 10):

- **Trades, from few examples.** `PELUQUERIA ANA` and `PELUQUERIA LOPEZ` share one word of two,
  and so do `PELUQUERIA ANA` and `MODAS ANA`. One correction cannot tell which word mattered. It
  takes at least four that agree, and more the commoner the word is in the ledger: nine where ten
  hairdressers stand among 1,000 other names, and among 200 not even nine are enough.
- **One correction is enough only where the rest of the name is a listed town.** `GOIKO MADRID`
  files `GOIKO VIGO`; it does not file `GOIKO LEWES`, because `LEWES` could be part of a name. It
  takes a few corrections of the same brand to get past that.
- **Names that say nothing**, synonyms, and other languages' words for the same trade. `BAKERY`
  teaches nothing about `PANADERIA`, nor `OPTICA` about `OPTICAS`.
- **Words, not amounts or dates.** That a charge is monthly, or exactly 9.99, is not used.
- **Languages written without spaces** are compared as whole runs of characters.
- Correcting one row still corrects its merchant key, and the first version's key gives every
  `PAYPAL *` merchant whose name is one word the same key, `paypal`. Such a correction applies to
  all of them, as it did before; it teaches little to others, because its words are shared out.
- A guess can change when files are added: words become rarer or more common, and a merchant
  close to the threshold can cross it. It depends on the set of files, never on their order.
- "Export CSV" writes a learned category like any other, without the mark.
- The switch is kept like the corrections and the currency (section 9). While a vault is locked
  it cannot be read, so a tab that imports without unlocking starts with learning on, as it
  starts with the default currency. The checksum covers rows, not categories: it is the same in
  both positions of the switch.
- The benchmark is made of invented names. How much it helps on a real statement depends on how
  many of its merchants are chains the list does not know, and I have not measured that.

The page:

- The `file:line` shown for a row that is in two overlapping files is the one from whichever
  file was imported first; the checksum and every total do not depend on that.
- The exported CSV puts a `'` before `= + - @` where a text cell starts with one, or has one
  right after a semicolon, a tab or a line break (where a spreadsheet set to another separator
  would start a cell), so that nothing in a description runs as a formula; such a row no longer
  matches its bank original on re-import.
- Refunds count as income. The currency selector relabels amounts; it does not convert, so a
  yen figure is printed with the cents of the file.
- Amounts on the page are printed to the cent. The insight sentences are worded by the engine
  like the first version's and round from 1,000 up ("€12,816 per year" beside €12,815.52).
- The re-read notice names the new reading for a date order or a decimal mark; after a change
  of sign rule it names the file only.
- A file that fails on its own on an open dashboard gets a notice and no receipt row; the same
  file in a mixed import gets both.
- A description that contains a right-to-left override character is shown as the browser
  renders it, inside its own cell.
- The transactions search matches descriptions only, not dates or amounts.
- The calendar draws the last 20 years and says so; the totals and the other charts cover the
  whole ledger. A newest row dated after tomorrow is named in a notice after the import, because
  "stopped", "next expected" and the forecast count from the newest row.
- On paper the page prints in its light colours, with the rows the table is showing.
- A long import shows "Reading N files…" and no progress bar.
- Browsers: the page was run in Chromium 158.0.8127.107, Firefox 155.0 and WebKit 26.6 (Playwright
  1.63.0, Linux). WebKit there is Safari's engine, not Safari itself: Safari on macOS and iOS is
  untested. The install-free test (`tests/browser.mjs`) runs in Chrome; `tests/xbrowser.mjs` and
  `tests/patrol-vault.mjs` cover the other engines with Playwright, which CI installs for that one
  job and the project does not depend on.
- GitHub Pages publishes `main` whatever CI says: the tests gate the pull request, not the
  deploy.
