import { createFileRoute, Outlet } from "@tanstack/react-router";
import { staffPageBeforeLoad } from "@/lib/pad/staff-gate";
import { StaffFrame } from "@/components/pad/staff";

export const Route = createFileRoute("/admin")({
  beforeLoad: ({ location }) => staffPageBeforeLoad(location),
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: () => (
    <StaffFrame perm="portal">
      <Outlet />
    </StaffFrame>
  ),
});
