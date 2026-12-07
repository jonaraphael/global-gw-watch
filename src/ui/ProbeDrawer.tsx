import { useEffect, useRef, useState } from 'preact/hooks';
import { watchDeepLink } from '../data/deeplinks';
import { placeAt } from '../data/load';
import { cadenceNames, watchURL, type Position, type Watch } from '../data/types';
import { cellAt, isAlive, isBlanket, observationStart, watchBit, type Grid } from '../globe/grid';
import type { State } from '../state';
import { coordinateLine, CopyLink, Out } from './common';

export function ProbeDrawer({ state, grid }: { state: State; grid: Grid | null }) {
  const { probe, year } = state.view.value;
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
  const present = state.alive.value.filter((watch) => !isBlanket(watch) && Boolean(bits & watchBit(watch)));
  const blanket = state.alive.value.filter(isBlanket);
  const absent = state.watches.filter((watch) => !present.includes(watch) && !blanket.includes(watch));
  const place = lookup?.point === probe ? lookup?.name : null;
  return <aside ref={panel} class="probe panel" id="map-probe" role="tabpanel" aria-label="Probe">
    <div class="panel-heading"><h2>Who’s watching here?</h2><span class="probe-icon" aria-hidden="true">⌖</span></div>
    {!probe ? <p class="probe-hint">Click the globe to see who is watching.</p> :
      <div class="probe-content" aria-live="polite">
        <div class="probe-place"><div>
          <h3>{place ?? 'Selected point'}</h3>
          <p>{coordinateLine(probe)}</p>
        </div><button class="plain probe-close" aria-label="Clear probe" onClick={() => state.update({ probe: null })}>×</button></div>
        {grid ? <>
          <p class="probe-count"><strong>{present.length}</strong> {present.length === 1 ? 'Watch' : 'Watches'}</p>
          <ul class="probe-list">{present.map((watch) => <ProbeRow key={watch.id} watch={watch} point={probe} />)}</ul>
          {blanket.length > 0 && <div class="probe-group">
            <h4>Also watching everything</h4>
            <ul class="probe-list">{blanket.map((watch) => <ProbeRow key={watch.id} watch={watch} point={probe} />)}</ul>
          </div>}
          <details class="absent">
            <summary>Not watching here <span>{absent.length}</span></summary>
            <ul>{absent.map((watch) => <li key={watch.id}><strong>{watch.noun}</strong><span>
              {!isAlive(watch, year) && <small>{watch.launched == null
                ? 'Launch year unverified' : observationStart(watch)! > year ? 'Before observation began' : 'After end'}<br /></small>}
              {watch.not_here ?? 'Unverified'}
            </span></li>)}</ul>
          </details>
        </> : <p>Coverage data is unavailable.</p>}
        <div class="probe-footer">
          <p>Cells are 0.25°, about 28 km at the equator.</p>
          <CopyLink url={state.shared} />
        </div>
      </div>}
  </aside>;
}

function ProbeRow({ watch, point }: { watch: Watch; point: Position }) {
  const here = watchDeepLink(watch, point);
  const href = here ?? watchURL(watch);
  return <li><span class="probe-noun">{watch.noun}</span>
    <span class="chip">{watch.cadence ? cadenceNames[watch.cadence] : 'Unverified'}</span>
    {watch.footprint.fidelity === 'proxy' && <span class="approx" title={watch.footprint.note ?? 'Proxy footprint'}>approx.</span>}
    {href && <Out href={href}>{here ? 'Open here →' : 'Visit →'}</Out>}
  </li>;
}
