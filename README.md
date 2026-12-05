# warranty-failure-analyzer-js

[![ci](https://github.com/andrew-myers-collab/warranty-failure-analyzer-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/warranty-failure-analyzer-js/actions/workflows/ci.yml)

Repair shops record the parts they use in one file. The warranty desk records claims in another. Nobody sees which part fails most often on which model. This tool joins repair lines to claims by serial number, cleans the data with eight named checks, and ranks failure rates by part, by model, and by part within model. It uses Wilson confidence intervals and flags pairs that fail unusually often or early. It counts and ranks. It does not decide a recall or a corrective action. This is a JavaScript (Node) port of `warranty-failure-analyzer`, which is written in Python.

## Quick start

Node 20 or later. No packages to install.

```
node bin/cli.js demo
node bin/cli.js audit --dir samples
node bin/cli.js rank --dir samples --by part-model --top 5
node bin/cli.js flags --dir samples
node --test
```

Options for all commands: `--dir D` (required), `--asof YYYY-MM-DD` (default: latest `claim_date`), `--warranty-days N` (default 365).
`rank` also takes `--by part|model|part-model`, `--top N`, and `--json OUT`.

Exit codes: `audit` returns 1 if any check fires. `flags` returns 1 if any flag fires. `rank` returns 0. `demo` returns 0.
Any command returns 2 for a missing file, a missing column (`SCHEMA001 file column`), a bad date (`SCHEMA002`), or a usage error.

## File formats

UTF-8 CSV with a header row. Dates are `YYYY-MM-DD`. Extra columns are ignored.

| File | Columns | Example |
|---|---|---|
| `shipments.csv` | `serial,model,ship_date` | `S000001,MDL-A,2026-01-15` |
| `model_parts.csv` | `model,part` | `MDL-A,P-MOTOR` |
| `claims.csv` | `claim_id,serial,claim_date` | `C00001,S000001,2026-05-02` |
| `repair_lines.csv` | `serial,part,qty,repair_date` | `S000001,P-MOTOR,1,2026-05-06` |

A repair line belongs to the claim with the same serial and the latest `claim_date` on or before `repair_date`. The tool joins on serial only, never on claim ID. `days_in_service = claim_date - ship_date`.

## Checks

Rules run in this order. Each row gets at most one reason: the first rule that fires. Excluded rows are counted, not hidden.

| Order | ID | Meaning | Action |
|---|---|---|---|
| 1 | DATA001 | Duplicate claim (same serial and claim date as an earlier claim) | Drop the later claim |
| 2 | JOIN003 | Serial is not in `shipments.csv` (claim or line) | Drop the row |
| 3 | DATE001 | `claim_date` is before `ship_date` | Drop the claim |
| 4 | WARR001 | `days_in_service` is above `--warranty-days` | Drop the claim |
| 5 | (none) | Line of a dropped claim | Drop the line. Reported as `lines_dropped_with_claim` |
| 6 | JOIN001 | Line has no matching claim | Drop the line |
| 7 | JOIN002 | Valid claim has no repair line at all | Keep the claim. Report only. Computed before rules 8 and 9 |
| 8 | DATA002 | Line part is not listed for the unit's model | Drop the line |
| 9 | DATA003 | `qty` is not a whole number of 1 or more | Drop the line |

## Formulas

- `exposed_units(model)` = shipped serials of that model with `ship_date <= asof`.
- `exposed_units(part)` = sum of `exposed_units(model)` over the models that list the part.
- `failed_units(part, model)` = distinct serials of that model with at least one kept line for that part.
- `failed_units(model)` = distinct serials of that model with at least one kept claim.
- `rate = failed_units / exposed_units`. `per_1000 = 1000 * rate`.
- Wilson 95% interval (z = 1.96), clamped to 0..1.
- Rank by rate (high first), then failed units (high first), then key (A to Z).
- RATE001: for a part-model pair with 5 or more failed units, it fires when `rate >= 2 * ref_rate` and the Wilson low is above `ref_rate`. `ref_rate` is the rate of the other models that list the same part. With no other model, the tool prints a RATE002 note.
- EARLY001: for a pair with 5 or more failed units, it fires when more than half of the failed serials have an earliest claim at 90 days in service or less.

These rates are cumulative incidence: the share of exposed units that failed at least once. They are not time-based failure rates.

## Sample output

From `node bin/cli.js demo` (the audit part is cut here):

```
$ rank --dir samples --by part-model --top 5
rank  key              failed  exposed    rate  per_1000  wilson_low  wilson_high
   1  P-BOARD / MDL-B      36      300  12.00%     120.0        8.8%        16.2%
   2  P-PUMP / MDL-A       11      424   2.59%      25.9        1.5%         4.6%
   3  P-BOARD / MDL-C       6      300   2.00%      20.0        0.9%         4.3%
   4  P-MOTOR / MDL-B       6      300   2.00%      20.0        0.9%         4.3%
   5  P-PUMP / MDL-C        6      300   2.00%      20.0        0.9%         4.3%

$ flags --dir samples
RATE001  P-BOARD / MDL-B  rate 12.00%  ref 1.93%  wilson low 8.8%
EARLY001  P-VALVE / MDL-C  share 83%

Summary: audit exit 1, rank exit 0, flags exit 1.
```

## Design notes

- `src/load.js` reads the CSV files, `src/analyze.js` holds the checks, rates, ranking, and flags, `src/format.js` holds the text and JSON output, `src/cli.js` runs the commands. The code has no dependencies.
- Dates are whole day numbers, so no time zone can change a result.
- Comparisons that decide a rule use integer arithmetic (`BigInt`): the rank order and the RATE001 rate test are exact, as in the original.
- Text and JSON numbers round half to even on the exact value, as Python does. `62.5%` prints as `62%` with 0 digits, like the original.
- The JSON file has the same layout as the original (2-space indent, `1.0` for whole floats).
- Golden files in `golden/` come from the Python original. The tests compare the port output with them, text for text.

## Differences from the original

- Added the command `demo`. It runs `audit`, `rank --top 5`, and `flags` on `samples/` and exits 0.
- Not ported: `tools/gen_samples.py` (the sample generator). The sample files are copies of the files that the original writes (`samples/expected.json` is copied too).
- Usage errors: the message text differs from the Python `argparse` text. The exit code is 2, as in the original. Abbreviated option names (for example `--war`) are not accepted. `--opt=value` is accepted.
- Sort of equal keys compares UTF-16 code units, not code points. This differs only for characters outside the basic plane.
- No HTML, SVG, or web output. The original has none.

## Limits

- No censoring and no time-at-risk. A unit shipped last week counts the same as a unit shipped a year ago.
- No Weibull or life models, no cost analysis, no charts.
- `--asof` filters shipments only. It does not remove claims dated after it.
- The Wilson interval assumes independent units. It does not adjust for many pairs tested at once.
- The tool is an aid for analysis. It does not make a user compliant with any standard.

## References

- E. B. Wilson, "Probable inference, the law of succession, and statistical inference," J. Am. Stat. Assoc. 22 (1927).

All data is synthetic.

## License

MIT. See [LICENSE](LICENSE).
