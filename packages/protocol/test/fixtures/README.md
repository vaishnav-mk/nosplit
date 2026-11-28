# Fixtures

JSON conversions of the ircdocs parser tests, https://github.com/ircdocs/parser-tests,
commit `6b417e666de20ba677b14e0189213b3706009df6` (2023-05-29), `tests/*.yaml` converted with
PyYAML (`yaml.safe_load` then `json.dump`), content unchanged.

Licence: CC0 1.0 (public domain dedication, see the upstream `LICENSE`). Some msg-split/msg-join
vectors originate from grawity (WTFPL v2), Mozilla (public domain) and Sadie's ircparser-ruby, as
noted in the upstream file headers.

| File | Used by | Notes |
|---|---|---|
| `msg-split.json` | `message.test.ts` (parse) | Verbs compared uppercased: the contract uppercases `Message.command`. |
| `msg-join.json` | `message.test.ts` (format) | Our output must be one of `matches`. Messages are built as literals so the verb case is kept. |
| `userhost-split.json` | `source.test.ts` | Missing atoms compare as `""`. Also checked: `formatSource` gives back the input. |
| `mask-match.json` | `mask.test.ts` | All cases. |

`validate-hostname.yaml` was not converted: the protocol contract has no hostname validator.
No case in the converted files is skipped.
