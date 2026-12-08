import { effect } from '@preact/signals';
import { geoDistance } from 'd3-geo';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { loadSites, type Coasts } from '../data/load';
import { globalMeasure, planetMeasure } from '../data/gauge';
import type { Position } from '../data/types';
import type { State } from '../state';
import { clamp, footprintPoint, isAlive, isolatedCells, nearestCoveredCell, OCEAN, PREVIEW, RAMP, SINGLE, watchBit, wrap, type Grid } from '../globe/grid';
import { interact, type Controls } from '../globe/interaction';
import { overlay, pick, pinsFor, prepareSites, type HitPin, type SitePoints } from '../globe/overlay';
import { flatRenderer, globeRenderer, type Frame } from '../globe/renderer';
import { coordinateLine, unwatchedLine, unwatchedShareLabel } from './common';
import { UnwatchedDetails, type UnwatchedDetailsData } from './Unwatched';

// The idle globe turns 2° per second until the first interaction (SPEC 7.2).
const SPIN_DEGREES_PER_MS = 2 / 1000;
const UNWATCHED_BASES = [['all', 'All footprints'], ['data', 'Data-derived only']] as const;

interface Props {
  state: State;
  grid: Grid | null;
  coasts: Coasts | null;
  unwatchedDetails: UnwatchedDetailsData | null;
  loadError: string | null;
}

export function Globe({ state, grid, coasts, unwatchedDetails, loadError }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const gpu = useRef<HTMLCanvasElement>(null);
  const lines = useRef<HTMLCanvasElement>(null);
  const coastsRef = useRef(coasts);
  const renderRef = useRef(() => {});
  const controlsRef = useRef<Controls>();
  const spin = useRef<{ angle: number; last?: number }>({ angle: 0 });
  const [renderer, setRenderer] = useState<'flat' | 'webgl2'>();
  const flat = renderer === 'flat';
  const [sight, setSight] = useState<HitPin | null>(null);
  const [cursor, setCursor] = useState<Position | null>(null);
  const [restoring, setRestoring] = useState(0);
  const { unwatched, watchers, year, zoom } = state.settings.value;
  const mask = state.renderMask.value;
  const shares = unwatchedDetails?.shares;
  const single = !unwatched && state.single.value;
  const reference = single && state.referenceWatch.value;
  const measure = single && globalMeasure(single);
  const soloArea = single && planetMeasure(single);
  const preview = state.preview.value;
  const showPreview = preview && preview !== single && isAlive(preview, year) &&
    (!unwatched || Boolean(mask & watchBit(preview)));
  const activeWatches = state.alive.value;
  const headquarters = useMemo(() => watchers ? pinsFor(activeWatches).sort((a, b) => a.city.localeCompare(b.city)) : [],
    [watchers, activeWatches]);

  useEffect(() => {
    coastsRef.current = coasts;
    renderRef.current();
  }, [coasts]);

  useEffect(() => {
    if (!grid) return;
    return effect(() => {
      const request = state.locateSolo.value;
      if (!request) return;
      state.locateSolo.value = null;
      if (state.single.peek() !== request.watch) return;
      const { center, zoom } = state.view.peek();
      const nearest = nearestCoveredCell(grid, watchBit(request.watch), center);
      if (nearest && geoDistance(center, nearest) > Math.asin(0.95 / zoom)) {
        state.update({ center: nearest }, request.save);
      }
    });
  }, [state, grid]);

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
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const flatDraw = fallback ? flatRenderer(context, grid) : null;
    function measureFrame(zoom: number): Frame {
      const { width, height } = element.getBoundingClientRect();
      const inset = width < 360 ? 0.39 : 0.43;
      const radius = zoom * (fallback ? Math.min((width - 20) / (2 * Math.PI), (height - 30) / Math.PI)
        : Math.max(1, Math.min(width, height) * inset));
      return { width, height, radius, dpr: Math.min(2, devicePixelRatio) };
    }
    let frame = measureFrame(state.view.peek().zoom);
    let drawId = 0;
    let pins: HitPin[] = [];
    let moving = false;
    let disposed = false;
    let visible = true;
    let displayed = state.view.peek().center;
    const siteCache = new Map<string, SitePoints>();
    const pending = new Set<string>();
    const footprints = new Map<number, Position | null>();
    const cellCache = new Map<number, Position[]>();
    let pinYear = -1;
    let pinLocations: ReturnType<typeof pinsFor> = [];

    function requestDraw() {
      if (!drawId && !disposed && visible) drawId = requestAnimationFrame(draw);
    }
    renderRef.current = requestDraw;

    function draw(now: number) {
      drawId = 0;
      const view = state.view.peek();
      let spinning = false;
      displayed = view.center;
      if (grid && !motion.matches && !state.interacted.peek() && !fallback) {
        // Steps are capped so a pause off screen or in a background tab resumes without a jump.
        const turn = spin.current;
        if (turn.last != null) turn.angle += Math.min(now - turn.last, 100) * SPIN_DEGREES_PER_MS;
        turn.last = now;
        displayed = [wrap(view.center[0] + turn.angle), view.center[1]];
        spinning = true;
      } else spin.current.last = undefined;
      const activeView = { ...view, center: displayed };
      frame = measureFrame(view.zoom);
      const { width, height, dpr } = frame;
      if (width < 1 || height < 1) return;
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
      const single = view.unwatched ? undefined : state.single.peek();
      const mask = grid ? state.renderMask.peek() : 0;
      const paint = { mask, single: Boolean(single),
        preview: grid && preview && preview !== single && isAlive(preview, view.year) &&
          (!view.unwatched || Boolean(mask & watchBit(preview)))
          ? watchBit(preview) : 0,
        unwatched: Boolean(grid && view.unwatched) };
      if (graphic) graphic.draw(frame, activeView, paint);
      else flatDraw?.(frame, activeView, paint);
      const selected = single ?? state.watches.find(({ id }) => id === view.selected);
      let soloCells: Position[] = [];
      if (grid && single && view.zoom < 2) {
        if (!cellCache.has(mask)) cellCache.set(mask, isolatedCells(grid, mask));
        soloCells = cellCache.get(mask)!;
      }
      const sites: SitePoints[] = [];
      if (grid) {
        for (const watch of single ? [single] : state.alive.peek()) {
          if (!watch.sites || !(view.enabled & watchBit(watch)) || view.unwatched || (watch !== selected && view.zoom < 2.5)) continue;
          const path = watch.sites;
          const points = siteCache.get(path);
          if (points) sites.push(points);
          else if (!pending.has(path)) {
            pending.add(path);
            loadSites(path).then((positions) => siteCache.set(path, prepareSites(positions))).catch(() => {})
              .finally(() => requestDraw());
          }
        }
      }
      let arc: [Position, Position] | null = null;
      if (view.watchers && grid && selected && (selected === single || isAlive(selected, view.year))) {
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
        view.watchers ? pinLocations : [], sites, soloCells, arc);
      if (spinning) requestDraw();
    }

    // Interaction ends the spin; the turned center becomes the view.
    const rememberCenter = () => {
      if (state.interacted.peek()) return;
      spin.current = { angle: 0 };
      state.update({ center: displayed }, false);
    };
    controlsRef.current = {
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
        if (moving === active) return;
        moving = active;
        requestDraw();
      },
    };
    const watchSignals = effect(() => {
      void state.view.value;
      void state.preview.value;
      void state.interacted.value;
      requestDraw();
    });
    const resize = new ResizeObserver(requestDraw);
    const observe = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      requestDraw();
    });
    const motionChanged = () => {
      if (motion.matches && spin.current.angle > 0) rememberCenter();
      requestDraw();
    };
    const lost = (event: Event) => { event.preventDefault(); setRestoring((value) => value + 1); };
    const restored = () => setRestoring((value) => value + 1);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    resize.observe(element);
    observe.observe(element);
    motion.addEventListener('change', motionChanged);
    requestDraw();
    setRenderer(fallback ? 'flat' : 'webgl2');
    return () => {
      disposed = true;
      watchSignals();
      cancelAnimationFrame(drawId);
      resize.disconnect();
      observe.disconnect();
      motion.removeEventListener('change', motionChanged);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      graphic?.dispose();
    };
  }, [state, grid, restoring]);

  // Keep pointer capture and click timing across grid and WebGL context updates.
  useEffect(() => interact(area.current!, state, {
    radius: () => controlsRef.current?.radius() ?? 1,
    rememberCenter: () => controlsRef.current?.rememberCenter(),
    probe: (x, y) => controlsRef.current?.probe(x, y),
    hover: (x, y) => controlsRef.current?.hover(x, y),
    leave: () => controlsRef.current?.leave(),
    moving: (active) => controlsRef.current?.moving(active),
  }), [state]);

  function changeZoom(factor: number) {
    controlsRef.current?.rememberCenter();
    state.update({ zoom: clamp(state.view.peek().zoom * factor, 1, 8) });
  }

  return <div class="map-stage">
    <div class="map-header">
      <span class="eyebrow map-readout"><span class="map-indicator" /> Mission Control</span>
      <span class="map-projection map-readout">{flat ? 'Equirectangular' : 'Orthographic'} / 0.25° grid</span>
    </div>
    {!state.hasProbed.value && <p class="tap-probe-hint map-readout">Tap the globe to probe a location</p>}
    <div id="map-surface" class="map-surface" ref={area} tabIndex={0} role="region" aria-label="Coverage map. The registry provides the full list of Watches."
      aria-describedby="map-keys" data-renderer={renderer}>
      <canvas ref={gpu} aria-hidden="true" hidden={flat} />
      <canvas ref={lines} aria-hidden="true" />
      {sight && <div class="pin-tooltip" style={{ top: sight.y, left: sight.x }}><strong>{sight.city}</strong>
        {sight.watches.map((watch) => <span key={watch.id}>{state.labelFor(watch)}</span>)}</div>}
    </div>
    <div class={`map-controls${unwatched ? ' controls-unwatched' : ''}`} aria-label="Map zoom">
      <button type="button" aria-label="Zoom in" disabled={zoom >= 8} onClick={() => changeZoom(1.4)}>+</button>
      <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => changeZoom(1 / 1.4)}>−</button>
    </div>
    {watchers && <details class="map-headquarters">
      <summary class="button">Headquarters</summary>
      <ul>{headquarters.map((pin) => <li key={pin.point.join(',')}>
        <strong>{pin.city}</strong><span>{pin.watches.map(({ name }) => name).join(', ')}</span>
      </li>)}</ul>
      {!headquarters.length && <p>No headquarters listed for this year.</p>}
    </details>}
    <div class={`map-bottom${unwatched && !loadError ? ' map-bottom-unwatched' : ''}`}>
      {loadError ? <span class="map-readout" role="status">{loadError}</span> :
        unwatched ? <div class="unwatched-legend map-readout">
          <strong><i /> The Unwatched</strong>
          <fieldset class="unwatched-basis">
            <legend class="sr-only">Unwatched footprints</legend>
            {UNWATCHED_BASES.map(([value, label]) => <label key={value}>
              <input type="radio" name="unwatched-basis" checked={unwatched === value}
                onChange={() => state.update({ unwatched: value })} />
              <span>{label}</span>
            </label>)}
          </fieldset>
          <dl class="unwatched-shares" aria-live="polite">
            <dt>{unwatchedShareLabel}</dt>
            <dd>{shares ? unwatchedLine(shares) : 'Calculating shares for this mask…'}</dd>
          </dl>
          {unwatchedDetails && <div class="unwatched-desktop" tabIndex={0} role="region" aria-label="Unwatched footprint details">
            <UnwatchedDetails data={unwatchedDetails} showCount />
          </div>}
        </div>
        : single && measure ? <div class="single-legend map-readout">
          <span><i style={{ background: SINGLE }} /><strong>{single.name}</strong></span>
          {soloArea && <span>{soloArea.text} of Earth’s surface</span>}
          {measure.kind !== 'area' && <span>{measure.text}</span>}
          {reference && <span>Undated reference</span>}
        </div>
        : <div class="density-legend map-readout">
          <span>Watches per cell</span>
          <div class="ramp"><span><i class="ramp-zero" style={{ background: OCEAN }} />0</span>
            {RAMP.map((color, i) => <span key={color}><i style={{ background: color }} />{i === 5 ? '6+' : i + 1}</span>)}</div>
        </div>}
      {showPreview
        ? <span class="preview-key map-readout"><i style={{ background: PREVIEW }} /> Preview</span>
        : <span class="map-coordinate map-readout">{cursor ? coordinateLine(cursor) : `${Number(zoom.toFixed(1))}×`}</span>}
    </div>
    <span id="map-keys" class="sr-only">Arrow keys rotate. Plus and minus zoom. Enter probes the center.</span>
  </div>;
}
