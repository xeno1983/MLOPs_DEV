import { useCallback, useState } from "react";
import { catalogApi } from "@/api/client";
import type { JobResultView } from "@/components/ops/ResultPanel";

function parseResult(raw: unknown): JobResultView["result"] {
  if (!raw) return null;
  if (typeof raw === "object") return raw as JobResultView["result"];
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as JobResultView["result"];
    } catch {
      return null;
    }
  }
  return null;
}

export function useCatalogJob() {
  const [jobId, setJobId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<JobResultView | null>(null);
  const [lastCall, setLastCall] = useState<{ path: string; body?: unknown } | null>(null);

  const reset = useCallback(() => {
    setJobId(null);
    setError(null);
    setResult(null);
  }, []);

  const run = useCallback(async (path: string, body?: unknown) => {
    setLoading(true);
    setError(null);
    setResult(null);
    setLastCall({ path, body });
    try {
      const res = await catalogApi.post<{ job_id?: string }>(path, body);
      if (!res.job_id) {
        throw new Error("job_id が返りませんでした");
      }
      setJobId(res.job_id);
      return res.job_id;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      setLoading(false);
      throw e;
    }
  }, []);

  const onJobDone = useCallback((job: Record<string, unknown>) => {
    setLoading(false);
    setResult({
      status: String(job.status || ""),
      error: (job.error as string | undefined) || null,
      result: parseResult(job.result_json),
    });
  }, []);

  const retry = useCallback(async () => {
    if (!lastCall) return;
    await run(lastCall.path, lastCall.body);
  }, [lastCall, run]);

  return { jobId, loading, error, result, run, retry, reset, onJobDone, setError };
}
