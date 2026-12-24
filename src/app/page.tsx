import { StudioWorkbench } from "@/components/studio/StudioWorkbench";
import { buildAllWaveBlueprints } from "@/lib/eval/simulated-waves";

export default function HomePage() {
  const waves = buildAllWaveBlueprints();
  return (
    <StudioWorkbench
      initialBlueprint={waves.wave_q1_lamb}
      initialWaves={waves}
    />
  );
}
