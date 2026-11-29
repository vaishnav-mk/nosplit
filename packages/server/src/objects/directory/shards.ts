// The user index (WHO masks, LUSERS) is split over USER_SHARDS Directory objects by nick, so registrations, NICK
// and AWAY don't all write to one object. Channels (LIST) stay in the "directory" object.
export const USER_SHARDS = 16;

export const USER_SHARD_NAMES = Array.from({ length: USER_SHARDS }, (_, index) => `users:${index}`);

// FNV-1a over the folded nick: stable across isolates and deploys, which is all a shard key needs.
export function userShard(folded: string): string {
  let hash = 0x811c9dc5;

  for (let index = 0; index < folded.length; index += 1) hash = Math.imul(hash ^ folded.charCodeAt(index), 0x01000193) >>> 0;

  return USER_SHARD_NAMES[hash % USER_SHARDS] ?? "users:0";
}
