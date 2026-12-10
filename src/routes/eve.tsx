import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/eve")({ component: Eve });

function Eve() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center bg-white px-6 text-[#0A2844]">
      <p className="font-mono text-xs tracking-[0.22em] text-[#5c6b7a]">DOUALA</p>
      <h1 className="mt-2 font-display text-3xl">eveOps Group</h1>
      <p className="mt-4 text-base leading-relaxed">This service was designed and built by eveOps Group.</p>
    </main>
  );
}
