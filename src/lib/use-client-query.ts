import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

/** Runs after mount, so a staff server function is not called during server render. */
export function useClientQuery<T>(queryKey: unknown[], queryFn: () => Promise<T>) {
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(true); }, []);
  return useQuery({ queryKey, queryFn, enabled: on });
}
