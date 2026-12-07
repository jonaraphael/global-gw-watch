import { groupOf, groups, statusNames } from '../data/types';
import { isAlive, popcount, watchBit } from '../globe/grid';
import type { State } from '../state';

export function LayerPanel({ state }: { state: State }) {
  const view = state.view.value;
  const density = !view.unwatched && view.enabled === state.available;
  return <section class="layers panel" id="map-layers" role="tabpanel" aria-label="Layers">
    <div class="panel-heading"><h2>Layers</h2><span>{popcount(view.enabled)} enabled</span></div>
    <button type="button" class="layer-master" aria-pressed={density}
      onClick={() => state.update({ enabled: state.available, unwatched: false, selected: null })}>
      <span class="switch" /><strong>Watch density</strong>
      <span class="layer-all">All</span>
    </button>
    <div class="layer-groups">
      {groups.map(({ name }) => {
        const watches = state.watches.filter((watch) => groupOf(watch) === name);
        if (!watches.length) return null;
        return <section key={name} class="layer-group" aria-label={name}>
          <h3>{name}<span>{watches.length}</span></h3>
          {watches.map((watch) => {
            const bit = watchBit(watch);
            const enabled = Boolean(view.enabled & bit);
            const displayStatus = statusNames[watch.status];
            return <div class={`layer-row ${view.selected === watch.id ? 'is-selected' : ''}`} key={watch.id}
              onMouseEnter={() => { if (bit) state.preview.value = watch; }}
              onMouseLeave={() => { state.preview.value = null; }}>
              {bit ? <label class="toggle-row">
                <input type="checkbox" checked={enabled} aria-label={`${watch.noun} layer`}
                  onFocus={() => { state.preview.value = watch; }}
                  onBlur={() => { state.preview.value = null; }}
                  onChange={() => state.update({ enabled: (view.enabled ^ bit) >>> 0, selected: enabled ? null : watch.id,
                    blankets: !enabled && state.blankets.includes(watch) ? true : view.blankets })} />
                <span class="switch" /><span class={isAlive(watch, view.year) ? '' : 'out-of-year'}>{watch.noun}</span>
              </label> : <a class="no-map-link" href={`#/watch/${watch.id}`}>{watch.noun}</a>}
              <span class={`status-dot ${watch.status}`} title={displayStatus}><span class="sr-only">{displayStatus}</span></span>
              {watch.footprint.fidelity === 'proxy' && <span class="approx" title={watch.footprint.note ?? 'Proxy footprint'}>approx.</span>}
              {Boolean(bit) && <button class="plain solo" type="button" aria-label={`Show only ${watch.noun}`}
                onClick={() => { state.preview.value = null; state.solo(watch); }}>only</button>}
              {Boolean(bit) && <button class="info plain" type="button" title={`Registry card for ${watch.name}`}
                aria-label={`Registry card for ${watch.name}`} onClick={() => state.goToCard(watch.id)}>i</button>}
            </div>;
          })}
        </section>;
      })}
    </div>
    <div class="layer-modes">
      <Mode label="Watchers" checked={view.watchers} detail="HQ pins" onChange={() => state.update({ watchers: !view.watchers })} />
      <Mode label="The Unwatched" checked={view.unwatched} onChange={() => state.update({ unwatched: !view.unwatched })} />
      <Mode label={`Include blanket Watches (${state.blankets.length})`} checked={view.blankets}
        onChange={() => state.update({ blankets: !view.blankets })} />
    </div>
  </section>;
}

function Mode({ label, checked, onChange, detail }: { label: string; checked: boolean; onChange: () => void; detail?: string }) {
  return <label class="toggle-row mode-row"><input type="checkbox" checked={checked} onChange={onChange} />
    <span class="switch" /><span>{label}</span>{detail && <small>{detail}</small>}</label>;
}
