import { match } from "ts-pattern";

import type { Sequenced } from "../../../wire/events.ts";
import { HistoryKind, type HistoryBound, type HistoryQuery } from "../../../wire/ircv3.ts";
import type { ChannelStore } from "./store.ts";

const END = Number.MAX_SAFE_INTEGER;

// Messages strictly after a bound are those with seq above this; null for an unknown msgid.
function afterSeq(store: ChannelStore, bound: HistoryBound): number | null {
  return "msgid" in bound ? store.seqOf(bound.msgid) : store.seqAt(bound.at);
}

// Messages strictly before a bound are those with seq below this.
function beforeSeq(store: ChannelStore, bound: HistoryBound): number | null {
  return "msgid" in bound ? store.seqOf(bound.msgid) : store.seqAt(bound.at - 1) + 1;
}

// One CHATHISTORY query against a channel's history, oldest first (https://ircv3.net/specs/extensions/chathistory).
export function queryHistory(store: ChannelStore, query: HistoryQuery): readonly Sequenced[] {
  const { limit } = query;

  return match(query)
    .with({ kind: HistoryKind.Latest }, ({ after: bound }) => {
      const after = bound === null ? 0 : afterSeq(store, bound);

      return after === null ? [] : store.messages({ after, before: END, limit, newest: true });
    })
    .with({ kind: HistoryKind.Before }, ({ bound }) => {
      const before = beforeSeq(store, bound);

      return before === null ? [] : store.messages({ after: 0, before, limit, newest: true });
    })
    .with({ kind: HistoryKind.After }, ({ bound }) => {
      const after = afterSeq(store, bound);

      return after === null ? [] : store.messages({ after, before: END, limit, newest: false });
    })
    .with({ kind: HistoryKind.Around }, ({ bound }) => {
      const center = afterSeq(store, bound);

      if (center === null) return [];

      // The reference message (or the last one before the time) and older fill half, newer ones the rest.
      const older = store.messages({ after: 0, before: center + 1, limit: Math.ceil(limit / 2), newest: true });

      return [...older, ...store.messages({ after: center, before: END, limit: limit - older.length, newest: false })];
    })
    .with({ kind: HistoryKind.Between }, (between) => {
      const from = afterSeq(store, between.from);
      const to = afterSeq(store, between.to);

      if (from === null || to === null) return [];

      // BETWEEN runs from `from` towards `to` in either direction, so a limit keeps the messages nearest `from`.
      if (from <= to) {
        const before = beforeSeq(store, between.to);

        return before === null ? [] : store.messages({ after: from, before, limit, newest: false });
      }

      const before = beforeSeq(store, between.from);

      return before === null ? [] : store.messages({ after: to, before, limit, newest: true });
    })
    .exhaustive();
}
