import { useEffect, useRef, useState } from 'preact/hooks';
import { watchDeepLink } from '../data/deeplinks';
import { placeAt } from '../data/load';
import { cadenceLabel, footprintSources, serviceLabel, watchURL, type Position, type Watch } from '../data/types';
import { cellAt, isAlive, isBlanket, watchBit, type Grid } from '../globe/grid';
import type { State } from '../state';
import { coordinateLine, CopyLink, operatingNote, Out, WatchLink } from './common';
import { ReportLink } from './Sections';

export function ProbeDrawer({ state, grid }: { state: State; grid: Grid | null }) {
  const { probe, year } = state.settings.value;
  const panel = useRef<HTMLElement>(null);
  const [lookup, setLookup] = useState<{ point: Position; name: string | null }>();
  useEffect(() => {
    if (!probe) return;
    if (panel.current) panel.current.scrollTop = 0;
    let current = true;
    placeAt(probe).then((name) => { if (current) setLookup({ point: probe, name }); })
      .catch(() => { if (current) setLookup({ point: probe, name: null }); });
    return () => { current = false; };
  }, [probe]);
  const bits = probe && grid ? grid.coverage[cellAt(...probe)] : 0;
  const present: Watch[] = [], blankets: Watch[] = [], absent: Watch[] = [], unknown: Watch[] = [], inactive: Watch[] = [];
  for (const watch of state.watches) {
    const bit = watchBit(watch);
    if (!isAlive(watch, year)) inactive.push(watch);
    else if (!bit) unknown.push(watch);
    else if (!(bits & bit)) absent.push(watch);
    else if (isBlanket(watch)) blankets.push(watch);
    else present.push(watch);
  }
  const place = lookup?.point === probe ? lookup?.name : null;
  const approximate = present.filter(({ footprint }) => footprint.fidelity === 'proxy').length;
  const rows = (watches: Watch[], group: 'present' | 'absent' | 'unknown' | 'inactive') => probe && <ul class="probe-list">
    {watches.map((watch) => <ProbeRow key={watch.id} state={state} watch={watch} label={state.labelFor(watch)}
      point={probe} group={group} year={year} />)}
  </ul>;
  return <aside ref={panel} class="probe panel" id="map-probe" role="tabpanel" aria-label="Probe">
    <div class="panel-heading"><h2>Who’s watching here?</h2><ReportLink class="probe-sighting" /></div>
    {probe && <div class="probe-place" aria-live="polite">
      <div class="probe-location">
        <h3>{place ?? 'Selected point'}</h3>
        {grid && <span id="probe-count" class="probe-count"><strong>{present.length}</strong> {present.length === 1 ? 'Watch' : 'Watches'}</span>}
        <p>{coordinateLine(probe)}</p>
      </div>
      <button class="plain probe-close" aria-label="Clear probe" onClick={() => state.update({ probe: null })}>×</button>
    </div>}
    {!probe ? <p class="probe-hint">Explore this census of {state.watches.length} Watches by clicking the globe or focusing it and pressing Enter.</p> :
      <div class="probe-content" aria-live="polite">
        {grid ? <>
          <section class="probe-group" aria-labelledby="probe-watching" aria-describedby="probe-count probe-provenance">
            <h4 id="probe-watching">Watching here</h4>
            <p id="probe-provenance" class="probe-provenance">{present.length - approximate} data-derived · {approximate} approximate</p>
            {rows(present, 'present')}
          </section>
          <details class="probe-group" data-group="absent"><summary>Outside mapped footprint <span>{absent.length}</span></summary>
            {rows(absent, 'absent')}</details>
          <details class="probe-group" data-group="unknown"><summary>Coverage unknown <span>{unknown.length}</span></summary>
            {rows(unknown, 'unknown')}</details>
          <details class="probe-group" data-group="inactive"><summary>Not active in {year} <span>{inactive.length}</span></summary>
            {rows(inactive, 'inactive')}</details>
          {blankets.length > 0 && <details class="probe-group probe-blankets"><summary>
            {blankets.every(({ footprint }) => footprint.fidelity === 'proxy') ? 'Global scope (approximate)' : 'Global scope'} <span>{blankets.length}</span>
          </summary>
            {rows(blankets, 'present')}
          </details>}
        </> : <p>Coverage data is unavailable.</p>}
        <div class="probe-footer">
          <p>Cells are 0.25°, about 28 km at the equator.</p>
          <CopyLink url={state.shared} />
        </div>
      </div>}
  </aside>;
}

function ProbeRow({ state, watch, label, point, group, year }: {
  state: State; watch: Watch; label: string; point: Position; group: 'present' | 'absent' | 'unknown' | 'inactive'; year: number;
}) {
  const here = group === 'present' ? watchDeepLink(watch, point) : null;
  const viewer = group === 'present' ? watch.viewer_url : null;
  const href = group === 'present' ? here ?? viewer ?? watchURL(watch) : null;
  const { fidelity, vintage, note } = watch.footprint;
  const sources = footprintSources(watch.footprint);
  const footprint = fidelity === 'planned' ? 'Planned footprint' : !watchBit(watch) ? 'No footprint' :
    fidelity === 'proxy' ? 'approx.' : 'Data-derived';
  const service = serviceLabel(watch);
  const inactive = group === 'inactive' ? operatingNote(watch, year) : null;
  const detail = group === 'absent' ? watch.not_here : inactive === 'planned' || inactive?.startsWith('paused ') ? null : inactive;
  const verification = inactive?.startsWith('last verified ') ? watch.last_verified : null;
  const provenance = <>{footprint}{vintage && ` · ${vintage}`}</>;
  return <li>
    <div class="probe-row-top"><WatchLink state={state} id={watch.id} class="probe-noun">{label}</WatchLink>
      {href && <Out href={href} class="probe-out">{here ? 'Open here →' : viewer ? 'Open map →' : 'Visit →'}</Out>}</div>
    <div class="probe-row-meta">
      {note || sources.length > 0 ? <details class="probe-footprint">
        <summary>{provenance}</summary>
        <div class="probe-recipe">
          {note && <p>{note}</p>}
          {sources.map(({ name, url }) => <Out key={url} href={url}>{name} ↗</Out>)}
        </div>
      </details> : <span>{provenance}</span>}
      {watch.cadence && <span class="chip">{cadenceLabel(watch)}</span>}
      {service && <span class="chip">{service}</span>}
    </div>
    {detail && <small>{verification ? <Out href={verification.source}>{detail}</Out> : detail}</small>}
  </li>;
}
