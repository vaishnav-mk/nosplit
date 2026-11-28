// Sessions per relay before the region gets another relay.
export const TARGET_SESSIONS = 1000;

// How many relays a region needs for the load reported. Never shrinks: removing a relay needs draining first.
export function relaysNeeded(current: number, sessions: number): number {
  return Math.max(current, Math.ceil(sessions / TARGET_SESSIONS));
}
