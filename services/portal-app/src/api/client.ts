export type HostStatus = {
  alive: boolean;
  detail?: string;
  heartbeat_age_sec?: number | null;
  queued_host_jobs?: number;
  running_host_jobs?: number;
  fix?: string;
};

export type IntegrationInfo = {
  ok: boolean;
  wired?: boolean;
  detail?: string;
  core?: boolean;
};

export type PipelineStep = {
  id: string;
  n: number;
  title: string;
  phase?: string;
  count?: number;
  unit?: string;
  done?: boolean;
  optional?: boolean;
  tool?: string;
  how?: string;
};

export type PipelineResponse = {
  hint?: string;
  hint_step?: string;
  steps?: PipelineStep[];
  phases?: string[];
  host?: HostStatus;
  integrations?: Record<string, IntegrationInfo>;
  latest_job?: { kind?: string; status?: string; job_id?: string; error?: string; result_json?: unknown };
  totals?: Record<string, number>;
};

export type DashboardResponse = {
  updated_at?: string;
  host?: HostStatus;
  integrations?: Record<string, IntegrationInfo>;
  kpis?: Record<string, number>;
  recent?: {
    jobs?: Array<{
      job_id: string;
      kind: string;
      status: string;
      error?: string | null;
      created_at?: string;
      finished_at?: string;
    }>;
    models?: Array<{ model_id: string; name?: string; status?: string; created_at?: string }>;
    missions?: Array<{ mission_id: string; samples?: number; created_at?: string }>;
  };
};

export type JobProgressResponse = {
  job_id?: string;
  kind?: string;
  status?: string;
  runner?: string;
  error?: string | null;
  summary?: string;
  elapsed_sec?: number;
  train?: {
    epochs_done?: number;
    epochs_target?: number;
    latest_ade?: number;
    elapsed_sec?: number;
  };
  started_at?: string;
  created_at?: string;
  finished_at?: string;
};

export type FlowOptions = {
  inbox?: Array<{ mission_id: string; files?: number }>;
  missions?: Array<{
    mission_id: string;
    samples?: number;
    cameras?: number;
    actions?: number;
    labeled?: number;
  }>;
  datasets?: Array<{
    dataset_id: string;
    name?: string;
    task?: string;
    dataset_version_id: string;
    version?: number;
  }>;
  runs?: Array<{
    run_id: string;
    dataset_version_id?: string;
    task?: string;
    stage?: string;
    status?: string;
    metrics_json?: Record<string, unknown>;
  }>;
  models?: Array<{
    model_id: string;
    name?: string;
    version?: string;
    stage?: string;
    status?: string;
    artifact_kind?: string;
  }>;
  autoe2e_rigs?: Array<{ id: string; label?: string }>;
  suggested_task?: string;
};

export type Autoe2eStatus = {
  ok?: boolean;
  checks?: Array<{ name: string; ok: boolean; detail?: string }>;
};

export type MissionAutoe2e = {
  ready?: boolean;
  reasons?: string[];
  frames?: number;
  max_samples?: number;
};

export type EligibleMission = {
  mission_id: string;
  samples?: number;
  cameras?: number;
  actions?: number;
  labeled?: number;
  labeled_class?: number;
  labeled_bbox?: number;
  eligible?: number;
  ready?: boolean;
  reason?: string;
};

export type EligibleSample = {
  sample_id: string;
  mission_id?: string;
  modality?: string;
  label_type?: string | null;
  label?: string | null;
  ts?: string | null;
  object_uri?: string;
  relpath?: string;
  filename?: string;
};

export type EligibleVersion = {
  version_id: string;
  mission_id: string;
  label?: string;
  ready?: boolean;
  reason?: string;
  eligible?: number;
  samples?: number;
  files_truncated?: boolean;
  files?: EligibleSample[];
};

export type DatasetEligible = {
  task: string;
  missions: EligibleMission[];
  samples: EligibleSample[];
  versions?: EligibleVersion[];
  n_missions?: number;
  n_ready?: number;
  n_samples?: number;
  n_versions?: number;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${path} ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`);
  }
  return res.json() as Promise<T>;
}

export type DataMission = {
  mission_id: string;
  vehicle_id?: string | null;
  classification?: string | null;
  samples?: number;
  cameras?: number;
  lidar?: number;
  series?: number;
  labeled?: number;
  ingested?: boolean;
  inbox?: boolean;
  inbox_only?: boolean;
};

export type MissionPreview = {
  mission_id: string;
  ingested?: boolean;
  vehicle_id?: string | null;
  classification?: string | null;
  samples?: number;
  labeled?: number;
  modalities?: Record<string, number>;
  cameras?: Array<{ sample_id: string; modality?: string; ts?: string | null }>;
  topics?: Array<string | { topic?: string; kind?: string; msgtype?: string }>;
  bags?: unknown[];
  series?: Record<string, { points?: Array<Record<string, number>> }>;
  lidar?: { x?: number[]; y?: number[]; z?: number[]; n_points?: number };
};

export type IssueRow = {
  issue_id: string;
  title: string;
  description?: string;
  status: string;
  severity: string;
  category: string;
  model_id: string;
  model_name?: string;
  model_status?: string;
  package_id?: string | null;
  vehicle_id?: string | null;
  assignee?: string | null;
  resolution?: string | null;
  created_at?: string;
  events?: Array<{
    event_id?: string;
    actor?: string;
    action?: string;
    from_status?: string | null;
    to_status?: string | null;
    note?: string | null;
    ts?: string;
  }>;
};

export type IssuesResponse = {
  issues: IssueRow[];
  counts: {
    open?: number;
    in_progress?: number;
    resolved?: number;
    wont_fix?: number;
    duplicate?: number;
    active?: number;
    total?: number;
  };
};

export type DeployedModel = {
  model_id: string;
  name?: string;
  version?: string;
  stage?: string;
  status?: string;
  package_id?: string | null;
  open_issues?: number;
};

export const catalogApi = {
  pipeline: () => api<PipelineResponse>("/pipeline"),
  dashboard: () => api<DashboardResponse>("/dashboard"),
  status: () => api<Record<string, unknown>>("/status"),
  flowOptions: () => api<FlowOptions>("/flow-options"),
  autoe2eStatus: () => api<Autoe2eStatus>("/autoe2e/status"),
  missionAutoe2e: (missionId: string) =>
    api<MissionAutoe2e>(`/missions/${encodeURIComponent(missionId)}/autoe2e`),
  datasetEligible: (task: string, missionId?: string | null) => {
    const q = new URLSearchParams({ task });
    if (missionId) q.set("mission_id", missionId);
    return api<DatasetEligible>(`/datasets/eligible?${q.toString()}`);
  },
  dataMissions: () => api<{ missions: DataMission[] }>("/data/missions"),
  dataMission: (missionId: string) =>
    api<MissionPreview>(`/data/missions/${encodeURIComponent(missionId)}`),
  samples: (limit = 100) =>
    api<
      Array<{
        sample_id: string;
        mission_id?: string;
        vehicle_id?: string | null;
        modality?: string;
        classification?: string;
        object_uri?: string;
        created_at?: string;
      }>
    >(`/samples?limit=${limit}`),
  datasets: () =>
    api<
      Array<{
        dataset_id: string;
        name?: string;
        task?: string;
        dataset_version_id?: string | null;
        version?: number | null;
        stats_json?: Record<string, unknown> | null;
        created_at?: string;
      }>
    >("/datasets"),
  models: () =>
    api<
      Array<{
        model_id: string;
        name?: string;
        version?: string;
        stage?: string;
        status?: string;
        artifact_kind?: string;
        metrics_json?: Record<string, unknown> | null;
        created_at?: string;
      }>
    >("/models"),
  syncList: () =>
    api<{
      items: Array<{
        tx_id: string;
        package_id?: string;
        vehicle_id?: string;
        status?: string;
        bytes_sent?: number | null;
        created_at?: string;
        updated_at?: string;
        model_id?: string | null;
        model_name?: string | null;
        model_status?: string | null;
        target_stage?: string | null;
        size_bytes?: number | null;
      }>;
      counts: Record<string, number>;
    }>("/sync"),
  issues: () => api<IssuesResponse>("/issues"),
  issue: (issueId: string) => api<IssueRow>(`/issues/${encodeURIComponent(issueId)}`),
  createIssue: (body: Record<string, unknown>) =>
    api<IssueRow>("/issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  patchIssue: (issueId: string, body: Record<string, unknown>) =>
    api<IssueRow>(`/issues/${encodeURIComponent(issueId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  deployedModels: () => api<DeployedModel[]>("/models/deployed"),
  carlaStatus: () => api<Record<string, unknown>>("/carla/status"),
  carlaBags: () => api<{ bags?: Array<{ relpath: string; size_bytes?: number }> }>("/carla/bags"),
  carlaRecordHint: () => api<Record<string, unknown>>("/carla/record-hint"),
  jobs: (limit = 40) =>
    api<
      Array<{
        job_id: string;
        kind: string;
        status: string;
        error?: string | null;
        created_at?: string;
        finished_at?: string;
      }>
    >(`/jobs?limit=${limit}`),
  jobProgress: (jobId: string) => api<JobProgressResponse>(`/jobs/${jobId}/progress`),
  job: (jobId: string) => api<Record<string, unknown>>(`/jobs/${jobId}`),
  deleteMission: (missionId: string) =>
    api<Record<string, unknown>>(`/missions/${encodeURIComponent(missionId)}`, { method: "DELETE" }),
  deleteSample: (sampleId: string) =>
    api<Record<string, unknown>>(`/samples/${encodeURIComponent(sampleId)}`, { method: "DELETE" }),
  deleteDataset: (datasetId: string) =>
    api<Record<string, unknown>>(`/datasets/${encodeURIComponent(datasetId)}`, { method: "DELETE" }),
  deleteDatasetVersion: (versionId: string) =>
    api<Record<string, unknown>>(`/datasets/versions/${encodeURIComponent(versionId)}`, {
      method: "DELETE",
    }),
  deleteModel: (modelId: string) =>
    api<Record<string, unknown>>(`/models/${encodeURIComponent(modelId)}`, { method: "DELETE" }),
  deleteJob: (jobId: string) =>
    api<Record<string, unknown>>(`/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" }),
  deleteSync: (txId: string) =>
    api<Record<string, unknown>>(`/sync/${encodeURIComponent(txId)}`, { method: "DELETE" }),
  post: <T = Record<string, unknown>>(path: string, body?: unknown) =>
    api<T>(path, {
      method: "POST",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
};
