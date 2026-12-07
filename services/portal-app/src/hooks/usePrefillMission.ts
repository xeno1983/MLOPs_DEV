import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";

/** `?mission=` を初回だけフォームへ流し込む（データタブからの導線用）。 */
export function usePrefillMission(
  setMissionId: (id: string | null) => void,
  availableIds?: string[],
) {
  const [params] = useSearchParams();
  const applied = useRef(false);

  useEffect(() => {
    if (applied.current) return;
    const q = (params.get("mission") || "").trim();
    if (!q) return;
    if (availableIds && availableIds.length && !availableIds.includes(q)) return;
    setMissionId(q);
    applied.current = true;
  }, [params, availableIds, setMissionId]);
}
