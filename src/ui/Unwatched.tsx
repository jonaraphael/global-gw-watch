import { useEffect, useState } from 'preact/hooks';
import type { RegistryData } from '../data/types';
import { unwatchedShares, watchBit, type Grid } from '../globe/grid';
import type { State } from '../state';
import { soleContributorLine } from './common';

export function useUnwatchedDetails(state: State, grid: Grid | null, coverage: RegistryData['coverage']) {
  const [figure, setFigure] = useState<{ grid: Grid; mask: number; shares: ReturnType<typeof unwatchedShares> } | null>(null);
  const unwatched = state.unwatchedBasis.value;
  const censusCoverage = unwatched && typeof coverage === 'object' && coverage.year === state.viewYear.value ? coverage : null;
  const mask = unwatched ? state.renderMask.value : 0;
  const published = censusCoverage?.unwatched[unwatched === 'data' ? 'data_only' : 'all'];
  const censusFigure = published?.mask === mask ? published : null;
  const calculating = Boolean(unwatched && grid && !censusFigure);
  useEffect(() => {
    if (calculating && grid) setFigure({ grid, mask, shares: unwatchedShares(grid, mask) });
    else setFigure(null);
  }, [calculating, grid, mask]);

  if (!unwatched || !grid) return null;
  const watches = state.unwatchedWatches.value;
  const gridFigure = figure?.grid === grid && figure.mask === mask ? figure.shares : null;
  const publishedLargest = censusFigure?.largest_sole_contributor;
  const soleWatch = publishedLargest ? state.watches.find(({ id }) => id === publishedLargest.id)
    : watches.find(({ footprint }) => footprint.bit === gridFigure?.soleBit);
  return {
    shares: censusFigure ?? gridFigure,
    count: watches.length,
    noFootprint: censusCoverage?.no_footprint_operating ?? state.alive.value.filter((watch) => !watchBit(watch)).length,
    sole: soleWatch && soleContributorLine(state.labelFor(soleWatch), publishedLargest?.share_of_earth ?? gridFigure?.soleShare ?? 0),
    rule: typeof coverage === 'object' ? coverage.rule : undefined,
    approximate: unwatched === 'all' ? 'Includes approximate footprints.' : 'Excludes approximate footprints.',
    blankets: state.includeBlankets.value ? 'Includes eligible blanket Watches.' : 'Excludes blanket Watches.',
    vintages: watches.flatMap((watch) => watch.footprint.vintage ? [
      { id: watch.id, label: state.labelFor(watch), vintage: watch.footprint.vintage },
    ] : []).sort((a, b) => a.label.localeCompare(b.label, 'en')),
  };
}

export type UnwatchedDetailsData = NonNullable<ReturnType<typeof useUnwatchedDetails>>;

export function UnwatchedDetails({ data, showCount }: { data: UnwatchedDetailsData; showCount?: boolean }) {
  return <div class="unwatched-details">
    {showCount && <p>{data.count} {data.count === 1 ? 'footprint' : 'footprints'} used</p>}
    <p>{data.noFootprint} {data.noFootprint === 1 ? 'operating Watch has' : 'operating Watches have'} no map</p>
    {data.sole && <p>{data.sole}</p>}
    {data.rule && <p>{data.rule}</p>}
    <p>{data.approximate} {data.blankets}</p>
    <details class="unwatched-vintages">
      <summary>Footprint vintages</summary>
      {data.vintages.length > 0 ? <ul>
        {data.vintages.map(({ id, label, vintage }) => <li key={id}><strong>{label}</strong>: {vintage}</li>)}
      </ul> : <p>Footprint vintages unverified.</p>}
    </details>
  </div>;
}
