import { ChannelMode } from "../../../shared/irc/limits.ts";
import { log } from "../../../shared/log.ts";
import { redial } from "../../../shared/net/version.ts";
import type { Topic } from "../../../wire/events.ts";
import type { Directory } from "../../directory/directory.ts";
import { Setting, type ChannelStore } from "../store/store.ts";

// LIST shows +s and +p channels to members only.
const SECRET_MODES = [ChannelMode.Secret, ChannelMode.Private];

// What LIST shows of a channel, sent to Directory as it is now; an empty channel is removed. Reads counts, not the
// member list: a big channel publishes on every join.
export async function publishListing(directory: DurableObjectStub<Directory>, store: ChannelStore, folded: string): Promise<void> {
  const name = store.setting(Setting.Name) ?? folded;
  const users = store.count();
  const raw = store.setting(Setting.Topic);
  const topic: Topic | null = raw === null ? null : JSON.parse(raw);
  const modes = store.setting(Setting.Modes) ?? "";

  // Relays answer NAMES, TOPIC, MODE and messages for names Directory doesn't list without asking the channel, so a
  // lost update would hide a live channel: two more tries.
  try {
    await redial(async () => {
      if (users === 0) await directory.remove(name);
      else await directory.update({ name, users, topic: topic?.text ?? "", secret: SECRET_MODES.some((mode) => modes.includes(mode)) });
    });
  } catch (error) {
    log("directory_failed", { channel: folded, error: String(error) });
  }
}
