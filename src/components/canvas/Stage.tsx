import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../../store/useStore';
import { useRenderContext } from '../../store/selectors';
import { snap, useUiStore } from '../../store/uiStore';
import type { DrawElement } from '../../types';
import {
  backgroundSvg, elementFrameAt, FULL_FRAME, handFrameAt, paperAt, sceneOverlayAt, visibleAt, type ElementFrame,
} from '../../lib/renderFrame';
import { cameraAt, cameraForElement, elementBounds, viewBoxFor } from '../../lib/camera';
import { paperDef } from '../../assets/paper';
import { prepareGifs } from '../../lib/gif';
import { liveVideoFrames, mediaTime, onLiveFrame, syncLiveVideos } from '../../lib/video';
import { cueAt } from '../../lib/subtitles';
import { captionSprite, prepareSubtitleFont } from '../../lib/subtitleSprite';
import { pathTable, poseAt, routeD } from '../../lib/motionPath';
import { ElementNode } from './ElementNode';
import { Hand } from './Hand';
import { SelectionBox } from './SelectionBox';

interface Rect { x: number; y: number; width: number; height: number }

interface StageProps {
  /** edit: infinite paper filling the workspace; camera: the video frame at the current time */
  mode: 'edit' | 'camera';
  cssWidth: number;
  cssHeight: number;
  /** visible canvas rect (edit mode) */
  editView?: Rect;
  /** camera boundary in canvas coords (edit mode) */
  boundary?: Rect;
  /** pan request in canvas units (edit mode, dragging empty paper) */
  onPan: (dxCanvas: number, dyCanvas: number) => void;
}

type DragState =
  | { mode: 'move'; items: { id: string; offsetX: number; offsetY: number }[]; moved: boolean }
  | { mode: 'scale'; id: string; startDist: number; startScale: number }
  | { mode: 'rotate'; id: string; startAngle: number; startRotation: number }
  | { mode: 'pan'; lastX: number; lastY: number; moved: boolean }
  | { mode: 'marquee'; x0: number; y0: number; x1: number; y1: number; additive: boolean }
  | { mode: 'pathPoint'; id: string; index: number };

const ACCENT = '#0d9d97';
const CLICK_SLOP = 4; // px of movement below which a drag counts as a click
const GUIDE_SNAP_PX = 6;

export function Stage({ mode, cssWidth, cssHeight, editView, boundary, onPan }: StageProps) {
  const { t } = useTranslation();
  const project = useStore((s) => s.project);
  const currentTime = useStore((s) => s.currentTime);
  const isPlaying = useStore((s) => s.isPlaying);
  const selectedId = useStore((s) => s.selectedId);
  const selectedIds = useStore((s) => s.selectedIds);
  const select = useStore((s) => s.select);
  const toggleSelect = useStore((s) => s.toggleSelect);
  const selectMany = useStore((s) => s.selectMany);
  const updateElement = useStore((s) => s.updateElement);
  const updateElements = useStore((s) => s.updateElements);
  const showGuides = useUiStore((s) => s.showGuides);
  const lowQuality = useUiStore((s) => s.lowQualityPreview);
  const pathEditId = useUiStore((s) => s.pathEditId);
  const setUi = useUiStore((s) => s.set);
  const ctx = useRenderContext();
  const { ordered, timeline } = ctx;

  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [panning, setPanning] = useState(false);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});

  // GIFs decode and fonts load in the background: paint again once they are ready
  const [loads, setLoads] = useState(0);
  const repaint = () => setLoads((n) => n + 1);
  useEffect(() => {
    let live = true;
    void prepareGifs(ctx.stacked.map((e) => e.image?.src)).then((fresh) => { if (fresh && live) repaint(); });
    return () => { live = false; };
  }, [ctx.stacked]);
  const subtitleFont = ctx.subtitles?.font;
  useEffect(() => {
    if (subtitleFont) void prepareSubtitleFont(ctx.subtitles ?? undefined, project).then(repaint);
  }, [subtitleFont, project.fonts]);
  const stillFrame = useMemo(() => ({ ...FULL_FRAME }), [loads]);
  // a video clip shows a new frame whenever its player has one
  useEffect(() => onLiveFrame(repaint), []);
  const stillVideoFrames = useRef(new Map<string, { href: string; frame: ElementFrame }>());

  const cameraMode = mode === 'camera';
  const selected = ordered.find((e) => e.id === selectedId) ?? null;
  const selectedEls = useMemo(
    () => selectedIds.map((id) => ordered.find((e) => e.id === id)).filter((e): e is DrawElement => !!e),
    [selectedIds, ordered],
  );

  // Edit view shows the finished scribe with no hand on an endless sheet;
  // camera view is the time-based picture the video will contain.
  const vb: Rect = cameraMode
    ? viewBoxFor(cameraAt(currentTime, timeline, project), project)
    : editView ?? { x: 0, y: 0, width: project.width, height: project.height };
  const hand = cameraMode ? handFrameAt(ordered, currentTime, project, timeline) : null;
  const paperNow = paperAt(ctx, currentTime);
  const { paper: paperId, background } = cameraMode ? paperNow : project;
  // the background picture fills the frame: the video frame, or the camera boundary while editing
  const bgImage = paperNow.image;
  const bgArea = cameraMode ? vb : boundary;
  const paper = paperDef(paperId);
  const defs = paper.defs(background);
  const interactive = !isPlaying;
  const pxPerUnit = cssWidth / vb.width; // screen px per canvas unit
  const overlay = cameraMode ? sceneOverlayAt(currentTime, ctx.scenes) : null;
  const drawn = cameraMode ? visibleAt(ctx, currentTime) : ctx.stacked;
  // the words on screen; while editing, the first line stands in so the settings can be seen
  const cue = ctx.subtitles ? cueAt(ctx.cues, currentTime) ?? (cameraMode ? null : ctx.cues[0] ?? null) : null;
  // a word-by-word caption shown while editing stops part-way, so its look can be seen
  const cueTime = cue && !cameraMode && (currentTime < cue.start || currentTime >= cue.end) ? cue.start + (cue.end - cue.start) * 0.45 : currentTime;
  const subtitle = cue ? captionSprite(cue, ctx.subtitles!, project.width, project.height, cueTime) : null;
  const subtitleArea = cameraMode ? vb : boundary;

  // video clips: while editing they hold the frame they open on; in camera view they follow the time
  const videoEls = drawn.filter((e) => e.video && e.image);
  const videoClips = videoEls.map((el) => ({ el, clock: cameraMode ? currentTime - el.startTime : 0 }));
  const clipKey = videoClips.map((c) => `${c.el.id}:${c.el.video!.src.length}:${c.el.video!.start ?? 0}:${c.el.video!.loop ? 1 : 0}:${mediaTime(c.el.video!, c.clock)}`).join('|');
  const playingClips = isPlaying && cameraMode;
  useEffect(() => { syncLiveVideos(videoClips, playingClips); }, [clipKey, playingClips]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { syncLiveVideos([], false); }, []);
  const videoHrefs = videoEls.length ? liveVideoFrames() : null;

  // Where the camera will be while the selected element draws. Shown (as a
  // passive outline under the artwork) only when it differs from the
  // on-screen boundary — when they coincide the boundary says it all.
  const cameraGuide = useMemo(() => {
    if (!selected || cameraMode || selectedIds.length !== 1) return null;
    const idx = ordered.findIndex((e) => e.id === selected.id);
    if (idx === -1) return null;
    const r = viewBoxFor(cameraForElement(idx, ordered, project), project);
    if (boundary) {
      const tol = Math.min(boundary.width, boundary.height) * 0.03;
      const same =
        Math.abs(r.x - boundary.x) < tol && Math.abs(r.y - boundary.y) < tol &&
        Math.abs(r.width - boundary.width) < tol && Math.abs(r.height - boundary.height) < tol;
      if (same) return null;
    }
    return r;
  }, [selected, selectedIds.length, cameraMode, ordered, project, boundary]);

  // Motion path of the selected element (or the one being drawn): its route on
  // the board, from the element's centre. Points are stored as offsets from that
  // centre, so the route moves with the element.
  const routeEl = (pathEditId ? ordered.find((e) => e.id === pathEditId) : selectedEls.length === 1 ? selected : null) ?? null;
  const route = useMemo(() => {
    if (!routeEl?.motion || cameraMode) return null;
    const b = elementBounds(routeEl);
    const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const p0 = routeEl.motion.points[0] ?? { x: 0, y: 0 };
    const abs = routeEl.motion.points.map((p) => ({ x: c.x + p.x - p0.x, y: c.y + p.y - p0.y }));
    const smooth = routeEl.motion.smooth !== false;
    const end = abs.length > 1 ? poseAt(pathTable(abs, smooth), 1) : null;
    return { id: routeEl.id, centre: c, p0, abs, d: abs.length > 1 ? routeD(abs, smooth) : '', endAngle: end?.angle ?? 0 };
  }, [routeEl, cameraMode]);
  const editingRoute = !!pathEditId && route?.id === pathEditId;

  // leave path drawing when its element is deselected or deleted
  useEffect(() => {
    if (pathEditId && (selectedId !== pathEditId || !ordered.some((e) => e.id === pathEditId))) setUi({ pathEditId: null });
  }, [pathEditId, selectedId, ordered, setUi]);

  const toCanvasPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: vb.x + ((clientX - rect.left) / rect.width) * vb.width,
      y: vb.y + ((clientY - rect.top) / rect.height) * vb.height,
    };
  };

  const capture = (e: React.PointerEvent) => {
    try { svgRef.current?.setPointerCapture(e.pointerId); } catch { /* noop */ }
  };

  const onElementPointerDown = (e: React.PointerEvent, el: DrawElement) => {
    if (e.button !== 0 || isPlaying || el.locked) return;
    e.stopPropagation();
    let ids: string[];
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      toggleSelect(el.id);
      ids = selectedIds.includes(el.id) ? selectedIds.filter((x) => x !== el.id) : [...selectedIds, el.id];
    } else if (selectedIds.includes(el.id)) {
      ids = selectedIds;
      if (selectedId !== el.id) selectMany([...selectedIds.filter((x) => x !== el.id), el.id]);
    } else {
      select(el.id);
      ids = [el.id];
    }
    const p = toCanvasPoint(e.clientX, e.clientY);
    const all = useStore.getState().elements;
    const items = ids
      .map((id) => all.find((x) => x.id === id))
      .filter((x): x is DrawElement => !!x && !x.locked)
      .map((x) => ({ id: x.id, offsetX: p.x - x.x, offsetY: p.y - x.y }));
    dragRef.current = { mode: 'move', items, moved: false };
    capture(e);
  };

  const onHandleDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !selected) return;
    e.stopPropagation();
    const p = toCanvasPoint(e.clientX, e.clientY);
    const dist = Math.hypot(p.x - selected.x, p.y - selected.y);
    dragRef.current = { mode: 'scale', id: selected.id, startDist: Math.max(dist, 1), startScale: selected.scale };
    capture(e);
  };

  const onRotateDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !selected) return;
    e.stopPropagation();
    const p = toCanvasPoint(e.clientX, e.clientY);
    const a = (Math.atan2(p.y - selected.y, p.x - selected.x) * 180) / Math.PI;
    dragRef.current = { mode: 'rotate', id: selected.id, startAngle: a, startRotation: selected.rotation };
    capture(e);
  };

  // empty paper: left-drag pans (hand cursor); shift-drag draws a marquee; a plain click deselects
  const onPaperPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || isPlaying) return;
    if (cameraMode) { select(null); return; }
    if (e.shiftKey) {
      const p = toCanvasPoint(e.clientX, e.clientY);
      dragRef.current = { mode: 'marquee', x0: p.x, y0: p.y, x1: p.x, y1: p.y, additive: true };
      capture(e);
      return;
    }
    dragRef.current = { mode: 'pan', lastX: e.clientX, lastY: e.clientY, moved: false };
    setPanning(true);
    capture(e);
  };

  // drawing a motion path: a click anywhere on the board adds the next point
  const onRouteBoardDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !route) return;
    e.stopPropagation();
    const el = useStore.getState().elements.find((x) => x.id === route.id);
    if (!el?.motion) return;
    const p = toCanvasPoint(e.clientX, e.clientY);
    const point = { x: Math.round(p.x - route.centre.x + route.p0.x), y: Math.round(p.y - route.centre.y + route.p0.y) };
    updateElement(el.id, { motion: { ...el.motion, points: [...el.motion.points, point] } });
    // keep the pointer: dragging right away moves the new point
    dragRef.current = { mode: 'pathPoint', id: el.id, index: el.motion.points.length };
    capture(e);
  };

  const onRoutePointDown = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0 || !route || index === 0) return;
    e.stopPropagation();
    dragRef.current = { mode: 'pathPoint', id: route.id, index };
    capture(e);
  };

  /** Smart guides: pull a single moving element onto other elements' edges/centres. */
  const guideSnap = (el: DrawElement, x: number, y: number): { x: number; y: number; gx?: number; gy?: number } => {
    if (!showGuides || cameraMode) return { x, y };
    const tol = GUIDE_SNAP_PX / pxPerUnit;
    const b = elementBounds({ ...el, x, y });
    const mine = { xs: [b.x, b.x + b.width / 2, b.x + b.width], ys: [b.y, b.y + b.height / 2, b.y + b.height] };
    let best: { dx: number; dy: number; gx?: number; gy?: number } = { dx: 0, dy: 0 };
    let bx = tol, by = tol;
    const others = ordered.filter((o) => o.id !== el.id && !selectedIds.includes(o.id));
    const targets = others.map((o) => elementBounds(o));
    // the video frame edges count too
    targets.push({ x: 0, y: 0, width: project.width, height: project.height });
    for (const o of targets) {
      const oxs = [o.x, o.x + o.width / 2, o.x + o.width];
      const oys = [o.y, o.y + o.height / 2, o.y + o.height];
      for (const mx of mine.xs) for (const ox of oxs) {
        const d = Math.abs(mx - ox);
        if (d < bx) { bx = d; best = { ...best, dx: ox - mx, gx: ox }; }
      }
      for (const my of mine.ys) for (const oy of oys) {
        const d = Math.abs(my - oy);
        if (d < by) { by = d; best = { ...best, dy: oy - my, gy: oy }; }
      }
    }
    return { x: x + best.dx, y: y + best.dy, gx: best.gx, gy: best.gy };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode === 'pan') {
      const dx = e.clientX - drag.lastX;
      const dy = e.clientY - drag.lastY;
      if (!drag.moved && Math.hypot(dx, dy) < CLICK_SLOP) return;
      drag.moved = true;
      onPan(dx / pxPerUnit, dy / pxPerUnit);
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      return;
    }
    if (drag.mode === 'marquee') {
      const p = toCanvasPoint(e.clientX, e.clientY);
      drag.x1 = p.x; drag.y1 = p.y;
      setMarquee({
        x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1),
        width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0),
      });
      return;
    }
    const p = toCanvasPoint(e.clientX, e.clientY);
    if (drag.mode === 'pathPoint') {
      const el = useStore.getState().elements.find((x) => x.id === drag.id);
      if (!el?.motion || !route) return;
      const points = el.motion.points.slice();
      points[drag.index] = { x: Math.round(snap(p.x) - route.centre.x + route.p0.x), y: Math.round(snap(p.y) - route.centre.y + route.p0.y) };
      updateElement(el.id, { motion: { ...el.motion, points } });
      return;
    }
    if (drag.mode === 'move') {
      drag.moved = true;
      if (drag.items.length === 1) {
        const it = drag.items[0];
        const el = useStore.getState().elements.find((x) => x.id === it.id);
        if (!el) return;
        let x = snap(p.x - it.offsetX), y = snap(p.y - it.offsetY);
        const g = guideSnap(el, x, y);
        x = g.x; y = g.y;
        setGuides({ x: g.gx, y: g.gy });
        updateElement(it.id, { x, y });
      } else {
        const lead = drag.items[0];
        const dx = snap(p.x - lead.offsetX) - (p.x - lead.offsetX);
        const dy = snap(p.y - lead.offsetY) - (p.y - lead.offsetY);
        const pos = new Map(drag.items.map((it) => [it.id, { x: p.x - it.offsetX + dx, y: p.y - it.offsetY + dy }]));
        updateElements([...pos.keys()], (el) => pos.get(el.id)!);
      }
    } else if (drag.mode === 'scale') {
      const el = useStore.getState().elements.find((el) => el.id === drag.id);
      if (!el) return;
      const dist = Math.hypot(p.x - el.x, p.y - el.y);
      const next = drag.startScale * (dist / drag.startDist);
      updateElement(drag.id, { scale: Math.max(0.02, Math.min(next, 50)) });
    } else if (drag.mode === 'rotate') {
      const el = useStore.getState().elements.find((el) => el.id === drag.id);
      if (!el) return;
      const a = (Math.atan2(p.y - el.y, p.x - el.x) * 180) / Math.PI;
      let rot = drag.startRotation + (a - drag.startAngle);
      if (e.shiftKey) rot = Math.round(rot / 15) * 15;
      rot = ((rot + 180) % 360 + 360) % 360 - 180;
      updateElement(drag.id, { rotation: Math.round(rot * 10) / 10 });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (drag?.mode === 'pan') {
      if (!drag.moved) select(null);
      setPanning(false);
    }
    if (drag?.mode === 'marquee') {
      const r = {
        x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1),
        width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0),
      };
      const hit = ordered.filter((el) => {
        if (el.locked) return false;
        const b = elementBounds(el);
        return b.x < r.x + r.width && b.x + b.width > r.x && b.y < r.y + r.height && b.y + b.height > r.y;
      }).map((el) => el.id);
      selectMany(drag.additive ? Array.from(new Set([...selectedIds, ...hit])) : hit);
      setMarquee(null);
    }
    setGuides({});
    dragRef.current = null;
    try { svgRef.current?.releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };

  const guideStroke = 1.5 / pxPerUnit;

  return (
    <svg
      ref={svgRef}
      viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`}
      preserveAspectRatio="none"
      shapeRendering={lowQuality && isPlaying ? 'optimizeSpeed' : undefined}
      className={lowQuality && isPlaying ? 'df-lowq' : undefined}
      style={{
        width: cssWidth,
        height: cssHeight,
        display: 'block',
        ...(cameraMode
          ? { borderRadius: 4, boxShadow: '0 8px 30px rgba(25, 35, 55, 0.18), 0 1px 3px rgba(25, 35, 55, 0.1)' }
          : {}),
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {defs && <defs dangerouslySetInnerHTML={{ __html: defs }} />}
      {/* paper covers whatever is visible (the canvas is infinite) */}
      <rect
        x={vb.x}
        y={vb.y}
        width={vb.width}
        height={vb.height}
        fill={paper.fill(background)}
        style={{ cursor: cameraMode || isPlaying ? 'default' : panning ? 'grabbing' : 'grab' }}
        onPointerDown={onPaperPointerDown}
      />
      {bgImage && bgArea && (
        <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: backgroundSvg(bgImage, bgArea, 'stage-bg') }} />
      )}

      {/* camera boundary: what the video captures from here */}
      {!cameraMode && boundary && (
        <g pointerEvents="none">
          <rect
            x={boundary.x}
            y={boundary.y}
            width={boundary.width}
            height={boundary.height}
            fill="none"
            stroke="#5b6472"
            strokeOpacity={0.7}
            strokeWidth={guideStroke}
            strokeDasharray={`${10 / pxPerUnit} ${8 / pxPerUnit}`}
          />
          <text
            x={boundary.x + 12 / pxPerUnit}
            y={boundary.y + boundary.height + 18 / pxPerUnit}
            fontSize={12 / pxPerUnit}
            fontFamily="Inter, system-ui, sans-serif"
            fill="#5b6472"
          >
            {t('canvas.boundary')}
          </text>
        </g>
      )}

      {/* the selected element's shot: an outline only — the Inspector's Camera section moves it */}
      {cameraGuide && (
        <g pointerEvents="none">
          <rect
            x={cameraGuide.x}
            y={cameraGuide.y}
            width={cameraGuide.width}
            height={cameraGuide.height}
            fill={ACCENT}
            fillOpacity={0.035}
            stroke={ACCENT}
            strokeOpacity={0.6}
            strokeWidth={guideStroke}
            strokeDasharray={`${8 / pxPerUnit} ${6 / pxPerUnit}`}
            rx={4 / pxPerUnit}
          />
          <text
            x={cameraGuide.x + 12 / pxPerUnit}
            y={cameraGuide.y + cameraGuide.height - 10 / pxPerUnit}
            fontSize={11.5 / pxPerUnit}
            fontFamily="Inter, system-ui, sans-serif"
            fill={ACCENT}
            fillOpacity={0.9}
          >
            {selected?.camera === 'previous'
              ? 'camera while this draws (unchanged from the previous element)'
              : selected?.camera === 'whole'
                ? 'camera while this draws (everything)'
                : selected?.camera === 'scene'
                  ? 'camera while this draws (the scene)'
                  : selected?.camera === 'auto'
                    ? 'camera while this draws (zoomed in)'
                    : 'camera while this draws'}
          </text>
        </g>
      )}

      {drawn.map((el) => {
        let frame = cameraMode ? elementFrameAt(el, currentTime, vb, project.width) : stillFrame;
        if (!frame) return null;
        const href = el.video ? videoHrefs?.get(el.id) : undefined;
        if (href && cameraMode) frame.mediaHref = href;
        else if (href) {
          // the same frame object while the picture stays the same, so the element doesn't redraw
          const kept = stillVideoFrames.current.get(el.id);
          if (kept?.href === href && kept.frame.gifClock === stillFrame.gifClock) frame = kept.frame;
          else {
            frame = { ...stillFrame, mediaHref: href };
            stillVideoFrames.current.set(el.id, { href, frame });
          }
        }
        return (
          <ElementNode
            key={el.id}
            element={el}
            frame={frame}
            interactive={interactive && !cameraMode}
            onPointerDown={onElementPointerDown}
          />
        );
      })}

      <Hand frame={hand} />

      {overlay && overlay.amount > 0 && (
        overlay.kind === 'fade' ? (
          <rect x={vb.x} y={vb.y} width={vb.width} height={vb.height} fill={overlay.color ?? background} opacity={overlay.amount} pointerEvents="none" />
        ) : (
          <rect x={vb.x + vb.width * (overlay.amount * 2 - 1)} y={vb.y} width={vb.width} height={vb.height} fill={overlay.color ?? background} pointerEvents="none" />
        )
      )}

      {subtitle && subtitleArea && (
        <image
          href={subtitle.url()}
          x={subtitleArea.x + subtitle.x * subtitleArea.width}
          y={subtitleArea.y + subtitle.y * subtitleArea.height}
          width={subtitle.width * subtitleArea.width}
          height={subtitle.height * subtitleArea.height}
          preserveAspectRatio="none"
          pointerEvents="none"
        />
      )}

      {/* smart guides */}
      {guides.x !== undefined && (
        <line x1={guides.x} y1={vb.y} x2={guides.x} y2={vb.y + vb.height} stroke="#ff4d8d" strokeWidth={1 / pxPerUnit} pointerEvents="none" />
      )}
      {guides.y !== undefined && (
        <line x1={vb.x} y1={guides.y} x2={vb.x + vb.width} y2={guides.y} stroke="#ff4d8d" strokeWidth={1 / pxPerUnit} pointerEvents="none" />
      )}


      {!isPlaying && !cameraMode && selectedEls.map((el) => (
        <SelectionBox
          key={el.id}
          element={el}
          zoom={pxPerUnit}
          handles={selectedEls.length === 1}
          locked={el.locked}
          onHandleDown={onHandleDown}
          onRotateDown={onRotateDown}
        />
      ))}

      {marquee && (
        <rect
          x={marquee.x} y={marquee.y} width={marquee.width} height={marquee.height}
          fill={ACCENT} fillOpacity={0.08} stroke={ACCENT} strokeWidth={1 / pxPerUnit}
          strokeDasharray={`${4 / pxPerUnit} ${3 / pxPerUnit}`} pointerEvents="none"
        />
      )}

      {/* motion path: the route the element travels; while drawing, clicks add points */}
      {route && !isPlaying && (
        <g data-testid="motion-route">
          {editingRoute && (
            <rect
              x={vb.x} y={vb.y} width={vb.width} height={vb.height}
              fill="transparent" style={{ cursor: 'crosshair' }}
              onPointerDown={onRouteBoardDown}
            />
          )}
          {route.d && (
            <path
              d={route.d} fill="none" stroke={ACCENT} strokeWidth={2.5 / pxPerUnit}
              strokeDasharray={`${9 / pxPerUnit} ${6 / pxPerUnit}`} strokeLinecap="round" pointerEvents="none"
            />
          )}
          {route.abs.length > 1 && (() => {
            const end = route.abs[route.abs.length - 1];
            const s = 12 / pxPerUnit;
            return (
              <path
                d={`M${s} 0 L${-s} ${-s * 0.7} L${-s * 0.5} 0 L${-s} ${s * 0.7} Z`} fill={ACCENT} pointerEvents="none"
                transform={`translate(${end.x} ${end.y}) rotate(${route.endAngle})`}
              />
            );
          })()}
          {route.abs.map((pt, i) => (
            <circle
              key={i} cx={pt.x} cy={pt.y} r={(i === 0 ? 5 : 6.5) / pxPerUnit}
              fill={i === 0 ? ACCENT : '#ffffff'} stroke={ACCENT} strokeWidth={2 / pxPerUnit}
              style={{ cursor: editingRoute && i > 0 ? 'move' : 'default' }}
              pointerEvents={editingRoute && i > 0 ? 'all' : 'none'}
              onPointerDown={(e) => onRoutePointDown(e, i)}
            />
          ))}
        </g>
      )}
    </svg>
  );
}
