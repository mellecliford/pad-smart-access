import { lazy, Suspense, useEffect, useState } from "react";

const ReactQueryDevtools = lazy(() =>
  import("@tanstack/react-query-devtools/production").then((mod) => ({
    default: mod.ReactQueryDevtools,
  })),
);

/** Staff-only. Loaded in the browser after paint, including the production build. */
export function QueryDevtools() {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  if (!ready) return null;
  return (
    <Suspense fallback={null}>
      <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />
    </Suspense>
  );
}
