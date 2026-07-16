import { PaintStroke } from "../types";

export type KineticRendererStatus = "planned" | "idle" | "running" | "paused";

export type KineticPaintLayer = {
  strokes: PaintStroke[];
  wetnessMapVersion: number;
  depthMapVersion: number;
};

export function createInitialKineticLayer(strokes: PaintStroke[] = []): KineticPaintLayer {
  return {
    strokes,
    wetnessMapVersion: 0,
    depthMapVersion: 0
  };
}

export function describeKineticPhase() {
  return [
    "WebGL ping-pong textures for pigment, depth, wetness, and velocity fields",
    "Subtle idle advection so paint settles instead of looping visibly",
    "Disturbance impulses from new strokes to ripple nearby wet paint"
  ];
}
