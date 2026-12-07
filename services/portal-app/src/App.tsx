import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/AppShell";
import { DashboardPage } from "@/pages/DashboardPage";
import { DataPage } from "@/pages/DataPage";
import { FlowPage } from "@/pages/FlowPage";
import { IssuesPage } from "@/pages/IssuesPage";
import { catalogApi, type DashboardResponse, type PipelineResponse } from "@/api/client";

function PortalRoot() {
  const [pipeline, setPipeline] = useState<PipelineResponse | null>(null);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const pipe = await catalogApi.pipeline();
      setPipeline(pipe);
      try {
        const dash = await catalogApi.dashboard();
        setDashboard(dash);
      } catch (e) {
        // Dashboard is heavy; keep pipeline-driven shell usable.
        console.warn(e);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 15000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const host = dashboard?.host || pipeline?.host;
  const integrations = dashboard?.integrations || pipeline?.integrations;
  const hintTone = error ? "error" : "next";
  const hint = error
    ? `エラー: ${error}`
    : pipeline?.hint
      ? pipeline.hint
      : undefined;

  return (
    <Routes>
      <Route
        element={
          <AppShell
            host={host}
            integrations={integrations}
            hint={hint}
            hintTone={hintTone}
            onRefresh={() => void refresh()}
          />
        }
      >
        <Route index element={<DashboardPage pipeline={pipeline} dashboard={dashboard} />} />
        <Route path="data" element={<DataPage />} />
        <Route
          path="flow"
          element={<FlowPage pipeline={pipeline} host={host} onRefresh={() => void refresh()} />}
        />
        <Route
          path="flow/:stepId"
          element={<FlowPage pipeline={pipeline} host={host} onRefresh={() => void refresh()} />}
        />
        <Route path="issues" element={<IssuesPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter basename="/react">
      <PortalRoot />
    </BrowserRouter>
  );
}
