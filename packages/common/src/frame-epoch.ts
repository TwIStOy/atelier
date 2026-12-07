import { getGlobalState } from "./global-state.ts";

interface FrameEpochState {
  epoch: number;
  patchedTuis: WeakSet<object>;
}

const STATE_KEY = "htwang-contrib-common:frame-epoch";

function frameEpochState(): FrameEpochState {
  return getGlobalState(STATE_KEY, () => ({
    epoch: 0,
    patchedTuis: new WeakSet<object>(),
  }));
}

export function currentFrameEpoch(): number {
  return frameEpochState().epoch;
}

export function patchTuiFrameEpoch(tui: unknown): void {
  const state = frameEpochState();
  if (!tui || typeof tui !== "object" || state.patchedTuis.has(tui)) return;
  const target = tui as { doRender?: unknown };
  if (typeof target.doRender !== "function") return;
  const original = target.doRender as (this: unknown) => void;
  target.doRender = function (this: unknown) {
    state.epoch++;
    original.call(this);
  };
  state.patchedTuis.add(tui);
}
