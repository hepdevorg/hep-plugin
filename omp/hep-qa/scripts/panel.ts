// The panel in a Node.js harness, omp or Pi: hep as a child process, files and Git on this computer, and the
// harness's own overlay to draw in.
import { setTimeout as delay } from "node:timers/promises";
import { checkout } from "./checkout.ts";
import { askHep, brainWorkspace, brainWorkspaceId, diagnose, guardsWorkspace, runHep, startHep } from "./diagnostics.ts";
import { createPanel, type Actions, type Extras, type PanelContext as Context, type PanelHost } from "./panel-steps.ts";
import type { Target } from "./panel-state.ts";
import { view, type Custom } from "./panel-view.ts";

export type { Actions, Control, Extras, Lesson, PanelHost, Saved } from "./panel-steps.ts";
export interface PanelContext extends Context { ui: Context["ui"] & { custom?: Custom } }

export function registerPanel<C extends PanelContext>(host: PanelHost<C>, name: string, target: Target, actions: Actions<C>,
  measure: () => Promise<(s: string) => number>, extras: Extras<C>) {
  return createPanel(host, name, target, actions, {
    hep: { askHep, brainWorkspace, brainWorkspaceId, guardsWorkspace, runHep, startHep }, diagnose, checkout, delay,
    async show({ ui }) {
      const cells = await measure();
      if (!ui.custom) return;
      return (model, signal) => ui.custom!(view(model, cells, signal), target.harness === "pi"
        ? { signal, overlay: true, overlayOptions: { width: "100%", anchor: "bottom-center" } }
        : { signal, overlay: true });
    },
  }, extras);
}
