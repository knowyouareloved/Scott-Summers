# Design notes

Why Spendscape's engine looks the way it does. Each section is a question, what I chose,
what I rejected, and the evidence. Numbers marked *(BENCH.md)* are produced by
`npm run bench`, the tables in section 11 by `npm run bench:forecast`; the rest are one-off
measurements made while designing.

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

At a million rows the whole pipeline takes about 2.3 seconds (parse 1,250 ms, merge 447 ms,
categorise 347 ms, aggregates and detection 292 ms; BENCH.md), which would freeze the page, so
all of it runs in one worker. A pool would not help: the aggregate stage is the smallest of
the four, splitting it was slower in a one-off trial because the columns have to be copied,
and GitHub Pages cannot send the COOP/COEP headers that SharedArrayBuffer needs. The worker
is a ~25-line shell around `engine.handle`; if it cannot start, the client runs the same
engine in-process and replays what it has seen (`?engine=sync` forces that path, and the
browser test runs both).

## 8. Why monthly footers, and why no "pruning" claim?

Each month keeps a small rollup (rows, spend, per-day totals, min/max charge). The Range
chart is drawn from those footers and reads zero rows, and a test checks footer = scan
for every month. I do not claim footers make filters faster: for "one month" the
stored partition offsets (or a binary search for a single day) already give the exact row
range. Footers earn their place on the opposite query, every month by every day.

## 9. Keeping the ledger between visits: the vault and the snapshot file

Until this version the ledger died with the tab, and this section argued for that: a stored
ledger cannot be unit-tested in Node, and a persisted format on a site that deploys `main`
as-is is a migration obligation from the first visitor on. Both objections were to storing
*the ledger*. What is stored now is not the ledger.

**The sources are stored, not the answers.** The engine is deterministic: the same set of
files gives the same rows in the same order with the same checksum, in any import order
(section 4). So the files are the ledger. "Keep on this device" saves each imported file's
bytes and the small settings (category corrections, display currency), encrypted. Opening it
hands the files back to the engine, which builds the ledger again, and the page compares what
the engine arrives at with what was written down inside the encrypted part when it was saved:
row count, content checksum and the receipt totals (rows read = loaded + duplicates +
quarantined; the checksum covers loaded rows only, the totals cover the rest). If they are
equal the page says so with the checksum. If they are not, it says that, as an error, with
both sets of numbers.

That removes both objections. There is no stored column format to migrate: a new engine
version reads the same files. If it reads them *differently*, that is exactly what the
comparison reports, instead of old numbers being shown as if they were current. And all of it
is tested in Node: the container, the storage logic against an in-memory store, and the round
trip through the engine (`tests/vault.test.js`, 44 tests; the same suite runs in each browser,
where the storage contract is also run against real IndexedDB).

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
{ "format": 1, "savedAt": "2026-12-21T10:00:00.000Z",
  "ledger":   { "rows": 379, "checksum": "e9f65cda973fc88d",
                "totals": { "rowsRead": 460, "loaded": 379, "duplicates": 68, "quarantined": 13 } },
  "settings": { "currency": "EUR", "overrides": { "merchant key": "Category" } },
  "contents": [ { "digest": "…64 hex…", "bytes": 6397, "records": [218005461596232] } ],
  "imports":  [ { "name": "statement.csv", "content": 0 } ] }
```

`contents` has one entry per distinct file content: its size, the ids of its records in
order (each holds at most 1 MiB of the file), and a digest, which is the SHA-256 of the
SHA-256 digests of its chunks. `imports` is the list of files in import order, each pointing
at a content, so a file imported twice or under two names is stored once and the receipt
still shows every import. Because the manifest is authenticated and names every record by id
and in order, nothing else has to be: dropping, adding, repeating or reordering records is
detected against it.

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
  intact, and its orphaned records are deleted at the next unlock. A full disk is that case:
  the page says the change was not saved and offers to try again, and the vault still opens
  to the last save (tested in Chrome with the origin's quota set to 600 kB).
- **Two tabs.** Every commit first checks that the tag in storage is the one this tab last
  saw. A tab that finds another tag stops saving and says the ledger was changed in another
  tab; it overwrites nothing, and a reload opens what the other tab saved. Tabs also tell
  each other through a `BroadcastChannel` (a message inside the browser, not a request), so
  the second tab usually knows before it tries. I did not merge the two tabs' work: imports
  would commute, but corrections and "New file" do not, and a wrong merge of someone's
  finances is worse than a refused save.
- **Settings move into the vault.** Corrections are merchant names; they are personal data
  too. While a vault exists the two `localStorage` items are removed and nothing is written
  there, whether the vault is unlocked (they are saved inside it) or locked (a tab used
  without unlocking saves nothing at all). After "Turn off and erase" they are not written
  back; the next correction is stored the old way.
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

### Known limits of the vault and the snapshot

- **No recovery, no hint, no reset.** Stated before the user commits; repeated here.
- **Sizes are visible** (above), and so is the fact that a vault exists.
- **Changing the passphrase does not change the data key.** It locks the same key under the
  new passphrase. Someone who copied the stored bytes before the change and knows the old
  passphrase can open that copy, and has the key to anything saved later. After a passphrase
  that may have leaked, the answer is "Turn off and erase" and then "Keep on this device"
  again, which makes a new key.
- **The passphrase is an ordinary string while it is typed.** The fields are emptied and
  removed when the dialog closes, but JavaScript cannot wipe a string from memory.
- **Erase asks the browser to delete.** The object store is cleared and the database deleted,
  and the test finds no database, no key and no item afterwards. When the bytes are physically
  overwritten on the disk is up to the browser and the drive. What was ever written was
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
- **Not run on a phone or in Safari itself**, like the rest of the page (below).

## 10. What I decided not to build

- **A SQL console.** A blank prompt is a poor first screen, and a parser plus its error
  states is the largest bug surface on the list. The page shows the query behind each
  number instead (click any total).
- **Approximate quantile sketches.** Using a sketch for the anomaly baselines changed
  which charges were flagged, so it could not pass the oracle.
- **Budgets, an ML categoriser.** Neither is about the ledger. A forecast was on this list
  until it could come with its own evidence (section 11).

## 11. How is spending forecast, and why so simply?

The page says where the current month's spending will end and what each of the next three
months will cost, each as a range that should hold 8 times in 10, and next to it how the same
method did when it was replayed on this ledger's own past. A forecast without that replay
would be decoration, so a ledger too short to be replayed gets a sentence instead of a chart.

**The method** (`src/engine/forecast.js`). A regular charge is a merchant that charged exactly
once in each of the last three complete months, for amounts within 25% of each other: rent, a
phone contract, a subscription. A month ahead is forecast as the regular charges at their
latest amount plus the median, over the last six complete months, of everything else. The
month in progress is what is spent so far, plus the regular charges that have not arrived
yet, plus the median of what those six months spent after the same day of the month. The
forecast is flat: all three months ahead get the same number.

**The range.** The method is replayed month by month over up to two years of the ledger; each
replayed forecast leaves an error, log(actual ÷ forecast). The range is
forecast × exp(∓ t·s), with the spread s measured separately below and above the forecast,
because a month overshoots (a laptop, a holiday) further than it undershoots. A short ledger
has few errors, so s starts from a prior of 0.2 (about ±20% a month) that counts as three
errors and is outvoted as real ones arrive, and t is the Student-t quantile for 3 + n degrees
of freedom, which is wider when n is small. For the month in progress the prior is multiplied
by the square root of the share of the month still open: variance grows with what is left to
spend, and the part already spent is known.

**Why this and not something cleverer.** I measured before choosing. `npm run bench:forecast`
simulates 1,800 households of nine kinds, cuts each ledger at a random day, and scores every
rule on the months that were held back *(the three tables below are its output, seed 11)*:

| rule | all households | (median error) | the six everyday kinds | big shift, strong trend, strong season |
|---|---:|---:|---:|---:|
| the last complete month again | 17.9% | 11.6% | 17.8% | 18.0% |
| mean of the last 6 months | 16.5% | 11.9% | 14.3% | 20.1% |
| median of the last 3 months | 15.6% | 10.2% | 14.7% | 17.2% |
| median of the last 12 months | 17.5% | 10.6% | 13.0% | 24.8% |
| median of the last 6 months | 15.9% | 10.2% | 13.5% | 19.8% |
| **shipped: regular charges + median of the rest, 6 months** | **15.1%** | **9.8%** | **13.5%** | **17.8%** |

(Total error ÷ total spending over 5,400 forecasts of the next three months.) The mean is
dragged by one-offs and the last month repeats them. A longer window is better while life
stays the same (12 months: 13.0%) and much worse when it does not (24.8%); six months is the
middle, and four of the six have to agree before the forecast moves. Splitting out the regular
charges costs nothing on everyday households and helps where rent changes, because a new rent
is used from the month it is first paid. It helps most in the first week of a month, when the
question is whether the rent has arrived yet:

| the ledger stops on | forecasts | spent so far + median rest of the month | **shipped: + regular charges still due** |
|---|---:|---:|---:|
| day 1 to 3 | 133 | 13.4% | **11.2%** |
| day 4 to 7 | 191 | 12.2% | **11.3%** |
| day 8 to 15 | 365 | 9.9% | **10.1%** |
| day 16 on | 631 | 4.8% | **4.9%** |

Rejected, each after a one-off trial on the same kind of simulation:

- **Letting each ledger pick its own window** (3, 6 or 12 months, whichever its replay liked
  best). 15.2% against 15.8% for a fixed six: half a point, for a second mechanism and a
  replay that has to choose inside itself to stay honest.
- **A level-shift rule** (use three months when the last three all lie above or all below
  the three before). 15.4% against 15.8%, and worse on steady households, where it fires by
  chance one time in ten.
- **A trend or a season term.** Not built. A ledger holds one or two Decembers, and they are
  also where the one-offs are; a seasonal factor from two months is a guess the range would
  then be asked to hide. The cost of leaving it out is in the last column above.
- **One spread for both sides of the range.** It missed 3% of the time below and 12% above:
  too wide where nothing happens and no wider where it matters. Two spreads, at the same
  width: 5% and 10%, and a better interval score (85 against 87, lower is better).
- **Reading the range straight off the sorted errors** once there are nine or more. Better
  balanced (8% below, 9% above, on ledgers of a year or more), but a fifth wider, with a
  worse interval score (84 against 79), and still no answer below nine errors, so it would
  have been a second mechanism beside the first.
- **Scaling the prior by the share of the month still open** instead of its square root. The
  month-in-progress ranges of ledgers with three to five months then held 70% of the time,
  not 80%.

**The replay is the page's evidence, so it has to be what would really have been shown.** A
forecast for a past month is computed from the months before it, and its range from the
errors that had been measured by then. My first version got the second half wrong: a
two-months-ahead error is not known until a month after the next forecast goes out, and I
let it shape that forecast's range. The test that caught it cuts the ledger off at each past
month end, makes a real forecast there, and requires the replay to equal it to the cent
(`backtest: every replayed month equals a forecast made on the ledger cut off there`).
One exception is stated in that test: the method can produce a number from three complete
months, and the replay scores it, but the page shows no forecast until there are four, so
that at least one month has been checked. The card also prints what "next month will cost
what last month did" would have scored on the same months, including when that rule wins.

**Does the range mean what it says?** On months that were held back:

| level asked for | households | next months: inside | below / above | month in progress: inside | below / above |
|---|---:|---:|---:|---:|---:|
| 50% | the six everyday kinds | 57.8% | 20.2% / 22.0% | 53.5% | 28.9% / 17.6% |
| 50% | big shift, strong trend, strong season | 52.2% | 22.9% / 24.9% | 52.3% | 27.2% / 20.5% |
| 80% | the six everyday kinds | 83.5% | 6.4% / 10.2% | 82.5% | 10.4% / 7.0% |
| 80% | big shift, strong trend, strong season | 79.4% | 8.5% / 12.1% | 81.1% | 10.2% / 8.7% |
| 95% | the six everyday kinds | 94.6% | 1.1% / 4.4% | 94.7% | 3.0% / 2.3% |
| 95% | big shift, strong trend, strong season | 91.2% | 3.8% / 5.1% | 95.1% | 3.1% / 1.8% |

With 4 or 5 complete months the 80% range of the next months held 88.4% of the time, with 6
to 11 months 83.8%, with 12 or more 81.5%: a short ledger gets a wider range, as it should.
The two constants (0.2 and 3) were chosen on this simulator. The unit tests hold them to
account on a different one (150 households) and on 60 of the sample statements of
`src/sample.js`: the 80% range must hold between 72% and 95% of the time there, and the 50%
and 95% ranges must be near their levels too (`tests/forecast.test.js`, "out of sample").
None of that is a real bank statement; see the limits.

**Cost.** It runs on every import, in the worker, so it reads only what the replay can reach:
the rows of the last 30 complete months, however long the ledger is, summed once per month and
merchant. Measured warm in Node 22 on a shared two-core machine (three sittings, each the
median of 7 runs): 2 to 4 ms at 100,000 rows and 5 to 13 ms at a million, both spread over ten
years, against 7 to 24 ms and 48 to 57 ms for the recurring-charge detector on the same
batches. The first call in a fresh process costs about 20 ms at 100,000 rows, before the
loops are compiled.

## Known limits

Reading files:

- Supported input is a CSV (comma, semicolon, tab or pipe) with a header row that names a
  date, a description and an amount (or debit and credit) column in English or Spanish; the
  plain German and French exports are also in the tests. Up to nine lines of title text above
  the header are skipped and the receipt says so. Other languages and files with no header
  row are refused with the headers that were found.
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
  vault off it must hold the category corrections and the display currency and nothing else,
  zero bytes of other storage. With the vault on, `localStorage` must be empty and nothing may
  be readable. After "Turn off and erase" nothing may be left at all. The search is shown to
  work first: it has to find the corrected merchant while that is still in `localStorage`.
  Section 9 says what the vault protects against and what it does not.
- The strip's reason sentences come from the engine's module, so the page loads
  `src/engine/ingest.js` and the reader modules it imports on the main thread as well; the
  engine still runs in the worker.

The forecast:

- It is flat: no trend and no season. A December is forecast like any other month, and a
  household whose spending grows a few percent every month is forecast low (section 11, last
  column of the first table). The range widens after such months; it does not see them coming.
- Yearly and quarterly bills are not scheduled. An annual insurance arrives as a surprise
  above the forecast, and afterwards counts as one of the errors the range is built from.
- A regular charge is found by calendar month. One that is paid on the 31st and then on the
  1st has a month with none and a month with two, stops being regular until it has again
  arrived once in each of three months in a row, and is forecast with everything else by its
  median meanwhile.
- A regular charge that is more than three days later than it has been in the last three
  months is not expected any more in the month in progress. If it does arrive, the month
  ends above its forecast by that charge.
- A month with no rows is treated as not exported, not as a month of zero spending. A month
  counts as complete when the ledger has rows in its first three days (or in the month
  before) and in its last three (or in the month after); a hole inside a month between two
  exports cannot be seen and makes that month look cheap.
- "Today" is the ledger's last row. An export made on the 20th whose last row is from the
  17th is forecast as of the 17th.
- The range assumes the months ahead resemble the months replayed. After a change of life
  (a move, a new job) it is too narrow until four of the last six months have seen the
  change: on simulated households whose spending halves or doubles for good, the 80% range
  held about 6 times in 10.
- With 4 or 5 complete months the range is mostly the starting assumption of ±20% a month,
  which comes from simulated households and not from real statements. The card says so
  while fewer than six months have been replayed.
- The level is honoured best at 80%: asked for 50%, the range held 52 to 58% of the time.
  `horizon` can be raised to 12, but the starting assumption does not widen with distance.
- Refunds count as income (as everywhere on the page), so a month with a large refund is not
  forecast lower. Category corrections do not change the forecast: it reads merchants and
  amounts, not categories.

The page:

- The `file:line` shown for a row that is in two overlapping files is the one from whichever
  file was imported first; the checksum and every total do not depend on that.
- The exported CSV puts a `'` before text cells that start with `= + - @` so a spreadsheet
  will not run them as formulas; such a row no longer matches its bank original on re-import.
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
- A long import shows "Reading N files…" and no progress bar.
- Browsers: the page was run in Chromium 158.0.8127.107, Firefox 155.0 and WebKit 26.6 (Playwright
  1.63.0, Linux). WebKit there is Safari's engine, not Safari itself: Safari on macOS and iOS is
  untested. CI runs Chrome only (`tests/browser.mjs`); `tests/xbrowser.mjs` covers Firefox and
  WebKit by hand, because it needs Playwright and the project has no dependencies.
- GitHub Pages publishes `main` whatever CI says: the tests gate the pull request, not the
  deploy.
