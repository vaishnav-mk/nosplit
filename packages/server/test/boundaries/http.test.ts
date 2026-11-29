import { describe, expect, it } from "vitest";

import { http } from "../../src/api.ts";

// Workers' crypto.subtle has timingSafeEqual and Node's doesn't; timing doesn't matter in a test.
Object.assign(crypto.subtle, { timingSafeEqual: (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]) });

const TOKEN = "sekrit-token";

const fakeEnv = (token = TOKEN) => ({
  DEBUG_TOKEN: token,
  POOL: { getByName: () => ({ stats: async () => ({ users: 3 }) }) },
  RELAY: {
    getByName: (name: string) => ({
      debug: async () => ({ relay: name }),
      restart: async () => {
        if (name === "broken") throw new Error("boom");
      },
    }),
  },
  CHANNEL: { getByName: (name: string) => ({ debug: async () => ({ channel: name }), restart: async () => undefined }) },
  NICK: { getByName: (name: string) => ({ owner: async () => ({ nick: name }) }) },
  DIRECTORY: { getByName: () => ({ list: async () => [{ name: "#c" }] }) },
  ASSETS: { fetch: async (request: Request) => new Response(`asset ${new URL(request.url).pathname}`) },
});

type Call = { readonly path: string; readonly method?: string; readonly auth?: string; readonly token?: string };

async function call({ path, method = "GET", auth = `Bearer ${TOKEN}`, token }: Call): Promise<[number, string]> {
  const request = new Request(`https://nosplit.test${path}`, { method, headers: auth === "" ? {} : { Authorization: auth } });
  // SAFETY: the routes under test touch only the bindings fakeEnv provides, and none of them uses the context.
  const response = await http(request, fakeEnv(token) as never, {} as ExecutionContext);

  return [response.status, await response.text()];
}

const OBJECTS = "objects: relay, channel, nick, pool, directory";

describe("GET /api/stats", () => {
  it("answers without a token", async () => {
    expect(await call({ path: "/api/stats", auth: "" })).toEqual([200, '{"users":3}']);
  });
});

describe("/api/debug", () => {
  it("is 401 without a token, with a wrong one, in another scheme, or when DEBUG_TOKEN is empty", async () => {
    expect(await call({ path: "/api/debug/relay/r1", auth: "" })).toEqual([401, "unauthorized"]);
    expect(await call({ path: "/api/debug/relay/r1", auth: "Bearer wrong" })).toEqual([401, "unauthorized"]);
    expect(await call({ path: "/api/debug/relay/r1", auth: `Basic ${TOKEN}` })).toEqual([401, "unauthorized"]);
    expect(await call({ path: "/api/debug/relay/r1", auth: "Bearer x", token: "" })).toEqual([401, "unauthorized"]);
    expect(await call({ path: "/api/debug/bogus/x", auth: "" })).toEqual([401, "unauthorized"]);
  });

  it("reads each object; names can hold / and channels and nicks are folded", async () => {
    expect(await call({ path: "/api/debug/relay/relay:apac:0" })).toEqual([200, '{"relay":"relay:apac:0"}']);
    expect(await call({ path: "/api/debug/relay/a/b" })).toEqual([200, '{"relay":"a/b"}']);
    expect(await call({ path: "/api/debug/relay/a%2Fb" })).toEqual([200, '{"relay":"a/b"}']);
    expect(await call({ path: "/api/debug/channel/%23Room" })).toEqual([200, '{"channel":"#room"}']);
    expect(await call({ path: "/api/debug/nick/Alice" })).toEqual([200, '{"nick":"alice"}']);
    expect(await call({ path: "/api/debug/pool" })).toEqual([200, '{"users":3}']);
    expect(await call({ path: "/api/debug/pool/pool" })).toEqual([200, '{"users":3}']);
    expect(await call({ path: "/api/debug/directory/" })).toEqual([200, '[{"name":"#c"}]']);
  });

  it("restarts relays and channels on POST, reporting a failure", async () => {
    expect(await call({ path: "/api/debug/relay/r1/restart", method: "POST" })).toEqual([200, '{"restarted":"r1","error":null}']);
    expect(await call({ path: "/api/debug/channel/%23Room/restart", method: "POST" })).toEqual([200, '{"restarted":"#Room","error":null}']);
    expect(await call({ path: "/api/debug/relay/broken/restart", method: "POST" })).toEqual([200, '{"restarted":"broken","error":"boom"}']);
    expect(await call({ path: "/api/debug/relay/r1/restart" })).toEqual([200, '{"relay":"r1/restart"}']);
  });

  it("is 404 for anything but a known object", async () => {
    expect(await call({ path: "/api/debug/bogus/x" })).toEqual([404, OBJECTS]);
    expect(await call({ path: "/api/debug" })).toEqual([404, OBJECTS]);
    expect(await call({ path: "/api/debug/nick/x/restart", method: "POST" })).toEqual([404, OBJECTS]);
    expect(await call({ path: "/api/debug/relay/%E0%A4%A" })).toEqual([404, OBJECTS]);
  });
});

describe("other paths", () => {
  it("is 404 under /api/", async () => {
    expect(await call({ path: "/api/nope" })).toEqual([404, "not found"]);
    expect(await call({ path: "/api/" })).toEqual([404, "not found"]);
  });

  it("asks for a WebSocket on /irc", async () => {
    expect(await call({ path: "/irc" })).toEqual([426, "IRC over WebSocket: connect with wss"]);
  });

  it("serves everything else from the assets", async () => {
    expect(await call({ path: "/index.html" })).toEqual([200, "asset /index.html"]);
    expect(await call({ path: "/api" })).toEqual([200, "asset /api"]);
  });
});
