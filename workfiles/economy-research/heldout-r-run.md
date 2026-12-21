# Held-out set R: formula-writing model in the panel guide

Blind run of three configurations on a set nobody tuned against. Written by the session that added the formula writer (worker route `POST /api/economy/decide/formula`, package module `packages/economy/src/formula-writer.ts`).

## Result

Each configuration was run once on set R, private series off, local worker on 127.0.0.1:8791 (337 series).

| Configuration | right / 60 | partial | wrong | none | steps right / 91 |
| --- | --- | --- | --- | --- | --- |
| Words only | 16 | 31 | 8 | 5 | 35 |
| Words + Clef 2 (`--decide`) | 16 | 34 | 6 | 4 | 38 |
| Words + Clef 2 + formula model (`--formula`) | **28** | 28 | 3 | 1 | **52** |

For reference, the same three configurations on the seen sets (writer prompt tuned on these two only):

| Set | Words | Clef 2 | Clef 2 + formula (Llama 3.3 70B) |
| --- | --- | --- | --- |
| Q | 13 | 13 | 29 |
| P | 22 | 25 | 33 |

The formula run was repeated once more at the end (same 28 / 60, 52 / 91). Everything was cached by then, so that repeat is not a second sample.

## Hand audit of the formula run

Rule: only "computes the same thing" counts, whatever the spelling.

- **The 28 graded right all hold.** For the 12 items that moved from not-right to right (#5, 9, 12, 13, 14, 15, 17, 18, 22, 32, 37, 40) I read request, expected formula and drawn formula. All compute what was asked. The other 16 are the same 16 items right in the Clef 2 run (#3, 4, 7, 8, 10, 11, 16, 27, 28, 29, 34, 38, 41, 47, 50, 60). I spot-checked #3, #4 and #28. They draw `ma(yoy(...), 3)`, `ma(pct(...), 6)` and `ma(pct(a) - pct(b), 3)`, as asked. The other 13 I did not re-read beyond their grade.
- **No regression in the right column.** All 16 items right with Clef 2 are still right.
- **One item got worse: #23** (partial → wrong). Asked for monetary base / (reserves × wholesale rate), changed over a quarter. The writer produced `[bcra.monetarias.15] / ([bcra.monetarias.75] / [bcra.monetarias.5]) / lag(..., 63) - 1`. The denominator uses an unrelated series id, so it computes something else. The checks cannot catch this, because the formula parses and evaluates. Clef 2 preferred it over the words reading (pF 0.84 against pW 0.02).
- **Seven items are graded partial but compute the right thing.** They differ from the expected answer in layout or spelling only:
  - #43, #44, #51, #55, #56 and #57 draw the plain line and the derived lines in one chart instead of one chart per step.
  - #53 spells the gap as `(ccl - mep) / mep` instead of `ccl / mep - 1`. The two are identical.
  - Counting them, the audited figure is 35 / 60 right. The 28 / 60 above is the strict, graded number. The Clef 2 run was not audited this way, so the two are only comparable on the strict number.
- **Written but not the same thing** (graded partial or wrong, and the audit agrees):
  - #24 asked for a log change and got `pct`.
  - #26 took the volatility of the level, not of the daily change.
  - #31 used windows 1 and 3 on a daily series, where 21 and 63 were meant.
  - #33 used the CPI level, not its monthly change.
  - #46 and #59 used a window of 3 for "three months" on a daily series, where 63 was meant.
  - #54 leaves out the plain ratio line.
- **Not touched by the writer, still wrong or partial:**
  - #36, a gap in percent against the official rate, got the level lines.
  - #35 is partial.
  - #1 was dropped as too slow.
  - #19 and #38 were dropped for unknown ids. #38 is right anyway through the words reading.
- **Why 33 of 60 items were not written** (27 were):
  - 4 hit the worker budget ("too slow": #1, 20, 21, 42, all about 5.2 to 5.5 s).
  - 10 formulas did not pass the checks: 7 parse errors (`index takes 1 argument`, `pct takes 1 argument`, `a number is not written right`, a comma-joined id list) and 3 unknown ids (invented ids such as `sspm.74.3_IET`, `d912.al30d.cotizacion`, `sspm.4.2_ECTST_0_T_17`).
  - 17 had a formula that matched the words reading, or Clef 2 preferred the words.
  - In 2 the writer was not asked, because the words reading was strong.

Route totals on the formula run:

- 60 calls, none without an answer.
- The writer was asked in 58. It produced 44 usable formulas, and 27 of them were chosen over the words.
- Median 3975 ms where asked, max 5502 ms (client round trip max 5551 ms).
- Writer tokens 516,533 in and 1,883 out (about US$0.156). Pick tokens 19,239 (about US$0.005).

## Model choice

Candidates were measured on the seen sets Q and P with `--formula` (Clef decisions cached). Right counts, words+Clef 2 baselines Q 13 / P 25:

| Model | Q right | P right | Median ms where asked | Cost per set |
| --- | --- | --- | --- | --- |
| `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | 29 | 33 | about 4100 | about $0.15 |
| `@cf/qwen/qwen2.5-coder-32b-instruct` | 24 | 32 | about 1400 | about $0.35 to $0.40 |
| `@cf/google/gemma-4-26b-a4b-it` (thinking off) | 23 | 31 | about 1600 | about $0.06 |

**Chosen: Llama 3.3 70B fp8-fast.** It is best on both seen sets and the cheapest of the strong two. The cost is latency: calls take 4 to 5.5 s locally, against the 7 s worker budget and the page's 8 s timeout. A slow call falls back to the words reading, which is what happened to 4 of the 60 requests in set R. Production is likely faster than this local setup, but I did not measure it. Gemma-4 is the fast, cheap fallback. It needs `chat_template_kwargs: {enable_thinking: false}`, otherwise `content` comes back empty.

## Spend (estimate: token usage × published prices; cap US$5)

| Item | US$ |
| --- | --- |
| Candidate measurements on Q and P, including the first llama run and the latency probes | about 1.35 |
| Set R, Clef 2 (5,307,778 input tokens) | about 1.33 |
| Set R, writer + pick | about 0.16 |
| **Total** | **about 2.9** |

## Frozen inputs (sha256, first 12)

| File | Hash |
| --- | --- |
| `packages/economy/src/assistant.ts` | `c39a9db85238` |
| `packages/economy/src/compose.ts` | `793cbc5d4e3e` |
| `packages/economy/src/formula.ts` | `879157bd4967` |
| `packages/economy/src/dashboard.ts` | `bae3bd177f9e` (edited by the other session, so it differs from the Q run's `5a6cc90fadb5`) |
| `packages/economy/src/decision.ts` | `07c322680dad` |
| `packages/economy/src/series-names.ts` | `9b186090ea32` |
| `packages/economy/src/formula-writer.ts` | `28a7c664683a` |
| `workers/economy/src/written.ts` | `17230237d192` |
| `workers/economy/src/decide.ts` | `42b08191a701` |
| `workers/economy/src/app.ts` | `69d8df3abd6b` |
| `workfiles/economy-research/score-heldout.ts` | `26e8e8f11599` |
| `packages/economy/snapshots/panel.json` | `e16f00a21fdf` |
| `workfiles/economy-research/heldout-r.json` | `95053f135968` (full: `95053f135968d59498410e4039023576618444e830abc47730a8caa025bb66fb`), recorded before any run |

I re-checked the hashes of `assistant.ts`, `compose.ts`, `dashboard.ts`, `formula-writer.ts`, `written.ts`, `score-heldout.ts` and `heldout-r.json` after the runs. All were unchanged. I did not re-check the others after the runs.

## How set R was written

A fresh general-purpose subagent, not a fork, got only the catalog lister. It wrote 60 requests in the style of sets O to Q: 91 graded steps, 20 multi-request messages and 41 distinct series ids. I checked only validity (JSON, 0 unknown ids, 0 unparsable expected formulas), not item content. The original brief for O to Q was not saved, so I reconstructed it. The writer reported using the catalog lister once and one Write call, and no parser or editor. It flagged two items as likely weak: a4 (core inflation, "mensual") and the third step of c8.

## Caveats

- The route reads the request on a blank panel and gets no `before` follow-up context. Sets O to R have no `before` items, so this is untested. Requests that depend on earlier charts ("lo mismo pero...") only work when the text carries the reference.
- The writer prompt was tuned on sets Q and P. Set R is the only unseen number.
- The model never sees data. Only the formula leaves the worker, after parse, id and evaluation checks. Those checks catch bad syntax and unknown ids but not a formula that computes the wrong thing (#23).
- The evaluator is spelling-sensitive (fractions against ×100, `(a - b) / b` against `a / b - 1`). Some of the 28 partials are semantically right, as listed above.
- Clef 2 as arbiter prefers the written formula whenever it exists and differs. In R it chose it 27 times: 12 graded right, 7 semantically right but graded partial, 7 partial because the formula is not what was asked, and 1 wrong (#23).
- A chart "marks" such as bars cannot be written. They stay on the words reading.
- The worker on port 8791 was started by another session, not by me. I did not stop it, and it hot-reloaded my code.
