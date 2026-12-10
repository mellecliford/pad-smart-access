import { useEffect, useState } from "react";
import { getPublicConfig } from "@/lib/pad/api";

export type PaymentMode = "simulation" | "api_test" | "live";

/** Current payment mode as published by the server (null until loaded). */
export function usePaymentMode(): PaymentMode | null {
  const [mode, setMode] = useState<PaymentMode | null>(null);
  useEffect(() => {
    getPublicConfig()
      .then((c) => setMode(((c as { paymentMode?: PaymentMode }).paymentMode ?? "simulation") as PaymentMode))
      .catch(() => undefined);
  }, []);
  return mode;
}
