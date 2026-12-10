import { createFileRoute } from "@tanstack/react-router";

/** The scanned signature image printed on the card back. Public, like the card itself; nothing else is served here. */
export const Route = createFileRoute("/api/card-signature")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const { cardSignatureImage } = await import("@/lib/pad/store.server");
          const img = await cardSignatureImage();
          if (!img) return new Response(null, { status: 404 });
          return new Response(img.bytes as unknown as BodyInit, {
            status: 200,
            headers: {
              "content-type": img.mime,
              "cache-control": "public, max-age=300",
              "x-content-type-options": "nosniff",
              "content-disposition": "inline",
            },
          });
        } catch {
          return new Response(null, { status: 404 });
        }
      },
    },
  },
});
