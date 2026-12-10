import { createFileRoute } from "@tanstack/react-router";
import { staffPageBeforeLoad } from "@/lib/pad/staff-gate";
import { Security } from "@/routes/security";

export const Route = createFileRoute("/checkpoint")({
  beforeLoad: ({ location }) => staffPageBeforeLoad(location),
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: Security,
});
