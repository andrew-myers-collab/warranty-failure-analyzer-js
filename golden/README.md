# Golden files

Each folder holds `input/` (the four CSV files) and `expected.json`. The expected file lists the commands that
were run and, for each, the exit code, the exact standard output, and (for `--json`) the exact JSON text.

All outputs come from the Python original `warranty-failure-analyzer`, run on these inputs. Nothing is invented.

| Case | Purpose |
|---|---|
| `sample` | The shipped synthetic sample with planted defects (all eight checks fire, RATE001 and EARLY001 fire). |
| `clean` | Small clean data set. No check fires. |
| `edge` | One model lists the part (RATE002), a BOM, padded headers, CRLF, quoted and extra columns, every check fires, odd quantities. |
| `empty` | Header-only files. |
| `ties` | Equal rates, a share of exactly 50% and 62.5%, a rate of exactly twice the reference. |

`errors.json` holds input errors (exit 2, exact stderr text) and usage errors (exit 2).
`@DIR` in a message stands for the temporary folder of the test.
