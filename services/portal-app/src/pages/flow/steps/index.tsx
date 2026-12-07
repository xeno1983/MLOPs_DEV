import type { HostStatus, PipelineStep } from "@/api/client";
import { SimGenerateStep } from "./SimGenerateStep";
import { CollectStep } from "./CollectStep";
import { IngestStep } from "./IngestStep";
import { DataQaStep } from "./DataQaStep";
import { AnnotateStep } from "./AnnotateStep";
import { LabelReviewStep } from "./LabelReviewStep";
import { DatasetStep } from "./DatasetStep";
import { TrainStep } from "./TrainStep";
import { GateStep } from "./GateStep";
import { LightenStep } from "./LightenStep";
import { PackageSyncStep } from "./PackageSyncStep";
import { PlaceholderStep } from "./PlaceholderStep";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

export function StepForm({ step, host, onRefresh }: Props) {
  switch (step.id) {
    case "sim_generate":
      return <SimGenerateStep step={step} host={host} onRefresh={onRefresh} />;
    case "collect":
      return <CollectStep step={step} host={host} onRefresh={onRefresh} />;
    case "ingest":
      return <IngestStep step={step} host={host} onRefresh={onRefresh} />;
    case "data_qa":
      return <DataQaStep step={step} host={host} onRefresh={onRefresh} />;
    case "annotate":
      return <AnnotateStep step={step} host={host} onRefresh={onRefresh} />;
    case "label_review":
      return <LabelReviewStep step={step} host={host} onRefresh={onRefresh} />;
    case "dataset":
      return <DatasetStep step={step} host={host} onRefresh={onRefresh} />;
    case "train":
      return <TrainStep step={step} host={host} onRefresh={onRefresh} />;
    case "gate":
      return <GateStep step={step} host={host} onRefresh={onRefresh} />;
    case "lighten":
      return <LightenStep step={step} host={host} onRefresh={onRefresh} />;
    case "package_sync":
      return <PackageSyncStep step={step} host={host} onRefresh={onRefresh} />;
    default:
      return <PlaceholderStep step={step} host={host} onRefresh={onRefresh} />;
  }
}
