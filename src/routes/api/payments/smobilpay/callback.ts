import { createFileRoute } from "@tanstack/react-router";

/**
 * Smobilpay status callback. The body is treated only as a hint: the server
 * re-checks the payment with verifytx before anything changes. The response is
 * always an empty 200 so the endpoint reveals nothing.
 */
export const Route = createFileRoute("/api/payments/smobilpay/callback")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await request.text()).slice(0, 4096);
          const { smobilpayCallback } = await import("@/lib/pad/store.server");
          await smobilpayCallback(request.headers, body);
        } catch {
          /* never leak errors to the caller */
        }
        return new Response(null, { status: 200 });
      },
    },
  },
});
