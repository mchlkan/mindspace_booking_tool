"use client";

import { ImagePlus, Minus, Move, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** Size of the editing square on screen (CSS px) and of the saved photo. */
const VIEW = 256;
const OUT = 600;
const MAX_ZOOM = 4;

type Img = { el: HTMLImageElement; w: number; h: number };
type Pos = { x: number; y: number; zoom: number };

/**
 * Profile photo picker with a round crop: drag to move the face into the
 * middle, zoom with the slider (or +/−), then "Use this". The cropped square
 * JPEG goes into the form's file input, so saving works like any upload.
 * The current photo can be re-adjusted without choosing it again.
 */
export function PhotoCropInput({
  name,
  removeName,
  currentUrl,
  error,
}: {
  name: string;
  removeName: string;
  currentUrl: string | null;
  error?: string;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(currentUrl);
  const [removed, setRemoved] = useState(false);
  const [img, setImg] = useState<Img | null>(null);
  const [pos, setPos] = useState<Pos>({ x: 0, y: 0, zoom: 1 });
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; start: Pos } | null>(null);

  const base = img ? VIEW / Math.min(img.w, img.h) : 1; // zoom 1 = fills the circle
  const scale = base * pos.zoom;

  /** Keeps the photo covering the whole square (no empty edges). */
  const clamp = (p: Pos): Pos => {
    if (!img) return p;
    const s = base * p.zoom;
    return {
      zoom: p.zoom,
      x: Math.min(0, Math.max(VIEW - img.w * s, p.x)),
      y: Math.min(0, Math.max(VIEW - img.h * s, p.y)),
    };
  };

  async function open(src: Blob) {
    setProblem(null);
    setLoading(true);
    try {
      const url = URL.createObjectURL(src);
      const el = new Image();
      el.src = url;
      await el.decode();
      const w = el.naturalWidth;
      const h = el.naturalHeight;
      const s = VIEW / Math.min(w, h);
      setImg({ el, w, h });
      setPos({ x: (VIEW - w * s) / 2, y: (VIEW - h * s) / 2, zoom: 1 }); // centred
    } catch {
      setProblem("This photo couldn't be opened. Try a JPEG or PNG.");
    } finally {
      setLoading(false);
    }
  }

  async function adjustCurrent() {
    if (!preview) return;
    setLoading(true);
    try {
      const res = await fetch(preview);
      if (!res.ok) throw new Error();
      await open(await res.blob());
    } catch {
      setLoading(false);
      setProblem("Couldn't load your current photo. Choose it again instead.");
    }
  }

  function zoomTo(zoom: number) {
    const z = Math.min(MAX_ZOOM, Math.max(1, zoom));
    // Zoom around the centre of the circle.
    const c = VIEW / 2;
    const k = z / pos.zoom;
    setPos(clamp({ zoom: z, x: c - (c - pos.x) * k, y: c - (c - pos.y) * k }));
  }

  async function apply() {
    if (!img || !fileInput.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = OUT;
    canvas.height = OUT;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    const side = VIEW / scale;
    ctx.drawImage(img.el, -pos.x / scale, -pos.y / scale, side, side, 0, 0, OUT, OUT);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
    if (!blob) return setProblem("Something went wrong. Please try again.");
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "photo.jpg", { type: "image/jpeg" }));
    fileInput.current.files = dt.files;
    setPreview(URL.createObjectURL(blob));
    setRemoved(false);
    setUnsaved(true);
    setImg(null);
  }

  // The form is reset after a successful save: the change is kept now.
  useEffect(() => {
    const form = fileInput.current?.form;
    if (!form) return;
    const saved = () => setUnsaved(false);
    form.addEventListener("reset", saved);
    return () => form.removeEventListener("reset", saved);
  }, []);

  // Free the decoded image when the editor closes.
  useEffect(() => {
    if (!img) return;
    return () => URL.revokeObjectURL(img.el.src);
  }, [img]);

  const showPhoto = preview && !removed;

  return (
    <div>
      <span className="font-semibold text-navy-700">Photo</span>
      <p className="text-sm text-ink-500">Shown as a small round picture next to your sessions.</p>

      {/* The file that gets saved. Filled with the cropped photo. */}
      <input ref={fileInput} type="file" name={name} accept="image/jpeg" className="hidden" tabIndex={-1} aria-hidden />
      {/* Only for picking: not sent with the form. */}
      <input
        ref={picker}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void open(f);
        }}
      />
      <input type="hidden" name={removeName} value={removed ? "on" : ""} />

      {img ? (
        <div className="mt-3 space-y-3">
          <div
            role="application"
            aria-label="Photo position. Drag, or use the arrow keys to move it."
            tabIndex={0}
            className="relative cursor-grab touch-none overflow-hidden rounded-xl bg-ink-900 select-none focus-visible:ring-2 focus-visible:ring-navy-500 focus-visible:outline-none active:cursor-grabbing"
            style={{ width: VIEW, height: VIEW }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start: pos };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || d.id !== e.pointerId) return;
              setPos(clamp({ ...d.start, x: d.start.x + e.clientX - d.x, y: d.start.y + e.clientY - d.y }));
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 20 : 5;
              const moves: Record<string, [number, number]> = {
                ArrowLeft: [step, 0],
                ArrowRight: [-step, 0],
                ArrowUp: [0, step],
                ArrowDown: [0, -step],
              };
              const m = moves[e.key];
              if (m) {
                e.preventDefault();
                setPos(clamp({ ...pos, x: pos.x + m[0], y: pos.y + m[1] }));
              } else if (e.key === "+" || e.key === "=") zoomTo(pos.zoom + 0.1);
              else if (e.key === "-") zoomTo(pos.zoom - 0.1);
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob being edited */}
            <img
              src={img.el.src}
              alt=""
              draggable={false}
              className="pointer-events-none absolute top-0 left-0 max-w-none origin-top-left"
              style={{ width: img.w * scale, height: img.h * scale, transform: `translate(${pos.x}px, ${pos.y}px)` }}
            />
            {/* Dim everything outside the circle that will be shown. */}
            <div className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgba(18,26,48,0.55)] ring-2 ring-white/80" />
            <span className="pointer-events-none absolute bottom-2 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-ink-900/60 px-2 py-0.5 text-xs text-white">
              <Move className="size-3" aria-hidden /> Drag to move
            </span>
          </div>

          <div className="flex items-center gap-2" style={{ width: VIEW }}>
            <button type="button" onClick={() => zoomTo(pos.zoom - 0.25)} className="rounded-full p-1.5 text-navy-700 ring-1 ring-sand-400 hover:bg-cream-100" aria-label="Zoom out">
              <Minus className="size-4" aria-hidden />
            </button>
            <input
              type="range"
              min={1}
              max={MAX_ZOOM}
              step={0.01}
              value={pos.zoom}
              onChange={(e) => zoomTo(Number(e.target.value))}
              aria-label="Zoom"
              className="min-w-0 flex-1 accent-navy-500"
            />
            <button type="button" onClick={() => zoomTo(pos.zoom + 0.25)} className="rounded-full p-1.5 text-navy-700 ring-1 ring-sand-400 hover:bg-cream-100" aria-label="Zoom in">
              <Plus className="size-4" aria-hidden />
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={apply} className="rounded-full bg-navy-500 px-5 py-2 text-sm font-semibold text-cream-50 hover:bg-navy-700">
              Use this
            </button>
            <button type="button" onClick={() => picker.current?.click()} className="rounded-full px-4 py-2 text-sm font-semibold text-navy-500 ring-1 ring-sand-400 hover:bg-cream-100">
              Other photo
            </button>
            <button type="button" onClick={() => setImg(null)} className="px-2 py-2 text-sm font-semibold text-ink-500 underline underline-offset-4">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex items-center gap-4">
          <button
            type="button"
            onClick={() => picker.current?.click()}
            className={`flex size-28 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-sand-400 hover:bg-cream-100 ${error ? "ring-2 ring-error" : ""}`}
            aria-label={showPhoto ? "Replace photo" : "Choose a photo"}
          >
            {showPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element -- may be a local blob preview
              <img src={preview} alt="" className="size-full object-cover" />
            ) : (
              <span className="flex flex-col items-center gap-1 text-ink-500">
                <ImagePlus className="size-7" strokeWidth={1.25} aria-hidden />
                <span className="text-xs">{loading ? "Opening…" : "Add photo"}</span>
              </span>
            )}
          </button>
          <div className="flex flex-col items-start gap-1.5 text-sm">
            {showPhoto ? (
              <>
                <button type="button" onClick={adjustCurrent} disabled={loading} className="font-semibold text-navy-500 underline underline-offset-4">
                  {loading ? "Opening…" : "Adjust (move & zoom)"}
                </button>
                <button type="button" onClick={() => picker.current?.click()} className="font-semibold text-navy-500 underline underline-offset-4">
                  Replace photo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemoved(true);
                    setUnsaved(true);
                    if (fileInput.current) fileInput.current.value = "";
                  }}
                  className="font-semibold text-ink-500 underline underline-offset-4"
                >
                  Remove photo
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => picker.current?.click()} className="font-semibold text-navy-500 underline underline-offset-4">
                  Choose a photo
                </button>
                {removed && (
                  <button type="button" onClick={() => setRemoved(false)} className="font-semibold text-ink-500 underline underline-offset-4">
                    Undo remove
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {(problem || error) && <p className="mt-2 text-sm font-medium text-error">{problem ?? error}</p>}
      {!img && unsaved && <p className="mt-2 text-sm text-ink-500">Tap Save profile to keep this change.</p>}
    </div>
  );
}
