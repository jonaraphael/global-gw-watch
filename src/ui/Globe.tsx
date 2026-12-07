import { effect } from '@preact/signals';
import { geoDistance } from 'd3-geo';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { loadSites, type Coasts } from '../data/load';
import { globalMeasure, planetMeasure } from '../data/gauge';
import type { Position, RegistryData } from '../data/types';
import type { State } from '../state';
import { clamp, footprintPoint, isAlive, isolatedCells, nearestCoveredCell, OCEAN, PREVIEW, RAMP, SINGLE, unwatchedShares, watchBit, wrap, type Grid } from '../globe/grid';
import { interact } from '../globe/interaction';
import { overlay, pick, pinsFor, prepareSites, type HitPin, type SitePoints } from '../globe/overlay';
import { flatRenderer, globeRenderer, type Frame } from '../globe/renderer';
import { coordinateLine, percent, unwatchedLine } from './common';

const INTRO_DURATION = 4500;
const UNWATCHED_BASES = [['all', 'All footprints'], ['data', 'Data-derived only']] as const;

interface Props {
  state: State;
  grid: Grid | null;
  coasts: Coasts | null;
  coverage: RegistryData['coverage'];
  loadError: string | null;
}

export function Globe({ state, grid, coasts, coverage, loadError }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const gpu = useRef<HTMLCanvasElement>(null);
  const lines = useRef<HTMLCanvasElement>(null);
  const coastsRef = useRef(coasts);
  const renderRef = useRef(() => {});
  const freezeRef = useRef(() => {});
  const introStart = useRef<number>();
  const [flat, setFlat] = useState(false);
  const [sight, setSight] = useState<HitPin | null>(null);
  const [cursor, setCursor] = useState<Position | null>(null);
  const [restoring, setRestoring] = useState(0);
  const [figure, setFigure] = useState<{ grid: Grid; mask: number; shares: ReturnType<typeof unwatchedShares> } | null>(null);
  const { unwatched, watchers, year, zoom, blankets } = state.settings.value;
  const unwatchedWatches = state.unwatchedWatches.value;
  const mask = state.renderMask.value;
  const censusCoverage = typeof coverage === 'object' && coverage.year === year ? coverage : null;
  const published = censusCoverage?.unwatched[unwatched === 'data' ? 'data_only' : 'all'];
  const censusFigure = published?.mask === mask ? published : null;
  const gridFigure = figure?.grid === grid && figure.mask === mask ? figure.shares : null;
  const shares = censusFigure ?? gridFigure;
  const largest = censusFigure?.largest_sole_contributor;
  const soleContributor = largest
    ? state.watches.find((watch) => watch.id === largest.id)
    : unwatchedWatches.find((watch) => watch.footprint.bit === gridFigure?.soleBit);
  const soleShare = largest?.share_of_earth ?? gridFigure?.soleShare ?? 0;
  const calculating = Boolean(unwatched && grid && !censusFigure);
  const single = !unwatched && state.single.value;
  const reference = single && state.referenceWatch.value;
  const measure = single && globalMeasure(single);
  const soloArea = single && planetMeasure(single);
  const preview = state.preview.value;
  const showPreview = preview && preview !== single && isAlive(preview, year) &&
    (!unwatched || Boolean(mask & watchBit(preview)));
  const activeWatches = state.alive.value;
  const noFootprint = censusCoverage?.no_footprint_operating ?? activeWatches.filter((watch) => !watchBit(watch)).length;
  const headquarters = useMemo(() => watchers ? pinsFor(activeWatches).sort((a, b) => a.city.localeCompare(b.city)) : [],
    [watchers, activeWatches]);
  const vintages = unwatched ? [...new Set(unwatchedWatches.flatMap(({ footprint }) => footprint.vintage ? [footprint.vintage] : []))].sort() : [];
  useEffect(() => {
    if (calculating && grid) setFigure({ grid, mask, shares: unwatchedShares(grid, mask) });
    else setFigure(null);
  }, [calculating, grid, mask]);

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
    setFlat(fallback);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const flatDraw = fallback ? flatRenderer(context, grid) : null;
    let frame: Frame = { width: 0, height: 0, radius: 1, dpr: 1 };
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
        introStart.current ??= now;
        const elapsed = Math.min(now - introStart.current, INTRO_DURATION);
        displayed = [wrap(view.center[0] + elapsed / 500), view.center[1]];
        spinning = elapsed < INTRO_DURATION;
        if (!spinning) state.update({ center: displayed }, false);
      }
      const activeView = { ...view, center: displayed };
      const { width, height } = element.getBoundingClientRect();
      if (width < 1 || height < 1) return;
      const dpr = Math.min(2, devicePixelRatio);
      const inset = width < 360 ? 0.39 : 0.43;
      const radius = view.zoom * (fallback ? Math.min((width - 20) / (2 * Math.PI), (height - 30) / Math.PI)
        : Math.max(1, Math.min(width, height) * inset));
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
        if (moving === active) return;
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
      requestDraw();
    });
    const motionChanged = () => {
      if (motion.matches && introStart.current != null) rememberCenter();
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
    return () => {
      disposed = true;
      controls();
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

  function changeZoom(factor: number) {
    freezeRef.current();
    state.update({ zoom: clamp(state.view.peek().zoom * factor, 1, 8) });
  }

  return <div class="map-stage">
    <div class="map-header">
      <span class="eyebrow map-readout"><span class="map-indicator" /> Mission Control</span>
      <span class="map-projection map-readout">{flat ? 'Equirectangular' : 'Orthographic'} / 0.25° grid</span>
    </div>
    {!state.hasProbed.value && <p class="tap-probe-hint map-readout">Tap the globe to probe a location</p>}
    <div id="map-surface" class="map-surface" ref={area} tabIndex={0} role="region" aria-label="Coverage map. The registry provides the full list of Watches."
      aria-describedby="map-keys" data-renderer={flat ? 'flat' : 'webgl2'}>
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
    <div class="map-bottom">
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
          <div aria-live="polite">
            {shares ? <dl><dt class="sr-only">Unwatched share</dt><dd>{unwatchedLine(shares)}</dd></dl>
              : <p>Calculating shares for this mask…</p>}
            <p>{unwatchedWatches.length} {unwatchedWatches.length === 1 ? 'footprint' : 'footprints'} used
              {' · '}{noFootprint} {noFootprint === 1 ? 'operating Watch has' : 'operating Watches have'} no map</p>
            {soleContributor && <p>Largest sole contributor: {state.labelFor(soleContributor)}, only Watch on {percent(soleShare)} of Earth</p>}
          </div>
          {typeof coverage === 'object' && coverage.rule && <p>{coverage.rule}</p>}
          {unwatched === 'all' && <p>Includes approximate footprints.{!blankets && ' Excludes blanket Watches.'}</p>}
          {vintages.length > 0 ? <details class="unwatched-vintages">
            <summary>Footprint vintages</summary><p>{vintages.join(' · ')}</p>
          </details> : <p>Footprint vintages unverified</p>}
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
