# @nosplit/protocol

IRC protocol helpers. Browser-safe, no dependencies, everything exported from `src/index.ts`.
The API is fixed by `docs/contracts/protocol.md`.

| Module | Exports |
|---|---|
| `message.ts` | `Message`, `Tags`, `parse(line)` (null if malformed), `format(message)` (throws `RangeError` on params that cannot be one line), `message(command, params, source?, tags?)` |
| `tags.ts` | `escapeTagValue`, `unescapeTagValue`, `parseTags`, `formatTags` |
| `source.ts` | `Source`, `parseSource("nick!user@host")` (null for server names), `formatSource` |
| `casemap.ts` | `Casemapping` (`"ascii"`, `"rfc1459"`), `fold(value, casemapping = "ascii")` |
| `mask.ts` | `matchMask(mask, subject, casemapping?)` with `*` and `?`, `completeMask("nick")` gives `"nick!*@*"` |
| `modes.ts` | `ModeSpec`, `DEFAULT_MODE_SPEC`, `parseModes(modes, args, spec)`, `formatModes(changes)` gives `["+o-v", "a", "b"]` |
| `numerics.ts` | `RPL`, `ERR`: every numeric in modern.ircdocs.horse plus WHOX, CAP and MONITOR, as literal types |
| `isupport.ts` | `isupportLines(tokens)`: chunks of 13 tokens per `005` |
| `validate.ts` | `isValidNick(nick, max)`, `isChannelName(name, chantypes, max)` |
| `text.ts` | `utf8Length`, `splitText(text, maxBytes)` on code point boundaries, preferring spaces |
| `ctcp.ts` | `Ctcp`, `parseCtcp("\x01ACTION waves\x01")`, `formatCtcp` |
| `formatting.ts` | `Span`, `parseFormatting`, `stripFormatting`, `HEX_COLOUR` (offset for `\x04` hex colours in `fg`/`bg`) |

```ts
import { ERR, format, message, parse } from "@nosplit/protocol";

const msg = parse("@time=2024-01-01T00:00:00Z :n!u@h PRIVMSG #chan :hello there");
format(message(ERR.NOSUCHNICK, ["me", "them", "No such nick/channel"], "irc.example"));
// ":irc.example 401 me them :No such nick/channel"
```

Tests: `npx vitest run packages/protocol`. Parser cases come from the ircdocs parser tests, see
`test/fixtures/README.md`.
