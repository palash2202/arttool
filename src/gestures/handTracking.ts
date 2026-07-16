import type { GestureState, ToolId } from "../types";

export type HandTrackingFrame = {
  handRole: "left" | "right" | "unknown";
  sourceIndex: number;
  x: number;
  y: number;
  pinchDistance: number;
  isPinching: boolean;
  velocity: number;
  gesture: GestureState["gesture"];
  fingerCount: number;
  pressure: number;
  brushSize: number;
  confidence: number;
  latencyMs: number;
  timestamp: number;
};

export const fingerCountTools: Record<number, ToolId> = {
  1: "pencil",
  2: "eraser",
  3: "bucket"
};

type Landmark = {
  x: number;
  y: number;
  z?: number;
};

type HandLandmarkerResult = {
  landmarks?: Landmark[][];
  handednesses?: Array<Array<{ score?: number; categoryName?: string; displayName?: string }>>;
};

const fingerTips = [8, 12, 16, 20];
const fingerPips = [6, 10, 14, 18];
const brushSizeSmoothing = 0.22;
const pressureSmoothing = 0.24;
const velocitySmoothing = 0.28;

export async function createHandTracker() {
  const mediaPipePackage = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304";
  const { FilesetResolver, HandLandmarker } = await import(/* @vite-ignore */ mediaPipePackage);
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm"
  );

  return HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      delegate: "GPU"
    },
    runningMode: "VIDEO",
    numHands: 2
  });
}

function distance(a: Landmark, b: Landmark) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isFingerExtended(landmarks: Landmark[], tipIndex: number, pipIndex: number) {
  return landmarks[tipIndex].y < landmarks[pipIndex].y - 0.015;
}

function countExtendedFingers(landmarks: Landmark[]) {
  const extended = fingerTips.filter((tip, index) => isFingerExtended(landmarks, tip, fingerPips[index])).length;
  const thumbOpen = Math.abs(landmarks[4].x - landmarks[17].x) > Math.abs(landmarks[3].x - landmarks[17].x) + 0.018;
  return extended + (thumbOpen ? 1 : 0);
}

function roleFromHandedness(result: HandLandmarkerResult, index: number): HandTrackingFrame["handRole"] {
  const handedness = result.handednesses?.[index]?.[0];
  const label = (handedness?.categoryName || handedness?.displayName || "").toLowerCase();
  if (label === "left") return "left";
  if (label === "right") return "right";
  return "unknown";
}

function classifyOneHand(
  landmarks: Landmark[],
  result: HandLandmarkerResult,
  index: number,
  previous: HandTrackingFrame | undefined,
  canvasWidth: number,
  canvasHeight: number,
  baseBrushSize: number,
  timestamp: number,
  startedAt: number
): HandTrackingFrame {
  const indexTip = landmarks[8];
  const thumbTip = landmarks[4];
  const pinchDistance = distance(indexTip, thumbTip);
  const isPinching = pinchDistance < 0.045;
  const fingerCount = countExtendedFingers(landmarks);
  const indexExtended = isFingerExtended(landmarks, 8, 6);
  const openPalm = fingerCount >= 5;
  const fist = fingerCount === 0;
  const gesture: GestureState["gesture"] = openPalm ? "open-palm" : fist ? "fist" : indexExtended ? "brush" : "unknown";

  const mirroredX = 1 - indexTip.x;
  const dt = previous ? Math.max(8, timestamp - previous.timestamp) : 16;
  const velocity = previous
    ? (Math.hypot((mirroredX - previous.x) * canvasWidth, (indexTip.y - previous.y) * canvasHeight) / dt) * 1000
    : 0;
  const pinchNorm = Math.max(0, Math.min(1, (pinchDistance - 0.025) / 0.16));
  const pressure = 1 - pinchNorm * 0.72;
  const brushSize = Math.max(4, baseBrushSize * (0.56 + (1 - pinchNorm) * 1.28));
  const confidence = result.handednesses?.[index]?.[0]?.score ?? 0.86;

  return {
    handRole: roleFromHandedness(result, index),
    sourceIndex: index,
    x: Math.max(0, Math.min(1, mirroredX)),
    y: Math.max(0, Math.min(1, indexTip.y)),
    pinchDistance,
    isPinching,
    velocity,
    gesture,
    fingerCount,
    pressure,
    brushSize,
    confidence,
    latencyMs: Math.max(0, performance.now() - startedAt),
    timestamp
  };
}

export function classifyHandFrames(
  result: HandLandmarkerResult,
  previous: Map<string, HandTrackingFrame>,
  canvasWidth: number,
  canvasHeight: number,
  baseBrushSize: number,
  timestamp: number,
  startedAt: number
): HandTrackingFrame[] {
  return (result.landmarks ?? []).map((landmarks, index) => {
    const role = roleFromHandedness(result, index);
    const previousFrame = previous.get(role) ?? previous.get(String(index));
    return classifyOneHand(landmarks, result, index, previousFrame, canvasWidth, canvasHeight, baseBrushSize, timestamp, startedAt);
  });
}

export function classifyHandFrame(
  result: HandLandmarkerResult,
  previous: HandTrackingFrame | undefined,
  canvasWidth: number,
  canvasHeight: number,
  baseBrushSize: number,
  timestamp: number,
  startedAt: number
): HandTrackingFrame | undefined {
  const previousFrames = new Map<string, HandTrackingFrame>();
  if (previous) previousFrames.set(previous.handRole, previous);
  return classifyHandFrames(result, previousFrames, canvasWidth, canvasHeight, baseBrushSize, timestamp, startedAt)[0];
}

function smoothValue(current: number, next: number, alpha: number) {
  return current + (next - current) * alpha;
}

export function smoothHandFrame(raw: HandTrackingFrame, previous: HandTrackingFrame | undefined): HandTrackingFrame {
  if (!previous) return raw;

  const dt = Math.max(8, raw.timestamp - previous.timestamp);
  const normalizedDistance = Math.hypot(raw.x - previous.x, raw.y - previous.y);
  const normalizedSpeed = Math.min(1, (normalizedDistance / dt) * 42);
  const positionAlpha = 0.16 + normalizedSpeed * 0.42;
  const deadZone = 0.0024;
  const xDelta = Math.abs(raw.x - previous.x);
  const yDelta = Math.abs(raw.y - previous.y);
  const x = xDelta < deadZone ? previous.x : smoothValue(previous.x, raw.x, positionAlpha);
  const y = yDelta < deadZone ? previous.y : smoothValue(previous.y, raw.y, positionAlpha);

  return {
    ...raw,
    x,
    y,
    velocity: smoothValue(previous.velocity, raw.velocity, velocitySmoothing),
    pressure: smoothValue(previous.pressure, raw.pressure, pressureSmoothing),
    brushSize: smoothValue(previous.brushSize, raw.brushSize, brushSizeSmoothing),
    pinchDistance: smoothValue(previous.pinchDistance, raw.pinchDistance, pressureSmoothing)
  };
}
