import { createFileRoute } from "@tanstack/react-router";
import { PublicShell } from "@/components/pad/shell";
import { purchase } from "@/lib/pad/api";
import { wizardSearchSchema } from "@/lib/pad/wizard-search";

import { PurchaseWizard } from "@/components/pad/purchase";

export const Route = createFileRoute("/buy")({
  validateSearch: wizardSearchSchema,
  component: Buy,
});

function Buy() {
  return (
    <PublicShell>
      <PurchaseWizard draftKey="buy" submit={(data) => purchase({ data })} />
    </PublicShell>
  );
}
