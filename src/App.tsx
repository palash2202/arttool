import {
  Camera,
  CameraOff,
  Eraser,
  GalleryHorizontal,
  PaintBucket,
  Pencil,
  Pause,
  Play,
  Redo2,
  Save,
  Trash2,
  Undo2
} from "lucide-react";
import { PointerEvent, forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { HandCamera } from "./gestures/HandCamera";
import { makePoint, renderPainting } from "./painting/brushEngine";
import { deleteProject, listProjects, loadAutosave, saveAutosave, saveProject } from "./storage/projectStore";
import { GestureState, HandPaintInput, PaintPoint, PaintStroke, SavedProject, ToolId } from "./types";

const tools: Array<{ id: ToolId; title: string; icon: typeof Pencil }> = [
  { id: "pencil", title: "Pencil", icon: Pencil },
  { id: "eraser", title: "Eraser", icon: Eraser },
  { id: "bucket", title: "Paint bucket", icon: PaintBucket }
];

const swatches = ["#2b2118", "#7d2428", "#d36d2f", "#e3c65a", "#365f42", "#295c7a", "#f2eee6"];

type CanvasHandle = {
  getThumbnail: () => string | undefined;
};

type StudioCanvasProps = {
  strokes: PaintStroke[];
  setStrokes: (updater: (strokes: PaintStroke[]) => PaintStroke[]) => void;
  activeTool: ToolId;
  color: string;
  setColor: (color: string) => void;
  brushSize: number;
  onSize: (size: number) => void;
  onGesture: (gesture: GestureState) => void;
  onDimensions: (dimensions: { width: number; height: number }) => void;
  motionPaused: boolean;
  handInput?: HandPaintInput;
};

const StudioCanvas = forwardRef<CanvasHandle, StudioCanvasProps>(function StudioCanvas(
  { strokes, setStrokes, activeTool, color, setColor, brushSize, onGesture, onDimensions, motionPaused, handInput },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const currentStroke = useRef<PaintStroke | null>(null);
  const dimensions = useRef({ width: 0, height: 0 });
  const lastHandFrame = useRef<number | undefined>();

  const repaint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: activeTool === "bucket" });
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderPainting(ctx, strokes, dimensions.current.width, dimensions.current.height, "#f3efe6", {
      time: performance.now(),
      kinetic: !motionPaused
    });
  }, [activeTool, motionPaused, strokes]);

  useImperativeHandle(ref, () => ({
    getThumbnail: () => canvasRef.current?.toDataURL("image/webp", 0.76)
  }));

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      dimensions.current = { width: rect.width, height: rect.height };
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      onDimensions(dimensions.current);
      repaint();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    resize();
    return () => observer.disconnect();
  }, [onDimensions, repaint]);

  useEffect(() => {
    repaint();
  }, [repaint]);

  useEffect(() => {
    if (motionPaused) return;
    let raf = 0;
    let lastPaint = 0;
    const tick = (now: number) => {
      if (now - lastPaint > 32) {
        lastPaint = now;
        repaint();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [motionPaused, repaint]);

  const pointFromEvent = (event: PointerEvent<HTMLCanvasElement>, previous?: PaintPoint) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return makePoint(
      event.clientX - rect.left,
      event.clientY - rect.top,
      event.timeStamp,
      event.pressure > 0 ? event.pressure : 1,
      brushSize,
      previous
    );
  };

  const addBucketFill = (x: number, y: number, t: number) => {
    const point = makePoint(x, y, t, 1, brushSize);
    const stroke: PaintStroke = {
      id: crypto.randomUUID(),
      tool: "bucket",
      color,
      baseSize: brushSize,
      points: [point],
      createdAt: Date.now()
    };
    currentStroke.current = null;
    setStrokes((existing) => [...existing, stroke]);
  };

  const beginStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pointFromEvent(event);
    if (activeTool === "bucket") {
      addBucketFill(point.x, point.y, event.timeStamp);
      return;
    }
    const stroke: PaintStroke = {
      id: crypto.randomUUID(),
      tool: activeTool,
      color,
      baseSize: brushSize,
      points: [point],
      createdAt: Date.now()
    };
    currentStroke.current = stroke;
    setStrokes((existing) => [...existing, stroke]);
  };

  const continueStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    if (activeTool === "bucket") return;
    const stroke = currentStroke.current;
    if (!stroke) return;
    const lastPoint = stroke.points[stroke.points.length - 1];
    const nextPoint = pointFromEvent(event, lastPoint);
    stroke.points = [...stroke.points, nextPoint];
    currentStroke.current = stroke;
    setStrokes((existing) => existing.map((item) => (item.id === stroke.id ? stroke : item)));
    onGesture({
      mode: "pointer",
      gesture: "brush",
      activeTool,
      brushSize: nextPoint.size,
      confidence: motionPaused ? 0 : 1
    });
  };

  const endStroke = () => {
    currentStroke.current = null;
    onGesture({
      mode: "pointer",
      gesture: "fist",
      activeTool,
      brushSize,
      confidence: 1
    });
  };

  useEffect(() => {
    if (!handInput) {
      currentStroke.current = null;
      return;
    }
    if (lastHandFrame.current === handInput.id) return;
    lastHandFrame.current = handInput.id;

    const x = handInput.x * dimensions.current.width;
    const y = handInput.y * dimensions.current.height;

    if (activeTool === "bucket") {
      if (handInput.isPainting && !motionPaused && !currentStroke.current) {
        addBucketFill(x, y, handInput.timestamp);
        currentStroke.current = {
          id: "bucket-lock",
          tool: "bucket",
          color,
          baseSize: brushSize,
          points: [],
          createdAt: Date.now()
        };
      }
      if (!handInput.isPainting) currentStroke.current = null;
      return;
    }

    if (!handInput.isPainting || motionPaused) {
      if (currentStroke.current) {
        currentStroke.current = null;
      }
      return;
    }

    if (!currentStroke.current) {
      const point = makePoint(x, y, handInput.timestamp, handInput.pressure, handInput.brushSize);
      point.velocity = handInput.velocity;
      const stroke: PaintStroke = {
        id: crypto.randomUUID(),
        tool: activeTool,
        color,
        baseSize: handInput.brushSize,
        points: [point],
        createdAt: Date.now()
      };
      currentStroke.current = stroke;
      setStrokes((existing) => [...existing, stroke]);
      return;
    }

    const stroke = currentStroke.current;
    const previous = stroke.points[stroke.points.length - 1];
    const distance = Math.hypot(x - previous.x, y - previous.y);
    const minPaintDistance = Math.max(1.4, handInput.brushSize * 0.035);
    if (distance < minPaintDistance && handInput.velocity < 120) {
      return;
    }
    const nextPoint = makePoint(x, y, handInput.timestamp, handInput.pressure, handInput.brushSize, previous);
    nextPoint.velocity = handInput.velocity;
    stroke.points = [...stroke.points, nextPoint];
    currentStroke.current = stroke;
    setStrokes((existing) => existing.map((item) => (item.id === stroke.id ? stroke : item)));
  }, [activeTool, color, handInput, motionPaused, setColor, setStrokes]);

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className="studio-canvas"
        onPointerDown={beginStroke}
        onPointerMove={continueStroke}
        onPointerUp={endStroke}
        onPointerCancel={endStroke}
      />
      {handInput && (
        <div
          className={`hand-cursor ${handInput.isPainting ? "painting" : "lifted"}`}
          style={{
            left: `${handInput.x * 100}%`,
            top: `${handInput.y * 100}%`,
            width: `${Math.max(14, Math.min(72, handInput.brushSize))}px`,
            height: `${Math.max(14, Math.min(72, handInput.brushSize))}px`
          }}
        />
      )}
    </div>
  );
});

export function App() {
  const [strokes, setStrokes] = useState<PaintStroke[]>([]);
  const [redoStack, setRedoStack] = useState<PaintStroke[]>([]);
  const [activeTool, setActiveTool] = useState<ToolId>("pencil");
  const [color, setColor] = useState("#7d2428");
  const [brushSize, setBrushSize] = useState(22);
  const [motionPaused, setMotionPaused] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [handInput, setHandInput] = useState<HandPaintInput | undefined>();
  const [dimensions, setDimensions] = useState({ width: 1280, height: 720 });
  const [gesture, setGesture] = useState<GestureState>({
    mode: "pointer",
    gesture: "fist",
    activeTool: "pencil",
    brushSize,
    confidence: 1
  });
  const [showSplash, setShowSplash] = useState(true);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const canvasRef = useRef<CanvasHandle | null>(null);

  const updateStrokes = useCallback((updater: (value: PaintStroke[]) => PaintStroke[]) => {
    setStrokes((existing) => updater(existing));
    setRedoStack([]);
  }, []);

  const refreshProjects = useCallback(async () => {
    setProjects(await listProjects());
  }, []);

  useEffect(() => {
    loadAutosave().then((project) => {
      if (project?.strokes?.length) {
        setStrokes(project.strokes);
      }
    });
    refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      saveAutosave({
        width: Math.round(dimensions.width),
        height: Math.round(dimensions.height),
        strokes,
        thumbnail: canvasRef.current?.getThumbnail()
      }).then(refreshProjects);
    }, 700);

    return () => window.clearTimeout(handle);
  }, [dimensions.height, dimensions.width, refreshProjects, strokes]);

  const canUndo = strokes.length > 0;
  const canRedo = redoStack.length > 0;

  const undo = () => {
    setStrokes((existing) => {
      if (!existing.length) return existing;
      const next = existing.slice(0, -1);
      setRedoStack((redo) => [existing[existing.length - 1], ...redo]);
      return next;
    });
  };

  const redo = () => {
    setRedoStack((existing) => {
      if (!existing.length) return existing;
      const [stroke, ...rest] = existing;
      setStrokes((current) => [...current, stroke]);
      return rest;
    });
  };

  const saveNamedProject = async () => {
    const project: SavedProject = {
      id: crypto.randomUUID(),
      name: `Canvas ${new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`,
      updatedAt: Date.now(),
      width: Math.round(dimensions.width),
      height: Math.round(dimensions.height),
      strokes,
      thumbnail: canvasRef.current?.getThumbnail()
    };
    await saveProject(project);
    await refreshProjects();
    setGalleryOpen(true);
  };

  const loadProject = (project: SavedProject) => {
    setStrokes(project.strokes);
    setRedoStack([]);
    setGalleryOpen(false);
  };

  const deleteSavedProject = async (id: string) => {
    await deleteProject(id);
    await refreshProjects();
  };

  const brushReadout = useMemo(() => Math.max(1, Math.round(gesture.brushSize || brushSize)), [brushSize, gesture.brushSize]);

  return (
    <main className="studio">
      {showSplash && (
        <section className="splash-screen" aria-label="Kinetic Canvas loading screen">
          <div className="splash-window">
            <div className="splash-title">Kinetic Canvas Paint</div>
            <div className="splash-body">
              <div className="splash-logo">KC</div>
              <div className="splash-copy">
                <strong>Kinetic Canvas</strong>
                <span>Classic paint tools, living lines.</span>
                <button className="text-button" onClick={() => setShowSplash(false)}>Start</button>
              </div>
            </div>
          </div>
        </section>
      )}

      <aside className="rail left-rail" aria-label="Tools">
        <div className="brand">
          <span>Kinetic Canvas</span>
        </div>
        <div className="tool-group">
          {tools.map((tool, index) => {
            const Icon = tool.icon;
            return (
              <button
                className={`icon-button ${activeTool === tool.id ? "active" : ""}`}
                key={tool.id}
                title={`${index + 1}: ${tool.title}`}
                aria-label={tool.title}
                onClick={() => {
                  setActiveTool(tool.id);
                  setGesture((current) => ({ ...current, activeTool: tool.id }));
                }}
              >
                <Icon size={21} strokeWidth={1.85} />
              </button>
            );
          })}
        </div>
        <div className="tool-group swatch-group" aria-label="Colors">
          {swatches.map((swatch) => (
            <button
              className={`swatch ${color === swatch ? "selected" : ""}`}
              key={swatch}
              style={{ backgroundColor: swatch }}
              title={swatch}
              aria-label={`Color ${swatch}`}
              onClick={() => setColor(swatch)}
            />
          ))}
          <input className="color-input" aria-label="Custom color" type="color" value={color} onChange={(event) => setColor(event.target.value)} />
        </div>
      </aside>

      <StudioCanvas
        ref={canvasRef}
        strokes={strokes}
        setStrokes={updateStrokes}
        activeTool={activeTool}
        color={color}
        setColor={setColor}
        brushSize={brushSize}
        onSize={setBrushSize}
        onGesture={setGesture}
        onDimensions={setDimensions}
        motionPaused={motionPaused}
        handInput={handInput}
      />

      <aside className="rail right-rail" aria-label="Canvas controls">
        <div className="tool-group">
          <button className="icon-button" title="Undo" aria-label="Undo" disabled={!canUndo} onClick={undo}>
            <Undo2 size={21} />
          </button>
          <button className="icon-button" title="Redo" aria-label="Redo" disabled={!canRedo} onClick={redo}>
            <Redo2 size={21} />
          </button>
          <button className="icon-button" title="Save" aria-label="Save" onClick={saveNamedProject}>
            <Save size={21} />
          </button>
          <button className={`icon-button ${galleryOpen ? "active" : ""}`} title="Gallery" aria-label="Gallery" onClick={() => setGalleryOpen((value) => !value)}>
            <GalleryHorizontal size={21} />
          </button>
        </div>
        <div className="size-control">
          <span>{brushSize}</span>
          <input min="4" max="96" value={brushSize} type="range" aria-label="Brush size" onChange={(event) => setBrushSize(Number(event.target.value))} />
        </div>
        <div className="tool-group">
          <button
            className={`icon-button ${cameraEnabled ? "active" : ""}`}
            title={cameraEnabled ? "Camera on" : "Camera off"}
            aria-label={cameraEnabled ? "Camera on" : "Camera off"}
            onClick={() => setCameraEnabled((value) => !value)}
          >
            {cameraEnabled ? <Camera size={21} /> : <CameraOff size={21} />}
          </button>
          <button
            className={`icon-button ${motionPaused ? "active" : ""}`}
            title={motionPaused ? "Resume motion" : "Pause motion"}
            aria-label={motionPaused ? "Resume motion" : "Pause motion"}
            onClick={() => setMotionPaused((value) => !value)}
          >
            {motionPaused ? <Play size={21} /> : <Pause size={21} />}
          </button>
          <button className="icon-button danger" title="Clear" aria-label="Clear" onClick={() => setStrokes([])} disabled={!strokes.length}>
            <Trash2 size={21} />
          </button>
        </div>
      </aside>

      <section className="feedback" aria-label="Gesture feedback">
        <HandCamera
          enabled={cameraEnabled}
          canvasSize={dimensions}
          brushSize={brushSize}
          activeTool={activeTool}
          onFrame={setHandInput}
          onGesture={setGesture}
        />
        <div>
          <div className="feedback-title">
            {gesture.mode === "camera" ? gesture.message ?? gesture.gesture : "Pointer"}
          </div>
          <div className="feedback-row">
            <span>{gesture.activeTool}</span>
            <span>{brushReadout}px</span>
            <span>{gesture.latencyMs ? `${Math.round(gesture.latencyMs)}ms` : motionPaused ? "paused" : "live"}</span>
          </div>
        </div>
      </section>

      {galleryOpen && (
        <section className="gallery-panel" aria-label="Saved works">
          <div className="gallery-head">
            <span>Works</span>
            <button className="text-button" onClick={() => setGalleryOpen(false)}>
              Close
            </button>
          </div>
          <div className="gallery-list">
            {projects.map((project) => (
              <article className="project-card" key={project.id}>
                <button className="project-thumb" onClick={() => loadProject(project)} aria-label={`Load ${project.name}`}>
                  {project.thumbnail ? <img src={project.thumbnail} alt="" /> : <span />}
                </button>
                <div className="project-meta">
                  <strong>{project.name}</strong>
                  <span>{new Date(project.updatedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
                </div>
                <button className="icon-button small" title="Delete" aria-label="Delete" onClick={() => deleteSavedProject(project.id)}>
                  <Trash2 size={17} />
                </button>
              </article>
            ))}
            {!projects.length && <div className="empty-state">No saved work yet</div>}
          </div>
        </section>
      )}
    </main>
  );
}
