export type Realm = 'ocean' | 'coast' | 'land' | 'freshwater' | 'air' | 'ice';
export type Status = 'extant' | 'newly-described' | 'renamed' | 'dormant' | 'extinct' | 'data-deficient';
export type Form = 'platform' | 'program' | 'dataset' | 'report' | 'project';
export type Sensor = 'ais' | 'sar' | 'optical' | 'thermal' | 'lidar' | 'in-situ' | 'reports' | 'models';
export type Cadence = 'near-real-time' | 'weekly' | 'monthly' | 'annual' | 'irregular' | 'one-off';
export type Position = [lon: number, lat: number];
export interface Headquarters { city: string; country: string; lat: number; lon: number }
export interface Operator { name: string; short?: string; url: string; role: 'lead' | 'partner' | 'funder'; hq: Headquarters | null }
export interface Source { url: string; supports: string }
export type DeepLink = ({ template: string; encoder?: never } | { encoder: string; template?: never }) & { zoom: number };

export interface Watch {
  id: string;
  name: string;
  noun: string;
  realm: Realm;
  form: Form;
  status: Status;
  status_checked: string;
  launched: number | null;
  observed_from?: number;
  ended: number | null;
  predecessor: string | null;
  successor: string | null;
  operators: Operator[];
  links: { site: string | null; map: string | null; data: string | null; api: string | null; wayback: string | null };
  problem: string | null;
  summary: string | null;
  tagline: { text: string; source: string } | null;
  sensors: Sensor[];
  cadence: Cadence | null;
  audit: {
    planet_share: { value: number; method: 'computed' | 'published'; source: string } | null;
    domain_share: { value: number; of: string; source: string } | null;
    site_count?: { value: number; unit: string; source: string } | null;
    resolution: string | null;
    latest_data: string | number | null;
    checked: string;
  };
  access: { open: boolean | null; license: string | null; api: boolean | null; account_required: boolean | null };
  footprint: {
    kind: 'global' | 'realm' | 'polygons' | 'raster' | 'points' | 'countries' | 'none';
    bit: number | null;
    fidelity: 'data' | 'proxy' | null;
    source: string | null;
    license: string | null;
    retrieved: string | null;
    note: string | null;
  };
  sites: string | null;
  deeplink: DeepLink | null;
  not_here: string | null;
  sources: Source[];
  meta?: true;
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
  watches: Watch[];
  candidates: Candidate[];
  excluded: { name: string; operator: string; url: string; reason: string }[];
  nouns: { name: string; subject: string }[];
  scan: {
    last_run: string | null;
    last_success?: string | null;
    method?: string;
    ok: boolean;
    new_count: number;
    open_sightings: number;
  };
  fixture?: true;
  coverage?: boolean;
}

export const cadences: Cadence[] = ['near-real-time', 'weekly', 'monthly', 'annual', 'irregular', 'one-off'];
export const sensorNames: Record<Sensor, string> = {
  ais: 'AIS', sar: 'SAR', optical: 'Optical', thermal: 'Thermal', lidar: 'Lidar',
  'in-situ': 'In situ', reports: 'Reports', models: 'Models',
};
export const statusNames: Record<Status, string> = {
  extant: 'Extant', 'newly-described': 'Newly described', renamed: 'Renamed',
  dormant: 'Dormant', extinct: 'Extinct', 'data-deficient': 'Data deficient',
};
export const cadenceNames: Record<Cadence, string> = {
  'near-real-time': 'Near real time', weekly: 'Weekly', monthly: 'Monthly',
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
  return watch.footprint.bit == null ? 'No map' : groups.find((group) => (group.realms as readonly string[]).includes(watch.realm))!.name;
}

export function watchURL(watch: Watch): string | null {
  return watch.status === 'extinct' ? watch.links.wayback : watch.links.site ?? watch.links.wayback;
}
