import { batch, computed, signal } from '@preact/signals';
import { cadences, watchLabels, type Position, type RegistryData, type Watch } from './data/types';
import { aliveMask, clamp, isAlive, isBlanket, lastOperatingYear, maskOf, watchBit, wrap } from './globe/grid';

export const DEFAULT_CENTER: Position = [106.7, 10.2];
export interface View {
  center: Position;
  zoom: number;
  year: number;
  enabled: number;
  unwatched: 'all' | 'data' | null;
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
  if (view.unwatched) query.set('m', view.unwatched === 'data' ? 'unwatched-data' : 'unwatched');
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
  const mode = query.get('m');
  return {
    center: [wrap(number('lon', defaults.center[0])), clamp(number('lat', defaults.center[1]), -90, 90)],
    zoom: clamp(number('z', defaults.zoom), 1, 8),
    year: clamp(Math.round(number('y', defaults.year)), earliest, defaults.year),
    enabled: layers && /^[0-9a-f]{1,8}$/i.test(layers) ? (Number.parseInt(layers, 16) & all) >>> 0 : defaults.enabled,
    unwatched: mode === 'unwatched' ? 'all' : mode === 'unwatched-data' ? 'data' : null,
    blankets: query.get('b') === '1',
    watchers: query.get('w') === '1',
    probe: point?.length === 2 && point.every(Number.isFinite)
      ? [clamp(point[0], -180, 180), clamp(point[1], -90, 90)] : null,
    selected: query.get('s'),
  };
}

export const registrySorts = {
  name: (a: Watch, b: Watch) => a.name.localeCompare(b.name),
  launch: (a: Watch, b: Watch) => (a.launched ?? Infinity) - (b.launched ?? Infinity),
  share: (a: Watch, b: Watch) => (b.audit.planet_share?.value ?? -1) - (a.audit.planet_share?.value ?? -1),
  cadence: (a: Watch, b: Watch) => (a.cadence ? cadences.indexOf(a.cadence) : 99) - (b.cadence ? cadences.indexOf(b.cadence) : 99),
};
const noFilters = { realm: '', status: '', form: '', sensor: '' };
const filterKeys = Object.keys(noFilters) as (keyof typeof noFilters)[];

function matchesFilter(watch: Watch, key: keyof typeof noFilters, value: string) {
  if (!value) return true;
  if (watch.meta) return false;
  if (key === 'realm' && value === 'none') return !watchBit(watch);
  if (key === 'sensor') return watch.sensors.some((sensor) => sensor === value);
  return watch[key] === value;
}

function matchesSearch(watch: Watch, term: string) {
  const text = [watch.name, watch.display_name, watch.noun, ...watch.operators.flatMap(({ name, short }) => [name, short])].join(' ').toLowerCase();
  return term.trim().toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

export function createState(registry: RegistryData) {
  const { census_year: censusYear, census_checked: censusChecked } = registry;
  const watches = registry.watches.filter((watch) => !watch.meta);
  const labelFor = watchLabels(watches);
  const available = maskOf(watches);
  const earliest = Math.min(censusYear, ...watches.map((watch) => watch.launched ?? censusYear));
  const defaults: View = {
    center: DEFAULT_CENTER, zoom: 1, year: censusYear, enabled: available,
    unwatched: null, blankets: false, watchers: false, probe: null, selected: null,
  };
  const fromURL = parseView(location.hash, defaults, earliest, available);
  const { center: initialCenter, ...initialSettings } = fromURL ?? defaults;
  const center = signal(initialCenter);
  const settings = signal(initialSettings);
  const view = computed<View>(() => ({ center: center.value, ...settings.value }));
  const viewYear = computed(() => settings.value.year);
  const unwatchedBasis = computed(() => settings.value.unwatched);
  const includeBlankets = computed(() => settings.value.blankets);
  const interacted = signal(Boolean(fromURL) || location.hash.startsWith('#/watch/'));
  const preview = signal<Watch | null>(null);
  const sheet = signal<'layers' | 'probe'>(fromURL?.probe ? 'probe' : 'layers');
  const sheetExpanded = signal(false);
  const hasProbed = signal(Boolean(fromURL?.probe));
  const search = signal('');
  const filters = signal(noFilters);
  const missingWatch = signal(false);
  const clearFilters = () => batch(() => {
    search.value = '';
    filters.value = noFilters;
  });
  const sort = signal<keyof typeof registrySorts>('name');
  const searchResults = computed(() => registry.watches.filter((watch) => matchesSearch(watch, search.value))
    .sort(registrySorts[sort.value]));
  const registryResults = computed(() => {
    const applied = filters.value;
    return searchResults.value.filter((watch) => filterKeys.every((key) => matchesFilter(watch, key, applied[key])));
  });
  const locateSolo = signal<{ watch: Watch; save: boolean } | null>(null);
  const alive = computed(() => watches.filter((watch) => isAlive(watch, viewYear.value)));
  const blankets = watches.filter(isBlanket);
  const unwatchedWatches = computed(() => {
    const basis = unwatchedBasis.value;
    const withBlankets = includeBlankets.value;
    return alive.value.filter((watch) => watchBit(watch) && (withBlankets || !isBlanket(watch)) &&
      (basis !== 'data' || (watch.footprint.fidelity ?? 'data') === 'data'));
  });
  const unwatchedMask = computed(() => maskOf(unwatchedWatches.value));
  const soloLayer = computed(() => {
    const { selected, enabled } = settings.value;
    return watches.find((watch) => watch.id === selected && watchBit(watch) !== 0 && watchBit(watch) === enabled);
  });
  const referenceWatch = computed(() => {
    const watch = soloLayer.value;
    return watch?.launched === null && viewYear.value === censusYear ? watch : undefined;
  });
  const densityMask = computed(() => {
    const { year, blankets: includeBlankets, enabled } = settings.value;
    const solo = soloLayer.value;
    return referenceWatch.value ? watchBit(referenceWatch.value) :
      (aliveMask(watches, year, includeBlankets || Boolean(solo && isBlanket(solo))) & enabled) >>> 0;
  });
  const renderMask = computed(() => settings.value.unwatched ? unwatchedMask.value : densityMask.value);
  const single = computed(() => {
    const mask = densityMask.value;
    return mask && !(mask & (mask - 1)) ? watches.find((watch) => watchBit(watch) === mask) : undefined;
  });
  const mapHash = computed(() => viewHash(view.value));
  const shared = () => new URL(mapHash.peek(), location.href).href;
  let syncTimer: number | undefined;
  const cancelSync = () => window.clearTimeout(syncTimer);
  const sync = () => {
    cancelSync();
    const route = location.hash;
    syncTimer = window.setTimeout(() => {
      if (location.hash !== route) return;
      const map = document.getElementById('map')?.getBoundingClientRect();
      const header = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0;
      if (!map || map.bottom <= header || map.top >= innerHeight) return;
      const hash = mapHash.peek();
      if (location.hash !== hash) {
        history.replaceState(null, '', hash);
        missingWatch.value = false;
      }
    }, 250);
  };
  const setView = ({ center: nextCenter, ...options }: Partial<View>) => batch(() => {
    if (nextCenter) center.value = nextCenter;
    if (Object.keys(options).length) settings.value = { ...settings.peek(), ...options };
  });
  const update = (change: Partial<View>, save = true) => {
    interacted.value = true;
    setView(change);
    if (save) sync();
  };
  const goToCard = (id: string, push = true) => {
    cancelSync();
    const watch = registry.watches.find((entry) => entry.id === id);
    missingWatch.value = !watch;
    if (!watch) return;
    if (push) {
      const route = location.hash;
      if (!route || route.startsWith('#/map?')) history.replaceState(null, '', mapHash.peek());
      history.pushState(null, '', '#/watch/' + id);
    }
    if (!matchesSearch(watch, search.peek())) search.value = '';
    const applied = { ...filters.peek() };
    for (const key of filterKeys) if (!matchesFilter(watch, key, applied[key])) applied[key] = '';
    filters.value = applied;
    requestAnimationFrame(() => {
      const card = document.getElementById('watch-' + id);
      card?.scrollIntoView({ block: 'start' });
      card?.focus({ preventScroll: true });
    });
  };
  const submitSearch = () => {
    const watch = registryResults.peek().find((entry) => !entry.meta) ?? searchResults.peek().find((entry) => !entry.meta);
    if (watch) goToCard(watch.id);
    else document.getElementById('registry')?.scrollIntoView();
  };
  const solo = (watch: Watch, save = true) => {
    const current = view.peek();
    const start = Math.min(watch.launched ?? censusYear, censusYear);
    const last = Math.min(censusYear, lastOperatingYear(watch));
    const year = clamp(current.year, start, Math.max(start, last));
    const bit = watchBit(watch);
    update({ enabled: bit || current.enabled, unwatched: bit ? null : current.unwatched, selected: watch.id, year }, save);
    if (bit) locateSolo.value = { watch, save };
  };
  const showOnMap = (watch: Watch) => {
    solo(watch);
    sheet.value = 'layers';
    document.getElementById('map')?.scrollIntoView({ behavior: 'instant' });
    document.querySelector<HTMLElement>('.map-surface')?.focus({ preventScroll: true });
  };
  const selectProbe = (probe: Position) => {
    hasProbed.value = true;
    sheet.value = 'probe';
    update({ probe });
  };
  const restore = (initial = false) => {
    cancelSync();
    const hash = location.hash;
    const watchRoute = hash.startsWith('#/watch/');
    const watch = watchRoute ? registry.watches.find(({ id }) => id === hash.slice(8)) : undefined;
    missingWatch.value = watchRoute && !watch;
    const restored = parseView(hash, defaults, earliest, available);
    if (restored) {
      interacted.value = true;
      if (hash !== mapHash.peek()) {
        locateSolo.value = null;
        setView(restored);
        if (restored.probe) hasProbed.value = true;
        sheet.value = restored.probe ? 'probe' : 'layers';
        sheetExpanded.value = false;
      }
      document.getElementById('map')?.scrollIntoView({ behavior: 'instant' });
    } else if (watch) {
      if (initial && watchBit(watch)) solo(watch, false);
      goToCard(watch.id, false);
    } else if (watchRoute) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };
  return { watches, labelFor, available, earliest, censusYear, censusChecked, view, settings, viewYear, alive, blankets,
    unwatchedBasis, includeBlankets, unwatchedWatches, renderMask, single, referenceWatch, preview, mapHash,
    sheet, sheetExpanded, hasProbed, locateSolo, interacted, update, sync, restore, goToCard, showOnMap, selectProbe, solo, shared,
    search, filters, sort, registryResults, submitSearch, clearFilters, missingWatch };
}

export type State = ReturnType<typeof createState>;
