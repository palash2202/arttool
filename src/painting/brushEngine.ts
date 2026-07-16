import { PaintPoint, PaintStroke } from "../types";
import { rgba } from "./color";

const speedCeiling = 1800;

type RenderOptions = {
  time?: number;
  kinetic?: boolean;
};

function seededNoise(seed: number) {
  const x = Math.sin(seed * 999.91) * 43758.5453;
  return x - Math.floor(x);
}

function kineticPoint(point: PaintPoint, stroke: PaintStroke, index: number, time: number, intensity: number) {
  const tool = String(stroke.tool);
  if (!intensity || tool === "eraser" || tool === "bucket") return point;
  const age = Math.max(0, (time - stroke.createdAt) / 1000);
  const speedNorm = Math.min(1, point.velocity / speedCeiling);
  const wetness = 1 - speedNorm;
  const freshJiggle = Math.exp(-age / 16);
  const settling = 0.42 + freshJiggle * 1.15;
  const amplitude = Math.min(7.5, Math.max(0.45, point.size * 0.075)) * (0.32 + wetness * 0.9) * settling * intensity;
  const seed = stroke.createdAt * 0.0001 + index * 1.97;
  const slowTime = time * (0.00105 + freshJiggle * 0.0014);

  return {
    ...point,
    x: point.x + Math.sin(seed + slowTime + seededNoise(index + 11) * 4) * amplitude,
    y: point.y + Math.cos(seed * 1.7 + slowTime * 1.25 + seededNoise(index + 19) * 4) * amplitude * 0.82,
    size: point.size * (1 + Math.sin(seed * 2.1 + slowTime * 1.8) * 0.028 * intensity)
  };
}

function drawDab(ctx: CanvasRenderingContext2D, point: PaintPoint, color: string, alpha: number, wobbleSeed: number) {
  const wobble = seededNoise(wobbleSeed);
  const radius = Math.max(0.8, point.size * (0.72 + wobble * 0.34));
  ctx.fillStyle = rgba(color, alpha);
  ctx.beginPath();
  ctx.ellipse(
    point.x + (seededNoise(wobbleSeed + 2) - 0.5) * radius * 0.45,
    point.y + (seededNoise(wobbleSeed + 4) - 0.5) * radius * 0.45,
    radius,
    radius * (0.72 + seededNoise(wobbleSeed + 6) * 0.45),
    seededNoise(wobbleSeed + 8) * Math.PI,
    0,
    Math.PI * 2
  );
  ctx.fill();
}

function drawSegment(ctx: CanvasRenderingContext2D, stroke: PaintStroke, previous: PaintPoint, point: PaintPoint, index: number, time: number) {
  const tool = String(stroke.tool);
  const speedNorm = Math.min(1, point.velocity / speedCeiling);
  const wetness = 1 - speedNorm;
  const lineWidth = Math.max(1, point.size * (0.32 + wetness * 0.92) * point.pressure);
  const opacity = 0.42 + wetness * 0.44;

  if (tool === "eraser") {
    ctx.globalCompositeOperation = "destination-out";
    ctx.strokeStyle = "rgba(0, 0, 0, 0.9)";
    ctx.lineWidth = lineWidth * 1.25;
  } else {
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = rgba(stroke.color, opacity);
    ctx.lineWidth = Math.max(1, lineWidth * 0.72);
  }

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(previous.x, previous.y);
  ctx.quadraticCurveTo(previous.x, previous.y, (previous.x + point.x) / 2, (previous.y + point.y) / 2);
  ctx.stroke();

  if ((tool === "pencil" || tool === "brush") && speedNorm < 0.82) {
    const glint = 0.035 + (1 - speedNorm) * 0.035;
    ctx.globalCompositeOperation = "screen";
    ctx.strokeStyle = `rgba(255, 247, 221, ${glint * (0.65 + Math.sin(time * 0.001 + index) * 0.2)})`;
    ctx.lineWidth = Math.max(0.6, lineWidth * 0.16);
    ctx.beginPath();
    ctx.moveTo(previous.x - lineWidth * 0.08, previous.y - lineWidth * 0.08);
    ctx.quadraticCurveTo(previous.x, previous.y, (previous.x + point.x) / 2, (previous.y + point.y) / 2);
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
  }

  if ((tool === "pencil" || tool === "brush") && speedNorm > 0.34) {
    const flakes = Math.ceil(speedNorm * 3);
    for (let i = 0; i < flakes; i += 1) {
      if (seededNoise(index * 17 + i) > 0.48) {
        drawDab(ctx, point, stroke.color, 0.16 + speedNorm * 0.24, index * 31 + i);
      }
    }
  }

}

function floodFill(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, width: number, height: number) {
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const startX = Math.max(0, Math.min(width - 1, Math.floor(x)));
  const startY = Math.max(0, Math.min(height - 1, Math.floor(y)));
  const start = (startY * width + startX) * 4;
  const target = [data[start], data[start + 1], data[start + 2], data[start + 3]];
  const matchTolerance = 34;
  const fill = color.replace("#", "");
  const fillRgb = [
    parseInt(fill.slice(0, 2), 16),
    parseInt(fill.slice(2, 4), 16),
    parseInt(fill.slice(4, 6), 16),
    255
  ];
  if (Math.abs(target[0] - fillRgb[0]) + Math.abs(target[1] - fillRgb[1]) + Math.abs(target[2] - fillRgb[2]) < 8) return;

  const seen = new Uint8Array(width * height);
  const stack = [[startX, startY]];
  const matches = (index: number) => (
    Math.abs(data[index] - target[0]) <= matchTolerance &&
    Math.abs(data[index + 1] - target[1]) <= matchTolerance &&
    Math.abs(data[index + 2] - target[2]) <= matchTolerance &&
    Math.abs(data[index + 3] - target[3]) <= matchTolerance
  );

  while (stack.length) {
    const next = stack.pop();
    if (!next) break;
    const [px, py] = next;
    if (px < 0 || py < 0 || px >= width || py >= height) continue;
    const pixel = py * width + px;
    if (seen[pixel]) continue;
    seen[pixel] = 1;
    const index = pixel * 4;
    if (!matches(index)) continue;
    data[index] = fillRgb[0];
    data[index + 1] = fillRgb[1];
    data[index + 2] = fillRgb[2];
    data[index + 3] = fillRgb[3];
    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
  }

  ctx.putImageData(image, 0, 0);
}

export function renderPainting(
  ctx: CanvasRenderingContext2D,
  strokes: PaintStroke[],
  width: number,
  height: number,
  background = "#f3efe6",
  options: RenderOptions = {}
) {
  const time = options.time ?? performance.now();
  const kineticIntensity = options.kinetic === false ? 0 : 1;
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  for (const stroke of strokes) {
    const tool = String(stroke.tool);
    if (tool === "bucket" && stroke.points[0]) {
      floodFill(ctx, stroke.points[0].x, stroke.points[0].y, stroke.color, Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)));
      continue;
    }

    if (stroke.points.length === 1) {
      drawDab(ctx, kineticPoint(stroke.points[0], stroke, 0, time, kineticIntensity), stroke.color, tool === "eraser" ? 1 : 0.72, stroke.createdAt);
      continue;
    }

    for (let i = 1; i < stroke.points.length; i += 1) {
      drawSegment(
        ctx,
        stroke,
        kineticPoint(stroke.points[i - 1], stroke, i - 1, time, kineticIntensity),
        kineticPoint(stroke.points[i], stroke, i, time, kineticIntensity),
        i,
        time
      );
    }
  }

  ctx.restore();
  ctx.globalCompositeOperation = "source-over";
}

export function makePoint(
  x: number,
  y: number,
  t: number,
  pressure: number,
  baseSize: number,
  previous?: PaintPoint
): PaintPoint {
  const dt = previous ? Math.max(8, t - previous.t) : 16;
  const distance = previous ? Math.hypot(x - previous.x, y - previous.y) : 0;
  const velocity = (distance / dt) * 1000;
  const speedNorm = Math.min(1, velocity / speedCeiling);
  const expressiveSize = baseSize * (1.18 - speedNorm * 0.66);

  return {
    x,
    y,
    t,
    pressure: Math.max(0.08, pressure || 1),
    velocity,
    size: expressiveSize
  };
}
