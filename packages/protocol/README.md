# @nosplit/protocol

IRC protocol helpers for the server, the web client and the tools. Browser-safe, with no dependencies.

```ts
import { ERR, format, message, parse } from "@nosplit/protocol";

parse("@time=2024-01-01T00:00:00Z :n!u@h PRIVMSG #chan :hello there");
format(message(ERR.NOSUCHNICK, ["me", "them", "No such nick/channel"], "irc.example"));
// ":irc.example 401 me them :No such nick/channel"
```

It covers lines and tags, sources, casemapping, masks, mode strings, every numeric in modern.ircdocs.horse, ISUPPORT,
nick and channel validation, UTF-8 splitting, CTCP, mIRC formatting, and `assert`/`defined` for invariants. The parser
is tested against the [ircdocs parser tests](https://github.com/ircdocs/parser-tests) (`test/fixtures`).
