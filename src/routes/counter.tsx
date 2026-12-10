import { createFileRoute } from "@tanstack/react-router";
import { staffPageBeforeLoad } from "@/lib/pad/staff-gate";
import { StaffFrame } from "@/components/pad/staff";
import { PurchaseWizard } from "@/components/pad/purchase";
import { purchaseCounter } from "@/lib/pad/api";
import { wizardSearchSchema } from "@/lib/pad/wizard-search";

export const Route = createFileRoute("/counter")({
  beforeLoad: ({ location }) => staffPageBeforeLoad(location),
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }), validateSearch: wizardSearchSchema, component: Counter });

function Counter() {
  return (
    <StaffFrame perm="counter">
      <PurchaseWizard counter draftKey="counter" submit={(data) => purchaseCounter({ data })} />
    </StaffFrame>
  );
}
