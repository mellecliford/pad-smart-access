// Demo build only: run each server function directly in the browser instead of
// sending it to a server. Same validators and handlers as production.
import { ensureDemoReady, DEMO_USER_ID } from "./seed";
type Fn = (opts: { data?: unknown }) => Promise<any>;
export function createServerFn(_opts?: unknown) {
  let validate: ((raw: unknown) => unknown) | null = null;
  const builder: any = {
    middleware() { return builder; },
    validator(v: (raw: unknown) => unknown) { validate = v; return builder; },
    inputValidator(v: (raw: unknown) => unknown) { validate = v; return builder; },
    handler(h: (ctx: { data: unknown; context: { userId: string } }) => Promise<unknown>): Fn {
      return async (opts = {}) => {
        await ensureDemoReady();
        const data = validate ? validate(opts?.data) : opts?.data;
        // structuredClone mimics the network boundary (no shared references).
        return structuredClone(await h({ data, context: { userId: DEMO_USER_ID } }));
      };
    },
  };
  return builder;
}

// Start preparing the in-browser database as soon as the app loads.
if (typeof window !== "undefined") setTimeout(() => { ensureDemoReady().catch(() => undefined); }, 0);
