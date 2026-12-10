// Static demo build: the whole app, including the real backend logic and an
// embedded Postgres (PGlite, stored in the browser's IndexedDB), runs in the
// visitor's browser. For hosts that only serve static files. Build with
//   npm run build:demo     ->  demo-site/
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

function demoSwap(): Plugin {
  const map: Record<string, string> = {
    "@/lib/pad/api": r("./demo/gen/api.ts"),
    "@/lib/auth/use-current-user": r("./demo/use-current-user.demo.ts"),
    "node:crypto": r("./demo/crypto-shim.ts"),
  };
  return {
    name: "pad:demo-swap",
    enforce: "pre",
    resolveId(id) {
      if (id === "node:crypto" && this.environment?.name !== "client") return null;
      return map[id] ?? null;
    },
  };
}

export default defineConfig({
  resolve: { tsconfigPaths: true, alias: [
    { find: /^@\/lib\/pad\/api$/, replacement: r("./demo/gen/api.ts") },
    { find: /^@\/lib\/auth\/use-current-user$/, replacement: r("./demo/use-current-user.demo.ts") },
    { find: /^@\//, replacement: r("./src/") },
  ] },
  define: { "import.meta.env.VITE_AUTH_ENABLED": JSON.stringify("false") },
  optimizeDeps: { exclude: ["@electric-sql/pglite"] },
  plugins: [
    demoSwap(),
    tailwindcss(),
    tanstackStart({ spa: { enabled: true } }),
    nitro({ preset: "node-server" }),
    viteReact(),
  ],
});
