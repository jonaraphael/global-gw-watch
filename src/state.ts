import { computed, signal } from '@preact/signals';
import { watchLabels, type Position, type RegistryData, type Watch } from './data/types';
import { aliveMask, clamp, isAlive, isBlanket, isWholeRealm, maskOf, pauseYear, watchBit, wrap } from './globe/grid';

export const CURRENT_YEAR = new Date().getUTCFullYear();
export const DEFAULT_CENTER: Position = [106.7, 10.2];
export interface View {
  center: Position;
  zoom: number;
  year: number;
  enabled: number;
  unwatched: boolean;
  blankets: boolean;
  watchers: boolean;
  probe: Position | null;
  selected: string | null;
}

export function viewHash(view: View): string {
  const query = new URLSearchParams({
    lon: view.center[0].toFixed(4),
    lat: view.center[1].toFixed(4),
    z: view.zoom.toFixed(3),
    y: String(view.year),
    l: view.enabled.toString(16),
  });
  if (view.unwatched) query.set('m', 'unwatched');
  if (view.blankets) query.set('b', '1');
  if (view.watchers) query.set('w', '1');
  if (view.probe) query.set('p', view.probe.join(','));
  if (view.selected) query.set('s', view.selected);
  return '#/map?' + query.toString();
}

export function parseView(hash: string, defaults: View, earliest: number, all: number): View | null {
  if (!hash.startsWith('#/map?')) return null;
  const query = new URLSearchParams(hash.slice('#/map?'.length));
  const number = (key: string, alt: number) => {
    const raw = query.get(key);
    return raw && Number.isFinite(Number(raw)) ? Number(raw) : alt;
  };
  const point = query.get('p')?.split(',').map(Number);
  const layers = query.get('l');
  return {
    center: [wrap(number('lon', defaults.center[0])), clamp(number('lat', defaults.center[1]), -90, 90)],
    zoom: clamp(number('z', defaults.zoom), 1, 8),
    year: clamp(Math.round(number('y', defaults.year)), earliest, CURRENT_YEAR),
    enabled: layers && /^[0-9a-f]{1,8}$/i.test(layers) ? (Number.parseInt(layers, 16) & all) >>> 0 : defaults.enabled,
    unwatched: query.get('m') === 'unwatched',
    blankets: query.get('b') === '1',
    watchers: query.get('w') === '1',
    probe: point?.length === 2 && point.every(Number.isFinite)
      ? [clamp(point[0], -180, 180), clamp(point[1], -90, 90)] : null,
    selected: query.get('s'),
  };
}

export function createState(registry: RegistryData) {
  const watches = registry.watches.filter((watch) => !watch.meta);
  const labelFor = watchLabels(watches);
  const available = maskOf(watches);
  const earliest = Math.min(CURRENT_YEAR, ...watches.map((watch) => watch.launched ?? CURRENT_YEAR));
  const defaults: View = {
    center: DEFAULT_CENTER, zoom: 1, year: CURRENT_YEAR, enabled: available,
    unwatched: false, blankets: false, watchers: false, probe: null, selected: null,
  };
  const fromURL = parseView(location.hash, defaults, earliest, available);
  const view = signal(fromURL ?? defaults);
  const interacted = signal(Boolean(fromURL) || location.hash.startsWith('#/watch/'));
  const preview = signal<Watch | null>(null);
  const sheet = signal<'layers' | 'probe'>(fromURL?.probe ? 'probe' : 'layers');
  const sheetExpanded = signal(Boolean(fromURL?.probe));
  const requestedCard = signal<string | null>(null);
  const locateSolo = signal<{ watch: Watch; save: boolean } | null>(null);
  const alive = computed(() => watches.filter((watch) => isAlive(watch, view.value.year)));
  const blankets = watches.filter(isBlanket);
  const unwatchedWatches = computed(() => alive.value.filter((watch) =>
    watchBit(watch) && !isWholeRealm(watch) && (view.value.blankets || !isBlanket(watch))));
  const unwatchedMask = computed(() => maskOf(unwatchedWatches.value));
  const soloLayer = computed(() => watches.find((watch) => watch.id === view.value.selected &&
    watchBit(watch) !== 0 && watchBit(watch) === view.value.enabled));
  const referenceWatch = computed(() => {
    const watch = soloLayer.value;
    return watch?.launched === null && view.value.year === CURRENT_YEAR ? watch : undefined;
  });
  const densityMask = computed(() => {
    const { year, blankets: includeBlankets, enabled } = view.value;
    const solo = soloLayer.value;
    return referenceWatch.value ? watchBit(referenceWatch.value) :
      (aliveMask(watches, year, includeBlankets || Boolean(solo && isBlanket(solo))) & enabled) >>> 0;
  });
  const single = computed(() => {
    const mask = densityMask.value;
    return mask && !(mask & (mask - 1)) ? watches.find((watch) => watchBit(watch) === mask) : undefined;
  });
  const shared = () => new URL(viewHash(view.peek()), location.href).href;
  let syncTimer: number | undefined;
  const cancelSync = () => window.clearTimeout(syncTimer);
  const sync = () => {
    cancelSync();
    syncTimer = window.setTimeout(() => {
      const hash = viewHash(view.peek());
      if (location.hash !== hash) history.replaceState(null, '', hash);
    }, 250);
  };
  const update = (change: Partial<View>, save = true) => {
    interacted.value = true;
    view.value = { ...view.peek(), ...change };
    if (save) sync();
  };
  const goToCard = (id: string, push = true) => {
    cancelSync();
    interacted.value = true;
    const watch = registry.watches.find((entry) => entry.id === id);
    if (watch && watchBit(watch)) solo(watch, false);
    if (push) history.pushState(null, '', '#/watch/' + id);
    requestedCard.value = id;
    requestAnimationFrame(() => {
      const card = document.getElementById('watch-' + id);
      card?.scrollIntoView({ block: 'start' });
      card?.focus({ preventScroll: true });
    });
  };
  const solo = (watch: Watch, save = true) => {
    const current = view.peek();
    const start = watch.launched;
    const pause = pauseYear(watch);
    const last = Math.min(watch.ended ?? CURRENT_YEAR, pause == null ? CURRENT_YEAR : pause - 1);
    const year = start == null ? CURRENT_YEAR : clamp(current.year, start, Math.max(start, last));
    const bit = watchBit(watch);
    update({ enabled: bit || current.enabled, unwatched: bit ? false : current.unwatched, selected: watch.id, year }, save);
    if (bit) locateSolo.value = { watch, save };
  };
  const showOnMap = (watch: Watch) => {
    solo(watch);
    sheet.value = 'layers';
    document.getElementById('map')?.scrollIntoView();
    document.querySelector<HTMLElement>('.map-surface')?.focus({ preventScroll: true });
  };
  const selectProbe = (probe: Position) => {
    sheet.value = 'probe';
    sheetExpanded.value = true;
    update({ probe });
  };
  const restore = () => {
    cancelSync();
    locateSolo.value = null;
    const hash = location.hash;
    const restored = parseView(hash, defaults, earliest, available);
    if (restored) {
      interacted.value = true;
      view.value = restored;
      sheet.value = restored.probe ? 'probe' : 'layers';
      sheetExpanded.value = Boolean(restored.probe);
      document.getElementById('map')?.scrollIntoView({ behavior: 'instant' });
    } else if (hash.startsWith('#/watch/')) {
      const watch = registry.watches.find(({ id }) => id === hash.slice(8));
      if (watch) goToCard(watch.id, false);
    }
  };
  return { watches, labelFor, available, earliest, view, alive, blankets, unwatchedWatches, unwatchedMask, densityMask, single, referenceWatch, preview,
    sheet, sheetExpanded, requestedCard, locateSolo, interacted, update, sync, restore, goToCard, showOnMap, selectProbe, solo, shared };
}

export type State = ReturnType<typeof createState>;
