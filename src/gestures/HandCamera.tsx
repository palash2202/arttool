import { useEffect, useRef, useState } from "react";
import { classifyHandFrames, createHandTracker, HandTrackingFrame, smoothHandFrame } from "./handTracking";
import { GestureState, HandPaintInput, ToolId } from "../types";

type HandCameraProps = {
  enabled: boolean;
  canvasSize: { width: number; height: number };
  brushSize: number;
  activeTool: ToolId;
  onFrame: (input: HandPaintInput | undefined) => void;
  onGesture: (gesture: GestureState) => void;
};

type CameraStatus = "off" | "loading" | "ready" | "error";

function drawPreview(canvas: HTMLCanvasElement, frames: HandTrackingFrame[]) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  frames.forEach((frame) => {
    const x = frame.x * canvas.width;
    const y = frame.y * canvas.height;
    ctx.fillStyle = frame.isPinching ? "rgba(220, 54, 45, 0.95)" : "rgba(0, 0, 128, 0.92)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(6, frame.brushSize * 0.18), 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  });
}

export function HandCamera({
  enabled,
  canvasSize,
  brushSize,
  activeTool,
  onFrame,
  onGesture
}: HandCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const rawFrames = useRef(new Map<string, HandTrackingFrame>());
  const smoothedFrames = useRef(new Map<string, HandTrackingFrame>());
  const lastVideoTime = useRef(-1);
  const pinchState = useRef({ down: false, lastToggle: 0, paintEnabled: true });
  const latest = useRef({
    canvasSize,
    brushSize,
    activeTool,
    onFrame,
    onGesture
  });
  const [status, setStatus] = useState<CameraStatus>("off");
  const [message, setMessage] = useState("Camera off");

  useEffect(() => {
    latest.current = {
      canvasSize,
      brushSize,
      activeTool,
      onFrame,
      onGesture
    };
  }, [activeTool, brushSize, canvasSize, onFrame, onGesture]);

  useEffect(() => {
    if (!enabled) {
      setStatus("off");
      setMessage("Camera off");
      latest.current.onFrame(undefined);
      latest.current.onGesture({
        mode: "pointer",
        gesture: "fist",
        activeTool: latest.current.activeTool,
        brushSize: latest.current.brushSize,
        confidence: 1,
        cameraStatus: "off"
      });
      return;
    }

    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | undefined;
    let tracker: { detectForVideo: (video: HTMLVideoElement, time: number) => unknown; close?: () => void } | undefined;

    const roleKey = (frame: HandTrackingFrame) => String(frame.sourceIndex);

    async function start() {
      try {
        setStatus("loading");
        setMessage("Opening camera");
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera access is not available in this browser context");
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            frameRate: { ideal: 30, max: 30 },
            width: { ideal: 960 },
            height: { ideal: 540 }
          },
          audio: false
        });
        if (cancelled) return;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setMessage("Loading hand model");
        tracker = await createHandTracker();
        if (cancelled) return;
        setStatus("ready");
        setMessage("Tracking hand");

        const tick = () => {
          if (!videoRef.current || !tracker || cancelled) return;
          const now = performance.now();
          let frames: HandTrackingFrame[] = [];
          let detectedNewFrame = false;

          if (
            videoRef.current.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
            videoRef.current.currentTime !== lastVideoTime.current
          ) {
            detectedNewFrame = true;
            lastVideoTime.current = videoRef.current.currentTime;
            const startedAt = performance.now();
            const result = tracker.detectForVideo(videoRef.current, now);
            const current = latest.current;
            const classified = classifyHandFrames(
              result as Parameters<typeof classifyHandFrames>[0],
              rawFrames.current,
              Math.max(1, current.canvasSize.width),
              Math.max(1, current.canvasSize.height),
              current.brushSize,
              now,
              startedAt
            );
            rawFrames.current = new Map(classified.map((frame) => [roleKey(frame), frame]));
            frames = classified.map((frame) => {
              const key = roleKey(frame);
              return smoothHandFrame(frame, smoothedFrames.current.get(key));
            });
          }

          if (!detectedNewFrame) {
            raf = requestAnimationFrame(tick);
            return;
          }

          smoothedFrames.current = new Map(frames.map((frame) => [roleKey(frame), frame]));
          drawPreview(overlayRef.current!, frames);

          const paintFrame = frames.length > 1
            ? [...frames].sort((a, b) => b.x - a.x)[0]
            : frames[0];

          if (paintFrame) {
            const current = latest.current;
            if (paintFrame.isPinching && !pinchState.current.down && now - pinchState.current.lastToggle > 420) {
              pinchState.current = {
                down: true,
                lastToggle: now,
                paintEnabled: !pinchState.current.paintEnabled
              };
            } else if (!paintFrame.isPinching) {
              pinchState.current.down = false;
            }

            current.onFrame({
              id: Math.round(now),
              x: paintFrame.x,
              y: paintFrame.y,
              pressure: paintFrame.pressure,
              velocity: paintFrame.velocity,
              isPainting: pinchState.current.paintEnabled && !paintFrame.isPinching,
              gesture: pinchState.current.paintEnabled ? "brush" : "fist",
              fingerCount: paintFrame.fingerCount,
              brushSize: paintFrame.brushSize,
              confidence: paintFrame.confidence,
              timestamp: paintFrame.timestamp,
              paintEnabled: pinchState.current.paintEnabled,
              handRole: paintFrame.handRole
            });
            current.onGesture({
              mode: "camera",
              gesture: pinchState.current.paintEnabled ? "brush" : "fist",
              activeTool: current.activeTool,
              brushSize: paintFrame.brushSize,
              confidence: paintFrame.confidence,
              fingerCount: undefined,
              latencyMs: paintFrame.latencyMs,
              cameraStatus: "ready",
              message: pinchState.current.paintEnabled ? "paint" : "lifted"
            });
          } else {
            const current = latest.current;
            current.onFrame(undefined);
            current.onGesture({
              mode: "camera",
              gesture: "unknown",
              activeTool: current.activeTool,
              brushSize: current.brushSize,
              confidence: 0,
              cameraStatus: "ready",
              message: "No hand"
            });
          }

          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (error) {
        const text = error instanceof Error ? error.message : "Camera failed";
        setStatus("error");
        setMessage(text);
        latest.current.onFrame(undefined);
        latest.current.onGesture({
          mode: "camera",
          gesture: "unknown",
          activeTool: latest.current.activeTool,
          brushSize: latest.current.brushSize,
          confidence: 0,
          cameraStatus: "error",
          message: text
        });
      }
    }

    start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      tracker?.close?.();
      stream?.getTracks().forEach((track) => track.stop());
      rawFrames.current.clear();
      smoothedFrames.current.clear();
      latest.current.onFrame(undefined);
    };
  }, [enabled]);

  return (
    <div className={`camera-preview ${enabled ? "enabled" : ""} ${status}`} title={message}>
      <video ref={videoRef} muted playsInline />
      <canvas ref={overlayRef} width="112" height="84" />
      <span>{status === "off" ? "Off" : status === "loading" ? "..." : status === "error" ? "!" : ""}</span>
    </div>
  );
}
