// The engine's data shapes, as JSDoc types. Nothing here runs: no module imports this file at
// run time and the page never downloads it. It exists for `npm run typecheck`
// (tsc --noEmit --checkJs), where the other modules name these types as
// import('./types.js').Batch, and for a reader who wants every shape in one place.
//
// The shapes are the ones the code already built; writing them down changed no behaviour.
export {};

// ---------- reading one file (ingest.js and the modules behind it) ----------

/** @typedef {'ymd' | 'dmy' | 'mdy'} DateOrder */
/** @typedef {'first' | 'last'} YearPlace   where a two-digit year stands in "26/01/05" */
/** @typedef {'.' | ','} DecimalMark */
/** @typedef {'written' | 'type' | 'card'} SignRule   see sign-rule.js */
/** @typedef {'column_count' | 'unterminated_quote' | 'missing_date' | 'bad_date' | 'impossible_date'
 *    | 'missing_amount' | 'bad_amount' | 'zero_amount' | 'not_completed'} QuarantineReason */

/**
 * How to read what a file leaves open, usually taken from other files of the ledger. The
 * `...From` and `...Conflict` fields only shape the wording of the receipt's notes.
 * @typedef {object} Hints
 * @property {'dmy' | 'mdy'} [dateOrder]
 * @property {string} [dateOrderFrom]
 * @property {boolean} [dateOrderConflict]
 * @property {YearPlace} [yearPlace]
 * @property {string} [yearPlaceFrom]
 * @property {boolean} [yearPlaceConflict]
 * @property {DecimalMark} [decimal]
 * @property {string} [decimalFrom]
 * @property {boolean} [decimalConflict]
 * @property {SignRule} [signRule]
 * @property {string} [signRuleFrom]
 * @property {boolean} [signRuleConflict]
 * @property {number} [currentYear]   the pivot for two-digit years; the clock's year if absent
 */

/**
 * What a file's own rows prove; null where they leave the question open.
 * @typedef {object} Evidence
 * @property {DateOrder | null} dateOrder
 * @property {YearPlace | null} yearPlace
 * @property {DecimalMark | null} decimal
 * @property {SignRule | null} signRule
 */

/**
 * True where a hint would change how a row of the file is read.
 * @typedef {object} Needs
 * @property {boolean} dateOrder
 * @property {boolean} yearPlace
 * @property {boolean} decimal
 * @property {boolean} signRule
 */

/**
 * One reading of a file's open questions (resolve.js readingOf).
 * @typedef {object} Reading
 * @property {DateOrder} dateOrder
 * @property {boolean} shortYearFirst   'ymd' also covers dates with a two-digit year
 * @property {DecimalMark} decimal
 * @property {SignRule} signRule
 * @property {string[]} notes           what was borrowed or assumed, in words
 */

/**
 * How a file was read, as shown on its receipt.
 * @typedef {object} FileFormat
 * @property {string} delimiter
 * @property {DateOrder} dateOrder
 * @property {DecimalMark} decimal
 * @property {'amount' | 'debit-credit' | 'amount-type'} layout
 * @property {string[]} headers
 * @property {boolean} dateOrderDecided   proven by the file's own rows
 * @property {boolean} decimalDecided
 * @property {string[]} notes
 */

/**
 * A row that was set aside, as a file reports it.
 * @typedef {object} QuarantinedRow
 * @property {number} line      1-based line of the file where the row starts
 * @property {string} raw       the row's text
 * @property {QuarantineReason} reason
 * @property {string} detail    '' or a sentence fragment about this row
 */

/**
 * One file read under one reading (ingest.js parseFile). rowsRead === n + quarantined.length.
 * @typedef {object} FileResult
 * @property {string} name
 * @property {number} bytes
 * @property {number} rowsRead
 * @property {number} n                  accepted rows
 * @property {FileFormat} format
 * @property {Int32Array} day            days since 1970-01-01 UTC
 * @property {Float64Array} cents        integer cents, negative = money out
 * @property {Uint32Array} desc          code into dict
 * @property {string[]} dict             distinct descriptions, first-seen order
 * @property {Uint32Array} line          1-based line of the source text
 * @property {QuarantinedRow[]} quarantined
 */

/**
 * A scanned file that has not been committed to a reading (ingest.js scanFile).
 * @typedef {object} ParsedFile
 * @property {string} name
 * @property {number} bytes
 * @property {string[]} headers
 * @property {string[]} titles   the lines above the header row
 * @property {Evidence} evidence
 * @property {Needs} needs
 * @property {(hints?: Hints) => Reading} reading
 * @property {(hints?: Hints) => FileResult} resolve
 */

// ---------- the ledger (ledger.js) ----------

/**
 * What happened to every row of one imported file. rowsRead === loaded + duplicates + quarantined.
 * A file that could not be read at all has file -1, zero counts, format null and `error`.
 * @typedef {object} Receipt
 * @property {number} file               index of the import, or -1
 * @property {string} name
 * @property {number} size               characters of text
 * @property {number} rowsRead
 * @property {number} loaded
 * @property {number} duplicates
 * @property {number} quarantined
 * @property {FileFormat | null} format
 * @property {string} [error]
 */

/**
 * A quarantined row in the ledger: the file's entry plus which import it came from.
 * @typedef {QuarantinedRow & { file: number, fileName: string }} LedgerQuarantinedRow
 */

/**
 * Every accepted row of every imported file, in canonical order (day, description, cents).
 * @typedef {object} Ledger
 * @property {number} n
 * @property {Int32Array} day
 * @property {Float64Array} cents
 * @property {Uint32Array} desc          code into dict
 * @property {string[]} dict             sorted, so codes compare like their strings
 * @property {Uint32Array} src           index of the import a row was first loaded from
 * @property {Uint32Array} line          its line there
 * @property {Receipt[]} files           one receipt per import, in import order
 * @property {LedgerQuarantinedRow[]} quarantine
 * @property {Set<string>} quarantineKeys
 * @property {string} checksum           16 hex digits of the content, '' when empty
 */

// ---------- the batch (batch.js) ----------

/**
 * The ledger's columns plus the derived ones every kernel reads.
 * @typedef {object} Batch
 * @property {number} n
 * @property {Int32Array} day
 * @property {Float64Array} cents
 * @property {Uint32Array} desc
 * @property {string[]} dict
 * @property {Uint32Array} src
 * @property {Uint32Array} line
 * @property {string[]} fileNames         name of each import, by src code
 * @property {Uint32Array} merchantOfDesc description code → merchant code
 * @property {string[]} merchants         merchant keys, by code
 * @property {Map<string, number>} merchantIndex
 * @property {Uint8Array} catPosOfDesc    effective category of a description, for money in
 * @property {Uint8Array} catNegOfDesc    ... for money out
 * @property {Uint8Array} catZeroOfDesc   ... for a zero amount
 * @property {Uint8Array} ruleNegOfDesc   what the word list alone gives, kept to lift an override
 * @property {Uint8Array} rulePosOfDesc
 * @property {Uint8Array} ruleZeroOfDesc
 * @property {Uint8Array} learnedOfDesc   learned category code, or NOT_LEARNED
 * @property {Uint8Array} cat             category code per row
 * @property {Uint32Array} merchant       merchant code per row
 * @property {string[]} months            'YYYY-MM', oldest first
 * @property {Uint32Array} monthStart     first row of each month, and n at the end
 */

/** @typedef {Record<string, string>} Overrides   merchant key → category name */

/**
 * A row as the page sees it (batch.js toRows).
 * @typedef {object} Row
 * @property {string} date        'YYYY-MM-DD'
 * @property {string} description
 * @property {number} amount      currency units, negative = money out
 * @property {string} merchant
 * @property {string} category
 * @property {number} id          row index in the ledger
 * @property {string} file        name of the file it was loaded from
 * @property {number} line        its line there
 * @property {true} [learned]     present when the category was learned from corrections
 */

// ---------- results (kernels.js, detect.js) ----------

/**
 * @typedef {object} Summary
 * @property {number} income
 * @property {number} expenses
 * @property {number} net
 * @property {number} savingsRate
 * @property {number} months
 * @property {number} avgMonthlySpend
 * @property {number} count
 * @property {string | undefined} from
 * @property {string | undefined} to
 */

/** @typedef {{ months: string[], series: Record<string, number[]> }} Monthly */
/** @typedef {{ merchant: string, category: string, total: number, count: number }} TopMerchant */

/**
 * One month's rollup: the range chart reads these and no row.
 * @typedef {object} Footer
 * @property {string} month       'YYYY-MM'
 * @property {number} rows
 * @property {string} from
 * @property {string} to
 * @property {number} spend
 * @property {number} income
 * @property {number[]} daily     spend per day of the month, 31 entries
 * @property {number} minCharge   0 for a month with no spend
 * @property {number} maxCharge
 */

/**
 * @typedef {object} Recurring
 * @property {string} merchant
 * @property {string} category
 * @property {'weekly' | 'monthly' | 'quarterly' | 'yearly'} cadence
 * @property {number} amount
 * @property {number} annualCost
 * @property {number} occurrences
 * @property {string} lastDate
 * @property {string} nextDate
 * @property {boolean} active
 * @property {number} confidence
 * @property {number} priceChange
 * @property {number[]} ids       the rows behind it
 */

/** @typedef {Row & { score: number, typical: number, multiple: number }} Anomaly */
/** @typedef {{ tone: 'good' | 'neutral' | 'bad', text: string }} Insight */

/**
 * @typedef {object} RowQuery
 * @property {string | null} [category]
 * @property {string | null} [merchant]
 * @property {string | null} [search]
 * @property {'in' | 'out' | '' | null} [sign]
 * @property {string | null} [month]      'YYYY-MM'
 * @property {string[] | null} [months]   several months, which need not be neighbours
 * @property {string | null} [date]       'YYYY-MM-DD'
 * @property {number[] | Uint32Array | Int32Array | null} [ids]
 * @property {string | null} [company]    a securities code: the rows counted for that company; '*': for any (engine.rows only)
 * @property {string | null} [asked]      a securities code or '*': the rows of the questions about it (engine.rows only)
 * @property {string | null} [outside]    a securities code or '*': the rows of upstream.outside (engine.rows only)
 * @property {string[] | null} [merchants] several merchant keys (engine.rows only)
 */
/** @typedef {{ offset?: number, limit?: number, order?: 'asc' | 'desc' }} RowPage */
/** @typedef {{ total: number, sum: number, rowsScanned: number, rows: Row[] }} RowsResult */

/**
 * Everything the dashboard draws.
 * @typedef {object} Results
 * @property {Summary} summary
 * @property {Monthly} monthly
 * @property {[string, number][]} byCategory
 * @property {TopMerchant[]} topMerchants
 * @property {Record<string, number>} daily      'YYYY-MM-DD' → spend
 * @property {Recurring[]} recurring
 * @property {Anomaly[]} anomalies
 * @property {Insight[]} insights
 * @property {Footer[]} footers
 * @property {string[]} usedCategories
 * @property {ForecastResult} forecast
 * @property {Statement | null} statement
 * @property {Upstream} upstream
 */

/**
 * The day the ledger reaches, which every forecast is made on, and who says so (statement-day.js).
 * 'row' is the last row, when nothing better is known. `silence` is how many days without a row
 * that makes, `quiet` the longest this ledger has gone without one before. `asked` is a day that
 * was not believed, for the page to ask about. Days are 'YYYY-MM-DD'.
 * @typedef {'you' | 'title' | 'name' | 'file' | 'row'} DaySource
 * @typedef {{ day: string, lastRow: string, silence: number, quiet: number, source: DaySource, file: string | null,
 *   asked: { day: string, silence: number, source: DaySource, file: string } | null }} Statement
 */

// ---------- upstream: spending by listed company (upstream.js) ----------

/**
 * One merchant's part of a company's line. `by` 'name': a name from company-aliases.js was
 * found (`alias`, and `rule` in words when it is more than the plain name); 'you': the user said so.
 * `answer` is the key an answer about these rows is kept under (upstream.js answerKey).
 * @typedef {{ merchant: string, answer: string, spent: number, count: number, example: string | null, by: 'name' | 'you',
 *   alias: string | null, rule: string, score: number | null }} UpstreamMerchant
 */
/**
 * @typedef {object} UpstreamCompany
 * @property {string} code
 * @property {number} spent                money out at this company, currency units
 * @property {number} count                rows
 * @property {any} info                    the company as the snapshot has it
 * @property {UpstreamMerchant[]} merchants
 * @property {{ month: string, spent: number }[]} months   every month of the ledger
 * @property {ForecastResult} forecast     the shipped forecast on these rows alone
 * @property {number | null} activeOfLast6 months with any spending among those the forecast rests on
 */
/**
 * A name that is not certain: asked about, and in no sum until the user says yes.
 * @typedef {{ merchant: string, answer: string, spent: number, count: number, example: string | null, code: string, info: any,
 *   alias: string, why: string, rule: string, score: number }} UpstreamMaybe
 */
/**
 * @typedef {object} UpstreamOk
 * @property {'ok' | 'none'} status        'none': no line of the ledger names a company of the snapshot
 * @property {{ as_of: string, synthetic: boolean, source: string, notice: string, licence: string,
 *   sectors: Record<string, { en: string, ja: string }>, record: any, companies: number }} snapshot
 * @property {number} total                all money out
 * @property {number} matched              the part counted for companies
 * @property {UpstreamCompany[]} companies largest first
 * @property {{ sector: string, spent: number, count: number, companies: number }[]} sectors
 * @property {UpstreamMaybe[]} maybe
 * @property {{ merchant: string, answer: string, spent: number, count: number, example: string | null, code: string, alias: string }[]} outside
 *   names that are recognised for certain, of companies the snapshot has no figures for (one that
 *   left the exchange, or a file older than the name table): in no sum, and not "unrecognised" either
 */
/** @typedef {UpstreamOk | { status: 'unavailable', reason: string }} Upstream */

// ---------- the forecast (forecast.js) ----------

/** @typedef {'monthly' | 'quarterly' | 'yearly'} BillCadence */
/** @typedef {{ month: string, point: number, lo: number, hi: number, bills: number, everyday: number }} ForecastMonth */
/** @typedef {{ month: string, spentSoFar: number, point: number, lo: number, hi: number, billsDue: number, everydayRest: number }} ForecastCurrentMonth */
/**
 * @typedef {object} ForecastBill
 * @property {string} merchant
 * @property {BillCadence} cadence
 * @property {number} amount
 * @property {number} usualDay
 * @property {string} lastCharged     'YYYY-MM'
 * @property {string[]} due           the forecast months it is added to
 * @property {'arrived' | 'due' | 'missed' | null} state
 * @property {BillSince} [since]
 */
/** @typedef {{ month: string, amount: number }} BillSince  the latest charge, if it came after the newest complete month */
/** @typedef {{ merchant: string, cadence: BillCadence, amount: number, lastCharged: string, since?: BillSince }} StoppedBill */
/**
 * @typedef {object} ForecastBasis
 * @property {string[]} months
 * @property {number} everyday
 * @property {ForecastBill[]} bills
 * @property {StoppedBill[]} stopped
 * @property {{ day: number } | null} currentMonth
 */
/**
 * @typedef {object} LeadScore
 * @property {number} lead
 * @property {number} n
 * @property {number} inside
 * @property {number | null} medianError
 * @property {number | null} meanMiss
 * @property {number | null} baselineMedianError
 * @property {number | null} baselineMeanMiss
 */
/** @typedef {{ month: string, madeAfter: string, lead: number, point: number, lo: number, hi: number, baseline: number, actual: number, inside: boolean }} Fold */
/** @typedef {{ month: string, day: number, spentSoFar: number, point: number, lo: number, hi: number, actual: number, inside: boolean }} CurrentFold */
/** @typedef {{ about: 'currentMonth' | 'months' | null, n: number, inside: number, meanMiss: number | null, holds: boolean | null }} Verdict */
/**
 * @typedef {object} Backtest
 * @property {number} completeMonths
 * @property {number} requiredMonths
 * @property {number | null} firstLead
 * @property {LeadScore[]} monthsAhead
 * @property {Fold[]} folds
 * @property {{ day: number, n: number, inside: number, medianError: number | null, meanMiss: number | null, folds: CurrentFold[] } | null} currentMonth
 * @property {Verdict} verdict
 */
/**
 * What forecastSpend returns. Money is spending as positive currency units.
 * @typedef {object} ForecastResult
 * @property {'ok' | 'insufficient'} status
 * @property {string} [reason]            plain words, when insufficient
 * @property {string | null} asOf         the day the forecast is made on
 * @property {true} [dayKnown]            only when the day the statement was made is known
 * @property {number} [level]
 * @property {number} [horizon]
 * @property {ForecastCurrentMonth | null} currentMonth
 * @property {ForecastMonth[]} months
 * @property {ForecastBasis} [basis]
 * @property {Backtest} backtest
 */

// ---------- the plan ahead (plan.js) ----------

/** One bill changed from its next charge on: gone, or at another price (currency units).
 * @typedef {{ merchant: string, kind: 'cancel' | 'price', amount?: number }} PlanChange */
/** Every simulated day in five lines: the lower and upper end of the 80% fan, its middle half, and its middle.
 * @typedef {{ lo: number[], q25: number[], mid: number[], q75: number[], hi: number[] }} PlanDays */
/** The end of one month: `day` is its index in the days, `totals` what every path has spent by then, ascending, and `samples`
 *  seven whole paths up to it, evenly spread by where they end.
 * @typedef {{ month: string, day: number, lo: number, q25: number, mid: number, q75: number, hi: number, totals: number[], samples: number[][] }} PlanEnd */
/** The same futures with the change, and how far each is from itself without it (negative: less is spent).
 * @typedef {PlanChange & { days: PlanDays, ends: (PlanEnd & { difference: { lo: number, mid: number, hi: number } })[] }} PlanChanged */
/** `amount` is the latest price, or the usual one where every month differs (`varies`); `trend` its usual change from charge to charge,
 *  0 when it has none; `due` the months ahead in which it falls due.
 * @typedef {{ merchant: string, cadence: BillCadence, amount: number, varies: boolean, trend: number, usualDay: number,
 *   state: 'arrived' | 'due' | 'missed' | null, due: string[] }} PlanBill */
/**
 * What a plan was made of. `everyday.month` is a month at today's level; `irregular.rows` are row ids of the ledger.
 * @typedef {object} PlanBasis
 * @property {PlanBill[]} bills
 * @property {{ count: number, charges: number }} priceChanges
 * @property {{ month: number, rows: number, from: string, weeks: number }} everyday
 * @property {{ rows: number[], above: number, months: number, sum: number }} irregular
 * @property {{ month: number, factor: number, years: number }[]} seasons   calendar months (1 to 12) seen on one side in two years or more
 */
/** @typedef {{ status: 'insufficient', reason: string, asOf: string | null, complete: number, required: number }} NoPlan */
/**
 * All amounts are spending from the first day of `from`'s month to the end of a day, what is spent already included.
 * @typedef {object} Plan
 * @property {'ok'} status
 * @property {string} asOf             the last day that is known
 * @property {boolean} inProgress      whether a month is in progress (it is then ends[0])
 * @property {number} paths
 * @property {number} months           whole months after the month in progress
 * @property {number} complete         complete months the plan could look back on
 * @property {string} from             the day the amounts count from
 * @property {string} start            the first simulated day
 * @property {number} spentSoFar
 * @property {{ year: number, spent: number } | null} yearSoFar   what the year had cost before `from`, when the ledger has it from January
 * @property {PlanEnd[]} ends
 * @property {PlanDays} days
 * @property {PlanChanged | null} changed
 * @property {PlanBasis} basis
 */
/** @typedef {Plan | NoPlan} PlanResult */
/** @typedef {{ madeOn: string, until: string, lo: number, mid: number, hi: number, spent: number, inside: boolean }} PlanFold */
/** @typedef {{ status: 'ok', leads: { lead: number, n: number, inside: number, below: number, above: number, folds: PlanFold[] }[] }} PlanRecord */

// ---------- the run receipt and the engine (engine.js) ----------

/**
 * One stage of the last call. A stage that did not run has zero counts and `skipped`.
 * @typedef {object} Stage
 * @property {'parse' | 'dedupe' | 'categorise' | 'aggregate'} id
 * @property {number} rowsIn
 * @property {number} rowsOut
 * @property {number} ms
 * @property {boolean} [skipped]
 * @property {number} [distinct]   categorise: descriptions categorised
 * @property {number} [reread]     parse: earlier imports read again
 */

/**
 * The receipt of how the numbers on screen were produced.
 * @typedef {object} Run
 * @property {string} op                  the call that produced this state
 * @property {Receipt[]} files            one per import, in import order
 * @property {{ rowsRead: number, loaded: number, duplicates: number, quarantined: number }} totals
 * @property {{ rows: number, from: string | null, to: string | null, months: number, checksum: string,
 *   distinctDescriptions: number, distinctMerchants: number, columnBytes: number }} ledger
 * @property {Stage[]} stages
 * @property {{ on: boolean, corrections: number, merchants: number, rows: number }} learning
 * @property {{ asOf: string | null, choices: Record<string, string | null> }} upstream
 * @property {{ count: number, changed: string[] }} reread
 * @property {{ total: number, byReason: Record<string, number>, sample: LedgerQuarantinedRow[] }} quarantine
 * @property {number} totalMs
 */

/** @typedef {{ run: Run, results: Results }} EngineState */
/**
 * One file as the engine takes it. `decoded` says how its bytes became `text` (decode.js); it
 * is absent when the caller had text to begin with.
 * @typedef {{ name: string, text?: string, unreadable?: string, decoded?: { encoding: string, marked: boolean, malformed: number, doubtful?: true } }} FileInput
 */

/**
 * Where the category of one row comes from (engine.explain).
 * @typedef {object} Explanation
 * @property {Row} row
 * @property {'correction' | 'learned' | 'words'} by
 * @property {string} withoutLearning
 * @property {number | null} score
 * @property {number} threshold
 * @property {string[]} words
 * @property {{ text: string, hit: boolean }[]} pieces
 * @property {{ merchant: string, category: string, likeness: number, words: string[] }[]} corrections
 */

/** @typedef {{ id?: unknown, op?: unknown, args?: unknown }} EngineMessage */
/** @typedef {{ id: unknown, ok: true, result: unknown } | { id: unknown, ok: false, error: string }} EngineReply */

/**
 * What createEngine returns.
 * @typedef {object} Engine
 * @property {(inputs: FileInput[], about?: ({ made?: string | null, opened?: string | null } | null | undefined)[]) => EngineState} ingest
 * @property {(map: Overrides) => EngineState} setOverrides
 * @property {(merchant: string, category: string | null) => EngineState} setOverride
 * @property {(on: boolean) => EngineState} setLearning
 * @property {(code: string) => EngineState} setCurrency
 * @property {(snapshot: unknown) => EngineState} setSnapshot
 * @property {(merchant: string, code: string | null | undefined) => EngineState} setCompany
 * @property {(map: unknown) => EngineState} setCompanies
 * @property {(said: { day: string, lastRow: string } | null) => EngineState} setDay
 * @property {(merchant: string) => object[]} explainCompany
 * @property {(query?: RowQuery | null, page?: RowPage | null) => RowsResult} rows
 * @property {(id: number) => Explanation | null} explain
 * @property {(offset?: number, limit?: number) => { total: number, rows: LedgerQuarantinedRow[] }} quarantine
 * @property {(change?: PlanChange | null) => PlanResult} plan
 * @property {() => PlanRecord} planRecord
 * @property {() => EngineState} reset
 * @property {() => EngineState} state
 * @property {(msg: EngineMessage) => EngineReply} handle
 */
