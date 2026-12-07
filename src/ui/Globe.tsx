import { effect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { loadSites, type Coasts } from '../data/load';
import type { Position } from '../data/types';
import type { State } from '../state';
import { clamp, footprintPoint, isAlive, RAMP, unwatchedShares, watchBit, wrap, type Grid } from '../globe/grid';
import { interact } from '../globe/interaction';
import { overlay, pick, pinsFor, type HitPin } from '../globe/overlay';
import { flatRenderer, globeRenderer, type Frame } from '../globe/renderer';
import { coordinateLine, percent } from './common';

interface Props {
  state: State;
  grid: Grid | null;
  coasts: Coasts | null;
  loadError: string | null;
}

export function Globe({ state, grid, coasts, loadError }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const gpu = useRef<HTMLCanvasElement>(null);
  const lines = useRef<HTMLCanvasElement>(null);
  const coastsRef = useRef(coasts);
  const renderRef = useRef(() => {});
  const freezeRef = useRef(() => {});
  const [flat, setFlat] = useState(false);
  const [sight, setSight] = useState<HitPin | null>(null);
  const [cursor, setCursor] = useState<Position | null>(null);
  const [restoring, setRestoring] = useState(0);
  const { unwatched, zoom } = state.view.value;
  const mask = state.currentMask.value;
  const cachedShares = useRef<{ grid: Grid; mask: number; shares: ReturnType<typeof unwatchedShares> }>();
  if (grid && unwatched && (cachedShares.current?.grid !== grid || cachedShares.current.mask !== mask)) {
    cachedShares.current = { grid, mask, shares: unwatchedShares(grid, mask) };
  }
  const shares = grid && unwatched ? cachedShares.current?.shares : null;

  useEffect(() => {
    coastsRef.current = coasts;
    renderRef.current();
  }, [coasts]);

  useEffect(() => {
    const element = area.current!;
    const canvas = gpu.current!;
    const vector = lines.current!;
    const context = vector.getContext('2d')!;
    let graphic: ReturnType<typeof globeRenderer> = null;
    try {
      graphic = globeRenderer(canvas, grid);
    } catch {
      // The 2D renderer also handles a WebGL driver that cannot compile the shader.
    }
    const fallback = !graphic;
    setFlat(fallback);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const flatDraw = fallback ? flatRenderer(context, grid) : null;
    let frame: Frame = { width: 0, height: 0, radius: 1, dpr: 1 };
    let drawId = 0, lastTime = 0, rotation = 0;
    let pins: HitPin[] = [];
    let moving = false;
    let disposed = false;
    let visible = true;
    let displayed = state.view.peek().center;
    const siteCache = new Map<string, Position[]>();
    const pending = new Set<string>();
    const footprints = new Map<number, Position | null>();
    let pinYear = -1;
    let pinLocations: ReturnType<typeof pinsFor> = [];

    function requestDraw() {
      if (!drawId && !disposed && visible) drawId = requestAnimationFrame(draw);
    }
    renderRef.current = requestDraw;

    function draw(now: number) {
      drawId = 0;
      const view = state.view.peek();
      const spinning = !motion.matches && !state.interacted.peek() && !fallback;
      if (spinning && lastTime) rotation += Math.min(now - lastTime, 32) / 500;
      displayed = spinning ? [wrap(view.center[0] + rotation), view.center[1]] : view.center;
      lastTime = now;
      const activeView = { ...view, center: displayed };
      const { width, height } = element.getBoundingClientRect();
      if (width < 1 || height < 1) return;
      const dpr = Math.min(2, devicePixelRatio);
      const radius = view.zoom * (fallback ? Math.min((width - 20) / (2 * Math.PI), (height - 30) / Math.PI)
        : Math.max(1, Math.min(width * 0.43, height * 0.43)));
      frame = { width, height, radius, dpr };
      for (const surface of [canvas, vector]) {
        const w = Math.round(width * dpr), h = Math.round(height * dpr);
        if (surface.width !== w || surface.height !== h) {
          surface.width = w;
          surface.height = h;
        }
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const preview = state.preview.peek();
      const paint = { mask: grid ? (view.unwatched ? state.currentMask.peek() : state.densityMask.peek()) : 0,
        preview: grid && preview && isAlive(preview, view.year) && (!view.unwatched || !state.blankets.includes(preview) || view.blankets)
          ? watchBit(preview) : 0,
        unwatched: Boolean(grid && view.unwatched) };
      if (graphic) graphic.draw(frame, activeView, paint);
      else flatDraw?.(frame, activeView, paint);
      const selected = state.watches.find(({ id }) => id === view.selected);
      const sites: Position[] = [];
      if (grid) {
        for (const watch of state.alive.peek()) {
          if (!watch.sites || !(view.enabled & watchBit(watch)) || (watch !== selected && view.zoom < 2.5)) continue;
          const path = watch.sites;
          if (siteCache.has(path)) sites.push(...siteCache.get(path)!);
          else if (!pending.has(path)) {
            pending.add(path);
            loadSites(path).then((points) => siteCache.set(path, points)).catch(() => siteCache.set(path, []))
              .finally(() => requestDraw());
          }
        }
      }
      let arc: [Position, Position] | null = null;
      if (view.watchers && grid && selected && isAlive(selected, view.year)) {
        const lead = selected.operators.find(({ role, hq }) => role === 'lead' && hq)?.hq;
        const bit = watchBit(selected);
        if (bit && lead) {
          if (!footprints.has(bit)) footprints.set(bit, footprintPoint(grid.coverage, bit));
          const end = footprints.get(bit);
          if (end) arc = [[lead.lon, lead.lat], end];
        }
      }
      if (view.watchers && view.year !== pinYear) {
        pinLocations = pinsFor(state.alive.peek());
        pinYear = view.year;
      }
      pins = overlay(context, frame, activeView, fallback, moving || spinning, coastsRef.current,
        view.watchers ? pinLocations : [], sites, arc);
      if (spinning) requestDraw();
    }

    const rememberCenter = () => {
      if (!state.interacted.peek()) state.update({ center: displayed }, false);
    };
    freezeRef.current = rememberCenter;
    const controls = interact(element, state, {
      radius: () => frame.radius,
      rememberCenter,
      probe(x, y) {
        const pin = pins.find((item) => Math.hypot(x - item.x, y - item.y) <= item.radius + 3);
        if (pin) {
          setSight(pin);
          return;
        }
        const point = pick(frame, state.view.peek(), fallback, x, y);
        if (point) state.selectProbe(point);
      },
      hover(x, y) {
        const pin = pins.find((item) => Math.hypot(x - item.x, y - item.y) <= item.radius + 3);
        setSight(pin ?? null);
        setCursor(pick(frame, { ...state.view.peek(), center: displayed }, fallback, x, y));
      },
      leave() { setSight(null); setCursor(null); },
      moving(active) {
        moving = active;
        requestDraw();
      },
    });
    const watchSignals = effect(() => {
      void state.view.value;
      void state.preview.value;
      void state.interacted.value;
      requestDraw();
    });
    const resize = new ResizeObserver(requestDraw);
    const observe = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      lastTime = 0;
      requestDraw();
    });
    const lost = (event: Event) => { event.preventDefault(); setRestoring((value) => value + 1); };
    const restored = () => setRestoring((value) => value + 1);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    resize.observe(element);
    observe.observe(element);
    motion.addEventListener('change', requestDraw);
    requestDraw();
    return () => {
      disposed = true;
      controls();
      watchSignals();
      cancelAnimationFrame(drawId);
      resize.disconnect();
      observe.disconnect();
      motion.removeEventListener('change', requestDraw);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      graphic?.dispose();
    };
  }, [state, grid, restoring]);

  function changeZoom(factor: number) {
    freezeRef.current();
    state.update({ zoom: clamp(state.view.peek().zoom * factor, 1, 8) });
  }

  return <div class="map-stage">
    <div class="map-header">
      <span class="eyebrow"><span class="map-indicator" /> Mission Control</span>
      <span class="map-projection">{flat ? 'Equirectangular' : 'Orthographic'} / 0.25° grid</span>
    </div>
    <div class="map-surface" ref={area} tabIndex={0} role="region" aria-label="Coverage map. The registry provides the full list of Watches."
      aria-describedby="map-keys" data-renderer={flat ? 'flat' : 'webgl2'}>
      <canvas ref={gpu} aria-hidden="true" hidden={flat} />
      <canvas ref={lines} aria-hidden="true" />
      {sight && <div class="pin-tooltip" style={{ top: sight.y, left: sight.x }}><strong>{sight.city}</strong>
        {sight.watches.map((watch) => <span key={watch.id}>{watch.noun}</span>)}</div>}
    </div>
    <div class="map-controls" aria-label="Map zoom">
      <button type="button" aria-label="Zoom in" disabled={zoom >= 8} onClick={() => changeZoom(1.4)}>+</button>
      <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => changeZoom(1 / 1.4)}>−</button>
    </div>
    <div class="map-bottom">
      {loadError ? <span role="status">{loadError}</span> :
        unwatched ? <div class="unwatched-legend">
          <span><i /> The Unwatched</span>
          {shares && <span>Earth {percent(shares.surface)} · Land {percent(shares.land)} · Ocean {percent(shares.ocean)}</span>}
        </div>
        : <div class="density-legend">
          <span>Watches per cell</span>
          <div class="ramp">{RAMP.map((color, i) => <span key={color}><i style={{ background: color }} />{i === 5 ? '6+' : i + 1}</span>)}</div>
        </div>}
      <span class="map-coordinate">{cursor ? coordinateLine(cursor) : `${Number(zoom.toFixed(1))}×`}</span>
    </div>
    <span id="map-keys" class="sr-only">Arrow keys rotate. Plus and minus zoom. Enter probes the center.</span>
  </div>;
}
