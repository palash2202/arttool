export type ToolId = "pencil" | "eraser" | "bucket";

export type PaintPoint = {
  x: number;
  y: number;
  t: number;
  pressure: number;
  velocity: number;
  size: number;
};

export type PaintStroke = {
  id: string;
  tool: ToolId;
  color: string;
  baseSize: number;
  points: PaintPoint[];
  createdAt: number;
};

export type GestureState = {
  mode: "pointer" | "camera";
  gesture: "brush" | "fist" | "open-palm" | "unknown";
  activeTool: ToolId;
  brushSize: number;
  confidence: number;
  fingerCount?: number;
  latencyMs?: number;
  cameraStatus?: "off" | "loading" | "ready" | "error";
  message?: string;
};

export type HandPaintInput = {
  id: number;
  x: number;
  y: number;
  pressure: number;
  velocity: number;
  isPainting: boolean;
  gesture: GestureState["gesture"];
  fingerCount: number;
  brushSize: number;
  confidence: number;
  timestamp: number;
  paintEnabled: boolean;
  handRole: "left" | "right" | "unknown";
};

export type SavedProject = {
  id: string;
  name: string;
  updatedAt: number;
  width: number;
  height: number;
  strokes: PaintStroke[];
  thumbnail?: string;
};
