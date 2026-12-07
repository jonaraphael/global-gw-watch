import type { Watch } from './types';

const number = new Intl.NumberFormat('en');

export function percent(value: number) {
  if (!Number.isFinite(value)) return 'Unverified';
  if (value > 0 && value < 0.0001) return '<0.01%';
  return new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: value < 0.1 ? 2 : 1 }).format(value);
}

type GlobalMeasure =
  | { kind: 'area'; text: string; value: number; source: string }
  | { kind: 'sites'; text: string; source: string }
  | { kind: 'none'; text: string };

export function globalMeasure(watch: Watch): GlobalMeasure {
  const { site_count: sites, planet_share: area } = watch.audit;
  if (sites) return { kind: 'sites', text: `${number.format(sites.value)} ${sites.unit}`, source: sites.source };
  return planetMeasure(watch) ?? {
    kind: 'none',
    text: watch.footprint.fidelity === 'planned' ? 'Planned footprint' :
      watch.footprint.kind === 'points' ? 'Points only' : watch.footprint.kind === 'none' ? 'No map' :
      area ? 'No measured area' : 'Unverified',
  };
}

export function planetMeasure(watch: Watch): Extract<GlobalMeasure, { kind: 'area' }> | null {
  const area = watch.audit.planet_share;
  return area && area.value > 0 && watch.footprint.fidelity !== 'planned' && watch.service?.state !== 'planned' ? {
    kind: 'area', text: `${watch.footprint.fidelity === 'proxy' ? 'approx. ' : ''}${percent(area.value)}`,
    value: area.value, source: area.source,
  } : null;
}

export function domainMeasure(watch: Watch) {
  const share = watch.audit.domain_share;
  if (!share) return null;
  const quantifier = share.value > 0 ? percent(share.value) : 'None';
  return { quantifier, text: `${quantifier} of ${share.of}`, source: share.source };
}

export function spatialResolution(watch: Watch) {
  return watch.audit.resolution ?? (watch.footprint.kind === 'points' || watch.form === 'report' ? 'Not applicable' : 'Unverified');
}
