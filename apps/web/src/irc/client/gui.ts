import { startList } from "../handlers/lookups.ts";
import { startWhois } from "../handlers/whois.ts";
import { idOf } from "../state/state.ts";
import { line, type IrcClient } from "./client.ts";

/** Requests the GUI makes; their replies fold into state for dialogs instead of printing lines. */
export function requestWhois(client: IrcClient, nick: string): void {
  client.store.set(startWhois(client.store.get(), nick));
  client.send(line("WHOIS", nick));
}

export function requestList(client: IrcClient): void {
  client.store.set(startList(client.store.get()));
  client.send(line("LIST"));
}

export function watchNick(client: IrcClient, nick: string): void {
  client.send(line("MONITOR", "+", nick));
}

export function unwatchNick(client: IrcClient, nick: string): void {
  const monitor = new Map(client.store.get().monitor);
  monitor.delete(idOf(client.store.get(), nick));
  client.store.set({ ...client.store.get(), monitor });
  client.send(line("MONITOR", "-", nick));
}
