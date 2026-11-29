import type { Message } from "@nosplit/protocol";

import type { NetworkEvent } from "../../wire/events.ts";
import type { ReplyOf, RequestKind, RequestOf } from "../../wire/frames.ts";
import type { ClientView } from "../output/renderers.ts";
import type { SessionState } from "./state.ts";

export interface ServerInfo {
  readonly name: string;
  readonly network: string;
  readonly version: string;
  readonly created: string;
}

export const StandardReply = { Fail: "FAIL", Warn: "WARN", Note: "NOTE" } as const;

export type StandardReply = (typeof StandardReply)[keyof typeof StandardReply];

// What a command handler can do. Handlers never format lines by hand.
export interface Context {
  readonly state: SessionState;
  readonly server: ServerInfo;
  readonly view: ClientView;
  // A numeric to this client: the nick (or "*") goes first, the server is the source.
  numeric(code: string, ...params: readonly string[]): void;
  send(message: Message): void;
  // IRCv3 standard replies (https://ircv3.net/specs/extensions/standard-replies): FAIL/WARN/NOTE <command> <code> [context...] <description>.
  standard(type: StandardReply, command: string, code: string, ...params: readonly string[]): void;
  // Renders an event for this client once, the same way relayed events are.
  deliver(event: NetworkEvent): void;
  request<K extends RequestKind>(kind: K, body: RequestOf<K>): Promise<ReplyOf<K>>;
  // Finishes registration if NICK, USER and CAP END are all in.
  register(): Promise<void>;
  quit(reason: string): Promise<void>;
}
