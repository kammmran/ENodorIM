import { useEffect } from "react";
import type { PersonProfile } from "../model/modifiers";
import type { SimulationResult } from "../model/simulation";
import { useStore } from "../state/store";
import { useReducedMotion } from "../ui/colors";
import { StageRail, StageView, usePlayback, useTimelineKeys } from "./simulationParts";

/**
 * Lazy-loaded on-demand 7-stage neural pathway simulation drawer.
 * Keeps all 7 SVG simulation scenes out of the main core bundle until requested.
 */
export function InlineSimulation({
  sim,
  odorantId,
  profile,
}: {
  sim: SimulationResult;
  odorantId: string;
  profile: PersonProfile;
}) {
  const reduced = useReducedMotion();
  usePlayback();
  useTimelineKeys();

  useEffect(() => {
    const s = useStore.getState();
    s.setTime(0);
    s.setPlaying(!reduced);
    return () => {
      useStore.getState().setPlaying(false);
    };
  }, [odorantId, reduced]);

  return (
    <div className="sim-drawer-body">
      <StageRail />
      <StageView sim={sim} odorantId={odorantId} profile={profile} />
    </div>
  );
}
