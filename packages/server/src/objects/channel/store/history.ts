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

  if (query.kind === HistoryKind.Latest) {
    const after = query.after === null ? 0 : afterSeq(store, query.after);

    return after === null ? [] : store.messages({ after, before: END, limit, newest: true });
  }

  if (query.kind === HistoryKind.Before) {
    const before = beforeSeq(store, query.bound);

    return before === null ? [] : store.messages({ after: 0, before, limit, newest: true });
  }

  if (query.kind === HistoryKind.After) {
    const after = afterSeq(store, query.bound);

    return after === null ? [] : store.messages({ after, before: END, limit, newest: false });
  }

  if (query.kind === HistoryKind.Around) {
    const center = afterSeq(store, query.bound);

    if (center === null) return [];

    // The reference message (or the last one before the time) and older fill half, newer ones the rest.
    const older = store.messages({ after: 0, before: center + 1, limit: Math.ceil(limit / 2), newest: true });

    return [...older, ...store.messages({ after: center, before: END, limit: limit - older.length, newest: false })];
  }

  const from = afterSeq(store, query.from);
  const to = afterSeq(store, query.to);

  if (from === null || to === null) return [];

  // BETWEEN runs from `from` towards `to` in either direction, so a limit keeps the messages nearest `from`.
  if (from <= to) {
    const before = beforeSeq(store, query.to);

    return before === null ? [] : store.messages({ after: from, before, limit, newest: false });
  }

  const before = beforeSeq(store, query.from);

  return before === null ? [] : store.messages({ after: to, before, limit, newest: true });
}
