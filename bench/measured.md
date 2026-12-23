## Measured outside this script

`bench/run.mjs` copies this section in unchanged from `bench/measured.md`. It holds what the
script cannot measure: a browser, and the earlier versions of this project. Every figure was
measured on 22 December 2026 on the machine named at the top (2 cores, shared with other work:
load average between 1 and 3.3 throughout), by running the versions in turn, round after round,
so that a busy minute hits all of them. A figure is a median; the range after it is the fastest
and slowest run. Version 2 is commit `e670086`; "before" is version 3 as it was when the
encrypted vault, the forecast and learning had all been added and nothing had been tuned.

The tables above this section come from one sitting of the script and move with the machine.
In three sittings on that day the first version's 1,000,000-row total was 11,881, 12,488 and
12,438 ms and the engine's 2,689, 3,145 and 2,564 ms (the first sitting is the one in this
file; three days earlier the same script printed 10,558 and 2,327 ms). To compare versions,
use the figures below.

### The engine: version 2, version 3 before tuning, version 3 now

100,000 rows (the input of the table above), 7 rounds; each round is a new process per version.

| ms | version 2 | version 3 before | version 3 now |
|---|---:|---:|---:|
| first import, first call in the process | 358 (344–366) | 365 (343–458) | 354 (351–456) |
| first import, warm (median of 5 in one process) | 242 (237–268) | 250 (242–294) | 233 (227–244) |
| the same file again | 116 (114–118) | 118 (117–121) | 7.9 (7.7–8.1) |
| one category correction, 50 standing | 23.1 (22.4–25.6) | 28.0 (27.4–30.2) | 9.4 (9.1–9.5) |
| the same with learning off | (has no learning) | 25.7 (24.7–30.2) | 6.6 (6.2–7.3) |
| 50 corrections at once | 27.2 (26.8–29.5) | 71.8 (69.8–92.4) | 59.6 (56.5–61.7) |
| first import with 50 corrections known beforehand | 236 (223–247) | 287 (263–291) | 254 (251–273) |

1,000,000 rows, 3 rounds.

| ms | version 2 | version 3 before | version 3 now |
|---|---:|---:|---:|
| first import, first call in the process | 2,315 (2,250–2,424) | 2,407 (2,237–2,478) | 2,237 (2,089–2,598) |
| first import, warm (median of 2) | 2,294 (2,118–2,334) | 2,414 (2,385–2,502) | 2,192 (2,060–2,267) |
| the same file again | 1,176 (1,133–1,181) | 1,172 (1,131–1,181) | 76.7 (76.7–77.5) |
| one category correction, 50 standing | 235 (233–237) | 251 (233–254) | 63.7 (63.0–66.1) |
| 50 corrections at once | 232 (230–234) | 527 (488–541) | 332 (315–334) |
| first import with 50 corrections known beforehand | 2,243 (2,190–2,344) | 2,617 (2,387–2,686) | 2,446 (2,238–2,552) |
| unlocking a vault that holds this file and those corrections (6 unlocks) | (has no vault) | 3,183 (2,791–3,567) | 2,833 (2,720–2,873) |

What is slower than in version 2, because version 3 does more: with corrections in place an
import also learns from them (it reads every distinct description once), so the import with 50
corrections known costs about 8% more than version 2's, and 50 corrections set at once cost
2.2 times version 2's at 100,000 rows and 1.4 times at 1,000,000. Without corrections nothing is learned and nothing is paid.
The forecast is part of every import: 2 to 3 ms at 100,000 rows.

An unlock at 1,000,000 rows is the replay and little else: deriving the key takes about 80 ms,
decrypting the 47.8 MB file 50 to 170 ms, decoding it 65 to 130 ms, and the engine's import
2,460 to 2,600 ms.

### The page: `?demo` from navigation to its numbers on screen

Headless Chromium 158, a new browser context per load (empty cache), a local server that sends
`cache-control: no-store`, no network delay; the time is to the second frame after the four
headline figures and the first table rows are in the page. 7 rounds of 7 loads per version.

| | version 2 | version 3 before | version 3 now |
|---|---:|---:|---:|
| numbers on screen, median of 49 loads (ms) | 388 (223–546) | 416 (253–597) | 368 (230–829) |
| the same, median of the 7 round medians | 410 | 438 | 375 |
| files downloaded, each once | 36 | 48 | 50 |
| their size, raw / gzip (bytes) | 384,977 / 138,624 | 566,754 / 199,870 | 576,564 / 203,690 |
| requests when nothing may be cached (the worker fetches the modules it shares again) | 50 | 62 | 64 |

Version 3 downloads 47% more than version 2 (the vault, the forecast card, learning). With
`cache-control: max-age=600`, which is what GitHub Pages sends, the worker's shared modules
come from the cache and the requests are 36, 48 and 50. (Fixes made since have brought it to 52
files and 647,262 / 228,277 bytes, 65% more than version 2; the times in this section were not
taken again.) The same three versions through an
HTTP/2 server that answers every request 40 ms late (3 rounds of 5 loads; the test certificate
keeps Chromium from caching, so this is the worst case): 841 (804–888), 824 (761–903) and
630 (549–698) ms.

`<link rel="modulepreload">` for the page's 34 modules was measured and not adopted: with no
network delay first contentful paint came 30 to 60 ms later in all four comparisons and the
numbers were on screen no sooner; over the delayed HTTP/2 server it gained
what starting the worker early gains (698 against 676 ms, from 882), and both together gained
nothing more (665 ms).
