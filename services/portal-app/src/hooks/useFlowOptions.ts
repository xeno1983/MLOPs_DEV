import { useCallback, useEffect, useState } from "react";
import { catalogApi, type FlowOptions } from "@/api/client";

export function useFlowOptions() {
  const [options, setOptions] = useState<FlowOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const opts = await catalogApi.flowOptions();
      setOptions(opts);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { options, error, loading, refresh };
}
