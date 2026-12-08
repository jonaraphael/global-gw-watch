export type Realm = 'ocean' | 'coast' | 'land' | 'freshwater' | 'air' | 'ice';
export type Status = 'extant' | 'newly-described' | 'renamed' | 'dormant' | 'extinct' | 'data-deficient';
export type Form = 'platform' | 'program' | 'dataset' | 'report' | 'project';
export type Sensor = 'ais' | 'sar' | 'optical' | 'thermal' | 'lidar' | 'in-situ' | 'reports' | 'models';
export type Cadence = 'near-real-time' | 'weekly' | 'monthly' | 'semiannual' | 'annual' | 'irregular' | 'one-off';
export type Position = [lon: number, lat: number];
export interface Headquarters { city: string; country: string; lat: number; lon: number }
export interface Operator {
  name: string;
  short?: string;
  url: string;
  role: 'lead' | 'partner' | 'funder' | 'founder';
  hq: Headquarters | null;
  independent?: true;
}
export const runsWatch = ({ role }: Operator) => role === 'lead' || role === 'partner';
/** True when every operator running the Watch is an individual's project. */
export const independentWatch = ({ operators }: { operators: Operator[] }) => {
  const runners = operators.filter(runsWatch);
  return runners.length > 0 && runners.every(({ independent }) => independent);
};

export interface UpdateSeries {
  label: string;
  cadence: Cadence;
  latest_data: string | number;
  source: string;
}
export interface Source { url: string; supports: string }
export interface NameEvidence { url: string; quote: string; kind: 'title' | 'heading' | 'logo' | 'about' | 'document' }
export interface FootprintSource { name: string; url: string; license: string | null }
export type DeepLink = ({ template: string; encoder?: never } | { encoder: string; template?: never }) & { zoom: number };
export interface Service {
  state: 'operating' | 'paused' | 'planned';
  since: string | null;
  note: string | null;
  source: string | null;
}

export interface Watch {
  id: string;
  name: string;
  display_name?: string;
  noun: string;
  realm: Realm;
  form: Form;
  status: Status;
  status_checked: string;
  name_evidence?: NameEvidence;
  evidence?: { date: string; source: string; note: string } | null;
  launched: number | null;
  preview_on?: string;
  ended: number | null;
  last_verified?: { year: number; source: string; note: string } | null;
  service?: Service;
  predecessor: string | null;
  successor: string | null;
  operators: Operator[];
  links: { site: string | null; map: string | null; data: string | null; api: string | null; wayback: string | null };
  problem: string | null;
  summary: string | null;
  tagline: { text: string; source: string } | null;
  sensors: Sensor[];
  cadence: Cadence | null;
  cadence_basis?: 'observed' | 'announced' | null;
  series?: UpdateSeries[];
  audit: {
    planet_share: { value: number; method: 'computed' | 'published'; source: string; basis?: string | null } | null;
    domain_share: { value: number; of: string; source: string; basis?: string | null } | null;
    site_count?: { value: number; unit: string; source: string } | null;
    resolution: string | null;
    latest_data: string | number | null;
    last_release?: string | null;
    last_release_source?: string | null;
    checked: string;
  };
  access: { open: boolean | null; license: string | null; api: boolean | null; account_required: boolean | null };
  footprint: {
    kind: 'global' | 'realm' | 'polygons' | 'raster' | 'points' | 'countries' | 'none';
    bit: number | null;
    fidelity?: 'data' | 'proxy' | 'planned' | null;
    vintage?: string | null;
    source: string | null;
    sources?: FootprintSource[];
    license: string | null;
    retrieved: string | null;
    note: string | null;
  };
  sites: string | null;
  deeplink: DeepLink | null;
  viewer_url?: string | null;
  not_here: string | null;
  sources: Source[];
  meta?: true;
}

export function footprintSources({ sources, source, license }: Watch['footprint']): FootprintSource[] {
  if (sources?.length) return sources;
  return source ? [{ name: 'Footprint source', url: source, license }] : [];
}

export interface Candidate {
  id: string;
  name: string;
  operators: Operator[];
  url: string;
  realm: Realm;
  scope: 'global' | 'regional';
  rule: 'a' | 'b';
  proposed_name: string;
  summary: string;
  why: string;
  sources: Source[];
}

export interface RegistryData {
  census_year: number;
  census_checked: string;
  watches: Watch[];
  candidates: Candidate[];
  excluded: { name: string; operator: string; url: string; reason: string }[];
  nouns: { name: string; subject: string }[];
  scan: {
    last_run: string | null;
    last_success?: string | null;
    method?: string;
    ct_incomplete?: string[];
    dns_names?: number;
    ledger?: Record<'watch' | 'alias' | 'candidate' | 'excluded' | 'parked' | 'unreachable' | 'pending', number>;
    limits?: string[];
    ok: boolean;
    new_count: number;
    open_sightings: number;
  };
  fixture?: true;
  coverage?: boolean | {
    year: number;
    grid_sha256: string;
    land_sha256: string;
    grid_raw_sha256: string;
    land_raw_sha256: string;
    rule?: string;
    unwatched: UnwatchedCoverage;
    no_footprint_operating: number;
  };
}

export interface UnwatchedShares { earth: number; land: number; ocean: number }
type CoverageFigure = UnwatchedShares & {
  mask: number;
  count_one_share: number;
  no_footprint_operating: number;
  largest_sole_contributor: { id: string; share_of_earth: number } | null;
};
export interface UnwatchedCoverage { all: CoverageFigure; data_only: CoverageFigure }

export const cadences: Cadence[] = ['near-real-time', 'weekly', 'monthly', 'semiannual', 'annual', 'irregular', 'one-off'];
export const sensorNames: Record<Sensor, string> = {
  ais: 'AIS', sar: 'SAR', optical: 'Optical', thermal: 'Thermal', lidar: 'Lidar',
  'in-situ': 'In situ', reports: 'Reports', models: 'Models',
};
export const statusNames: Record<Status, string> = {
  extant: 'Extant', 'newly-described': 'Newly described', renamed: 'Renamed',
  dormant: 'Dormant', extinct: 'Extinct', 'data-deficient': 'Data deficient',
};
export const cadenceNames: Record<Cadence, string> = {
  'near-real-time': 'Near real time', weekly: 'Weekly', monthly: 'Monthly', semiannual: 'Twice yearly',
  annual: 'Annual', irregular: 'Irregular', 'one-off': 'One-off',
};
export const groups = [
  { name: 'Ocean & coast', realms: ['ocean', 'coast'] },
  { name: 'Land', realms: ['land'] },
  { name: 'Freshwater', realms: ['freshwater'] },
  { name: 'Air & ice', realms: ['air', 'ice'] },
  { name: 'No map', realms: [] },
] as const;
export function groupOf(watch: Watch): string {
  if (watch.footprint.bit == null || watch.footprint.fidelity === 'planned' || watch.service?.state === 'planned') return 'No map';
  return groups.find((group) => (group.realms as readonly string[]).includes(watch.realm))!.name;
}

export function watchLabels(watches: Watch[]) {
  const duplicates = new Set(watches.filter((watch, index) => watches.findIndex(({ noun }) => noun === watch.noun) !== index)
    .map(({ noun }) => noun));
  return (watch: Watch) => {
    if (!duplicates.has(watch.noun)) return watch.noun;
    if (watch.display_name?.startsWith(`${watch.name} `)) return watch.noun + watch.display_name.slice(watch.name.length);
    const lead = watch.operators.find(({ role }) => role === 'lead');
    const qualifier = lead?.short ?? watch.launched ?? lead?.name ?? 'Undated';
    return `${watch.noun} (${qualifier})`;
  };
}

const serviceMonth = new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' });
export function serviceLabel(watch: Watch) {
  if (watch.service?.state === 'planned') return 'Planned';
  if (watch.service?.state !== 'paused') return null;
  return watch.service.since ? `Paused since ${serviceMonth.format(new Date(watch.service.since + '-01'))}` : 'Paused';
}

export function cadenceLabel(watch: Watch, cadence = watch.cadence) {
  if (!cadence) return 'Unverified';
  const label = cadenceNames[cadence];
  if (watch.cadence_basis === 'announced') return `${label} (announced)`;
  if (watch.service?.state === 'paused') return `${label} (before pause)`;
  if (watch.service?.state === 'planned') return `${label} (planned)`;
  return label;
}

export function watchURL(watch: Watch): string | null {
  return watch.status === 'extinct' ? watch.links.wayback : watch.links.site ?? watch.links.wayback;
}
