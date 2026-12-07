import { computed, signal } from '@preact/signals';
import type { Position, RegistryData, Watch } from './data/types';
import { aliveMask, clamp, isAlive, isBlanket, maskOf, watchBit, wrap } from './globe/grid';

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
  if (view.probe) query.set('p', view.probe.map((coord) => coord.toFixed(4)).join(','));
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
  const available = maskOf(watches);
  const earliest = Math.min(CURRENT_YEAR, ...watches.flatMap(({ launched }) => launched == null ? [] : [launched]));
  const defaults: View = {
    center: DEFAULT_CENTER, zoom: 1, year: CURRENT_YEAR, enabled: available,
    unwatched: false, blankets: false, watchers: false, probe: null, selected: null,
  };
  const fromURL = parseView(location.hash, defaults, earliest, available);
  const view = signal(fromURL ?? defaults);
  const interacted = signal(Boolean(fromURL) || location.hash.startsWith('#/watch/'));
  const preview = signal<Watch | null>(null);
  const sheet = signal<'layers' | 'probe'>(fromURL?.probe ? 'probe' : 'layers');
  const requestedCard = signal<string | null>(null);
  const alive = computed(() => watches.filter((watch) => isAlive(watch, view.value.year)));
  const blankets = watches.filter(isBlanket);
  const currentMask = computed(() => aliveMask(watches, view.value.year, view.value.blankets));
  const densityMask = computed(() => (currentMask.value & view.value.enabled) >>> 0);
  const shared = () => new URL(viewHash(view.peek()), location.href).href;
  const update = (change: Partial<View>, save = true) => {
    interacted.value = true;
    view.value = { ...view.peek(), ...change };
    if (save) history.replaceState(null, '', viewHash(view.peek()));
  };
  const sync = () => history.replaceState(null, '', viewHash(view.peek()));
  const goToCard = (id: string, push = true) => {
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
    const showYear = watch.launched != null && !isAlive(watch, current.year);
    const year = showYear ? Math.max(watch.launched!, (watch.ended ?? CURRENT_YEAR + 1) - 1) : current.year;
    const bit = watchBit(watch);
    update({ enabled: bit || current.enabled, unwatched: bit ? false : current.unwatched, selected: watch.id,
      blankets: isBlanket(watch) || current.blankets, year }, save);
  };
  const showOnMap = (watch: Watch) => {
    solo(watch);
    sheet.value = 'layers';
    document.getElementById('map')?.scrollIntoView();
  };
  const selectProbe = (probe: Position) => {
    sheet.value = 'probe';
    update({ probe });
  };
  const restore = () => {
    const hash = location.hash;
    const restored = parseView(hash, defaults, earliest, available);
    if (restored) {
      interacted.value = true;
      view.value = restored;
      if (restored.probe) sheet.value = 'probe';
      document.getElementById('map')?.scrollIntoView({ behavior: 'instant' });
    } else if (hash.startsWith('#/watch/')) {
      const watch = registry.watches.find(({ id }) => id === hash.slice(8));
      if (watch) goToCard(watch.id, false);
    }
  };
  return { watches, available, earliest, view, alive, blankets, currentMask, densityMask, preview,
    sheet, requestedCard, interacted, update, sync, restore, goToCard, showOnMap, selectProbe, solo, shared };
}

export type State = ReturnType<typeof createState>;
