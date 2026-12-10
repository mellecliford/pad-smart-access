import { z } from "zod";

/** Purchase-wizard position kept in the URL so a refresh lands on the same step and selection. */
export const wizardSearchSchema = z.object({
  step: z.coerce.number().int().min(0).max(4).optional().catch(undefined),
  service: z.string().max(40).optional().catch(undefined),
  term: z.enum(["day", "week", "month"]).optional().catch(undefined),
  days: z.coerce.number().int().min(1).max(90).optional().catch(undefined),
  item: z.string().max(80).optional().catch(undefined),
  band: z.enum(["0_12", "12_24", "24_48"]).optional().catch(undefined),
  extra: z.coerce.number().int().min(0).max(20).optional().catch(undefined),
});
export type WizardSearch = z.infer<typeof wizardSearchSchema>;
