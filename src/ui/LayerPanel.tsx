import { useEffect, useRef, useState } from 'preact/hooks';
import { groupOf, groups, statusNames } from '../data/types';
import { isBlanket, popcount, watchBit } from '../globe/grid';
import type { State } from '../state';
import { operatingNote, WatchLink } from './common';
import { UnwatchedDetails, type UnwatchedDetailsData } from './Unwatched';

export function LayerPanel({ state, unwatchedDetails }: { state: State; unwatchedDetails: UnwatchedDetailsData | null }) {
  const view = state.settings.value;
  const unwatched = Boolean(view.unwatched);
  const density = !unwatched && view.enabled === state.available;
  const drawing = state.renderMask.value;
  const footprintCount = popcount(drawing);
  const blanketsUnavailable = view.unwatched === 'data' && state.blankets.every(({ footprint }) => footprint.fidelity === 'proxy');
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
    <div class="panel-heading layer-heading"><h2>Layers</h2><span>{view.unwatched
      ? `${footprintCount} ${view.unwatched === 'data' ? 'data-derived ' : ''}${footprintCount === 1 ? 'footprint' : 'footprints'} used in ${view.year}`
      : `${popcount(view.enabled)} selected · ${footprintCount} drawing in ${view.year}`}</span></div>
    {unwatchedDetails && <div class="unwatched-sheet"><UnwatchedDetails data={unwatchedDetails} /></div>}
    <button type="button" class="layer-master" aria-pressed={density}
      onClick={() => state.update(unwatched ? { unwatched: null } : { enabled: state.available, selected: null })}>
      <span class="switch" /><strong>Watch density</strong>
      <span class="layer-all">{unwatched ? 'Return' : 'All'}</span>
    </button>
    {unwatched && <p class="mode-note">Switches show {view.unwatched === 'data' ? 'data-derived' : 'all eligible'} footprints.</p>}
    <div class="layer-groups" ref={list}>
      {groups.map(({ name }) => {
        const watches = state.watches.filter((watch) => groupOf(watch) === name);
        if (!watches.length) return null;
        return <section key={name} class="layer-group" aria-label={name}>
          <h3>{name}<span>{watches.length}</span></h3>
          {watches.map((watch) => {
            const bit = watchBit(watch);
            const name = state.labelFor(watch);
            const included = Boolean(drawing & bit);
            const enabled = unwatched ? included : Boolean(view.enabled & bit);
            const omitted = Boolean(bit) && !included && (unwatched || enabled);
            const inactivity = omitted || !bit ? operatingNote(watch, view.year) : null;
            const reason = inactivity ?? (omitted ? (
              isBlanket(watch) && !view.blankets ? 'blanket' : 'approximate footprint'
            ) : null);
            const reasonId = reason ? `layer-reason-${watch.id}` : undefined;
            const label = <span class={reason ? 'out-of-year' : ''}>{name}
              {reason && <small id={reasonId} class="layer-reason">{reason}</small>}
            </span>;
            const displayStatus = statusNames[watch.status];
            return <div class={`layer-row ${!unwatched && view.selected === watch.id ? 'is-selected' : ''}`} key={watch.id}
              onMouseEnter={() => { if (bit) state.preview.value = watch; }}
              onMouseLeave={() => { state.preview.value = null; }}>
              {bit ? <label class="toggle-row">
                <input type="checkbox" checked={enabled} disabled={unwatched} aria-label={`${name} layer`} aria-describedby={reasonId}
                  onFocus={() => { state.preview.value = watch; }}
                  onBlur={() => { state.preview.value = null; }}
                  onChange={() => state.update({ enabled: (view.enabled ^ bit) >>> 0, selected: enabled ? null : watch.id,
                    blankets: !enabled && state.blankets.includes(watch) ? true : view.blankets })} />
                <span class="switch" />{label}
              </label> : <WatchLink state={state} id={watch.id} class="no-map-link" label={name} description={reasonId}>{label}</WatchLink>}
              <span class={`status-dot ${watch.status}`} title={displayStatus}><span class="sr-only">{displayStatus}</span></span>
              <span class="layer-notes">
                {watch.launched == null && !reason && watch.service?.state !== 'planned' && <span class="approx" title="Launch year unverified">undated</span>}
                {watch.footprint.fidelity === 'proxy' && <span class="approx" title={watch.footprint.note ?? 'Proxy footprint'}>approx.</span>}
              </span>
              {Boolean(bit) && !unwatched && <button class="plain solo" type="button" aria-label={`Show only ${name}`}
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
      <Mode label={`Include blanket Watches (${state.blankets.length})`} checked={view.blankets && !blanketsUnavailable}
        disabledBy={blanketsUnavailable ? 'blanket-reason' : undefined}
        onChange={() => state.update({ blankets: !view.blankets })} />
      {blanketsUnavailable && <p class="mode-note" id="blanket-reason">Blanket footprints are approximate.</p>}
    </div>
  </section>;
}

function Mode({ label, checked, onChange, detail, disabledBy }: {
  label: string; checked: boolean; onChange: () => void; detail?: string; disabledBy?: string;
}) {
  return <label class="toggle-row mode-row"><input type="checkbox" checked={checked} disabled={Boolean(disabledBy)}
    aria-describedby={disabledBy} onChange={onChange} />
    <span class="switch" /><span>{label}</span>{detail && <small>{detail}</small>}</label>;
}
