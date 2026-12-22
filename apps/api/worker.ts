// The API Worker's entry (wrangler `main`). @opennextjs/cloudflare generates a
// worker that exports only `fetch`; this keeps that handler, as the adapter's
// custom-worker guide describes
// (https://opennext.js.org/cloudflare/howtos/custom-worker).
//
// Upstream's vercel.json ran GET /cron/keep-alive once a day. TickerDO's alarm
// (ticker.ts), daily at 00:00 UTC, runs the same route through the same fetch
// handler, so the route stays the one place the work is. Not a Cron Trigger:
// stage and prod would cost two of the free plan's five per account. The
// `scheduled` handler is kept, so a trigger added on a paid account still
// works.
// @ts-ignore -- `.open-next/worker.js` is generated at build time (an
// expect-error directive would be unused once it exists)
import { default as handler } from "./.open-next/worker.js";

import {
  type AlarmStorage,
  dailyAtMidnightUtc,
  maybeEnsureTicker,
  tick,
  tickerFetch,
} from "./ticker";

// A Worker module exports handlers and classes only, so the path is not exported.
const KEEP_ALIVE_PATH = "/cron/keep-alive";

async function keepAlive(env: CloudflareEnv, ctx: ExecutionContext) {
  const response = await handler.fetch(
    new Request(`https://cron.internal${KEEP_ALIVE_PATH}`, {
      headers: { "user-agent": "cloudflare-cron" },
    }),
    env,
    ctx
  );
  if (!response.ok) {
    throw new Error(`${KEEP_ALIVE_PATH} answered ${response.status}`);
  }
}

/** The keep-alive's clock: a Durable Object alarm, daily at 00:00 UTC. */
export class TickerDO {
  constructor(
    private readonly state: {
      storage: AlarmStorage;
      waitUntil(promise: Promise<unknown>): void;
    },
    private readonly env: CloudflareEnv
  ) {}

  fetch(request: Request): Promise<Response> {
    return tickerFetch(this.state.storage, dailyAtMidnightUtc, request);
  }

  alarm(): Promise<void> {
    const ctx: ExecutionContext = {
      waitUntil: (promise) => this.state.waitUntil(promise),
      passThroughOnException: () => {},
    };
    return tick(this.state.storage, dailyAtMidnightUtc, Date.now(), () =>
      keepAlive(this.env, ctx)
    );
  }
}

const worker = {
  fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext) {
    maybeEnsureTicker(env.TICKER, ctx);
    return handler.fetch(request, env, ctx);
  },
  async scheduled(
    _controller: ScheduledController,
    env: CloudflareEnv,
    ctx: ExecutionContext
  ) {
    await keepAlive(env, ctx);
  },
} satisfies ExportedHandler<CloudflareEnv>;

export default worker;
