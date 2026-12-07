import { useEffect, useRef, useState } from 'preact/hooks';
import { groupOf, groups, serviceLabel, statusNames } from '../data/types';
import { isAlive, popcount, watchBit } from '../globe/grid';
import type { State } from '../state';

export function LayerPanel({ state }: { state: State }) {
  const view = state.view.value;
  const density = !view.unwatched && view.enabled === state.available;
  const list = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const element = list.current!;
    const measure = () => setMore(element.scrollTop + element.clientHeight + 2 < element.scrollHeight);
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    element.addEventListener('scroll', measure, { passive: true });
    return () => { resize.disconnect(); element.removeEventListener('scroll', measure); };
  }, []);
  return <section class="layers panel" id="map-layers" role="tabpanel" aria-label="Layers">
    <div class="panel-heading"><h2>Layers</h2><span>{popcount(view.enabled)} enabled</span></div>
    <button type="button" class="layer-master" aria-pressed={density}
      onClick={() => state.update({ enabled: state.available, unwatched: null, selected: null })}>
      <span class="switch" /><strong>Watch density</strong>
      <span class="layer-all">All</span>
    </button>
    <div class="layer-groups" ref={list}>
      {groups.map(({ name }) => {
        const watches = state.watches.filter((watch) => groupOf(watch) === name);
        if (!watches.length) return null;
        return <section key={name} class="layer-group" aria-label={name}>
          <h3>{name}<span>{watches.length}</span></h3>
          {watches.map((watch) => {
            const bit = watchBit(watch);
            const name = state.labelFor(watch);
            const enabled = Boolean(view.enabled & bit);
            const displayStatus = statusNames[watch.status];
            return <div class={`layer-row ${view.selected === watch.id ? 'is-selected' : ''}`} key={watch.id}
              onMouseEnter={() => { if (bit) state.preview.value = watch; }}
              onMouseLeave={() => { state.preview.value = null; }}>
              {bit ? <label class="toggle-row">
                <input type="checkbox" checked={enabled} aria-label={`${name} layer`}
                  onFocus={() => { state.preview.value = watch; }}
                  onBlur={() => { state.preview.value = null; }}
                  onChange={() => state.update({ enabled: (view.enabled ^ bit) >>> 0, selected: enabled ? null : watch.id,
                    blankets: !enabled && state.blankets.includes(watch) ? true : view.blankets })} />
                <span class="switch" /><span class={isAlive(watch, view.year) ? '' : 'out-of-year'}>{name}</span>
              </label> : <a class="no-map-link" href={`#/watch/${watch.id}`}>{name}</a>}
              <span class={`status-dot ${watch.status}`} title={displayStatus}><span class="sr-only">{displayStatus}</span></span>
              <span class="layer-notes">
                {watch.launched == null && <span class="approx" title="Launch year unverified">undated</span>}
                {watch.footprint.fidelity === 'proxy' && <span class="approx" title={watch.footprint.note ?? 'Proxy footprint'}>approx.</span>}
                {watch.service?.state === 'planned' && <span class="approx">planned</span>}
                {watch.service?.state === 'paused' && !isAlive(watch, view.year) && <span class="approx" title={serviceLabel(watch) ?? undefined}>paused</span>}
              </span>
              {Boolean(bit) && <button class="plain solo" type="button" aria-label={`Show only ${name}`}
                onClick={() => { state.preview.value = null; state.solo(watch); }}>only</button>}
              {Boolean(bit) && <button class="info plain" type="button" title={`Registry card for ${name}`}
                aria-label={`Registry card for ${name}`} onClick={() => state.goToCard(watch.id)}>i</button>}
            </div>;
          })}
        </section>;
      })}
    </div>
    {more && <p class="layers-more">↓ More layers below</p>}
    <div class="layer-modes">
      <Mode label="Watchers" checked={view.watchers} detail="HQ pins" onChange={() => state.update({ watchers: !view.watchers })} />
      <Mode label="The Unwatched" checked={Boolean(view.unwatched)} onChange={() => state.update({ unwatched: view.unwatched ? null : 'all' })} />
      <Mode label={`Include blanket Watches (${state.blankets.length})`} checked={view.blankets}
        onChange={() => state.update({ blankets: !view.blankets })} />
    </div>
  </section>;
}

function Mode({ label, checked, onChange, detail }: { label: string; checked: boolean; onChange: () => void; detail?: string }) {
  return <label class="toggle-row mode-row"><input type="checkbox" checked={checked} onChange={onChange} />
    <span class="switch" /><span>{label}</span>{detail && <small>{detail}</small>}</label>;
}
