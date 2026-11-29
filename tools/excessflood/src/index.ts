import * as v from "valibot";
import { PlanSchema } from "./plan.ts";

export { Conductor } from "./conductor.ts";

export { Squad } from "./squad.ts";

export { Swarm } from "./swarm.ts";

// Optional: the target's LOADTEST_TOKEN, so binding-mode bots can say which region they stand in for.
declare global {
  interface Env {
    readonly LOADTEST_TOKEN?: string;
  }
}

const encoder = new TextEncoder();

export default {
  async fetch(request, env): Promise<Response> {
    const given = encoder.encode(request.headers.get("Authorization") ?? "");
    const wanted = encoder.encode(`Bearer ${env.FLOOD_TOKEN}`);
    const authorized = env.FLOOD_TOKEN.length > 0 && given.byteLength === wanted.byteLength && crypto.subtle.timingSafeEqual(given, wanted);

    if (!authorized) return new Response("unauthorized\n", { status: 401 });

    const conductor = env.CONDUCTOR.getByName("conductor");
    const route = `${request.method} ${new URL(request.url).pathname}`;

    if (route === "POST /run") {
      const body = await request.json().catch(() => null);
      const plan = v.safeParse(PlanSchema, body);

      if (!plan.success) return Response.json({ error: v.flatten(plan.issues) }, { status: 400 });

      return Response.json(await conductor.run(plan.output));
    }

    if (route === "GET /status") return Response.json(await conductor.status());

    if (route === "POST /stop") return Response.json(await conductor.stop());

    return new Response("POST /run, GET /status, POST /stop\n", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
