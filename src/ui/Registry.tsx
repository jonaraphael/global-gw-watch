import type { Signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import { dataAsset } from '../data/load';
import { domainMeasure, globalMeasure, planetMeasure, spatialResolution } from '../data/gauge';
import { cadenceNames, cadences, sensorNames, statusNames, watchURL, type Watch } from '../data/types';
import type { State } from '../state';
import { CopyLink, Out, SectionHeading, Wordmark } from './common';

export function matchesSearch(watch: Watch, term: string) {
  const text = [watch.name, watch.noun, ...watch.operators.flatMap(({ name, short }) => [name, short])].join(' ').toLowerCase();
  return term.trim().toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

const realms = [
  ['ocean', 'Ocean'], ['coast', 'Coast'], ['land', 'Land'], ['freshwater', 'Freshwater'],
  ['air', 'Air'], ['ice', 'Ice'], ['none', 'No map'],
] as [string, string][];

const sortOptions = {
  name: (a: Watch, b: Watch) => a.name.localeCompare(b.name),
  launch: (a: Watch, b: Watch) => (a.launched ?? Infinity) - (b.launched ?? Infinity),
  share: (a: Watch, b: Watch) => (b.audit.planet_share?.value ?? -1) - (a.audit.planet_share?.value ?? -1),
  cadence: (a: Watch, b: Watch) => (a.cadence ? cadences.indexOf(a.cadence) : 99) - (b.cadence ? cadences.indexOf(b.cadence) : 99),
};

interface Props { watches: Watch[]; state: State; search: Signal<string>; coverage: boolean }
export function Registry({ watches, state, search, coverage }: Props) {
  const [realm, setRealm] = useState('');
  const [status, setStatus] = useState('');
  const [form, setForm] = useState('');
  const [sensor, setSensor] = useState('');
  const [sort, setSort] = useState<keyof typeof sortOptions>('name');
  const shown = state.watches.filter((watch) => (
    matchesSearch(watch, search.value) && (!realm || (realm === 'none' ? watch.footprint.bit == null : watch.realm === realm)) &&
    (!status || watch.status === status) && (!form || watch.form === form) &&
    (!sensor || watch.sensors.some((value) => value === sensor))
  )).sort(sortOptions[sort]);
  const meta = watches.find((watch) => watch.meta);
  const requested = watches.find((watch) => watch.id === state.requestedCard.value);
  const showMeta = meta && (meta === requested || (matchesSearch(meta, search.value) && !realm && !status && !form && !sensor));
  const forcedCard = requested && !requested.meta && !shown.includes(requested) ? requested : null;
  const filter = (set: (value: string) => void) => (value: string) => {
    state.requestedCard.value = null;
    set(value);
  };

  return <section id="registry" class="content-section">
    <SectionHeading title="Registry">{state.watches.length} environmental monitoring efforts named Global <span class="accent">*</span> Watch.</SectionHeading>
    <div class="registry-controls">
      <label class="search-field"><span class="sr-only">Search the registry</span>
        <input type="search" value={search.value} placeholder="Search name or operator"
          onInput={(event) => { state.requestedCard.value = null; search.value = event.currentTarget.value; }} /></label>
      <Filter label="Realm" value={realm} set={filter(setRealm)} options={realms} />
      <Filter label="Status" value={status} set={filter(setStatus)} options={Object.entries(statusNames)} />
      <Filter label="Form" value={form} set={filter(setForm)} options={[...new Set(state.watches.map((watch) => watch.form))].sort().map((value) => [value, value])} />
      <Filter label="Sensor" value={sensor} set={filter(setSensor)} options={Object.entries(sensorNames)} />
      <label>Sort<select value={sort} onChange={(event) => setSort(event.currentTarget.value as keyof typeof sortOptions)}>
        <option value="name">Name</option><option value="launch">Launch year</option>
        <option value="share">Planet share</option><option value="cadence">Cadence</option>
      </select></label>
    </div>
    <p class="results" aria-live="polite">{shown.length} {shown.length === 1 ? 'Watch' : 'Watches'}</p>
    <div class="registry-grid">
      {(forcedCard ? [forcedCard, ...shown] : shown).map((watch) => <Card key={watch.id} watch={watch} state={state} all={watches} coverage={coverage} />)}
      {showMeta && <Card watch={meta} state={state} all={watches} coverage={false} />}
    </div>
  </section>;
}

function Filter({ label, value, set, options }: { label: string; value: string; set: (value: string) => void; options: [string, string][] }) {
  return <label>{label}<select value={value} onChange={(event) => set(event.currentTarget.value)}>
    <option value="">All</option>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
  </select></label>;
}

function Card({ watch, state, all, coverage }: { watch: Watch; state: State; all: Watch[]; coverage: boolean }) {
  const { audit } = watch;
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const mapped = watch.footprint.bit != null;
  const global = globalMeasure(watch);
  const area = planetMeasure(watch);
  const domain = domainMeasure(watch);
  const href = watchURL(watch);
  const access = [watch.access.open == null ? null : watch.access.open ? 'Open' : 'Restricted',
    watch.access.license, watch.access.api ? 'API available' : null, watch.access.account_required ? 'Account required' : null].filter(Boolean).join(' · ');
  const watchHash = '#/watch/' + watch.id;

  return <article class="watch-card" id={`watch-${watch.id}`} tabIndex={-1}>
    <header class="watch-heading">
      <h3><Wordmark noun={watch.noun} /></h3>
      <span class={`status-badge ${watch.status}`}><i />{statusNames[watch.status]}</span>
      <span class="checked">Checked <time dateTime={watch.status_checked}>{watch.status_checked}</time></span>
    </header>
    <p class="watch-problem">{watch.problem ?? 'Unverified'}</p>
    <p class="watch-summary">{watch.summary ?? 'Unverified'}</p>
    {watch.footprint.kind === 'global' ? <div class="range-image everywhere">
      <span class="everywhere-grid" aria-hidden="true" /><strong>Everywhere</strong>
    </div> : mapped && coverage && !thumbnailFailed ?
      <img class="range-image" width="360" height="180" loading="lazy" decoding="async"
        src={dataAsset(`thumbs/${watch.id}.png`)} alt={`${watch.noun} coverage on an equirectangular map`}
        onError={() => setThumbnailFailed(true)} /> :
      <div class="range-image no-range">{mapped ? 'Range unavailable' : 'No map'}</div>}
    <dl class="watch-fields">
      <div><dt>Run by</dt><dd>{watch.operators.length ? watch.operators.map((operator, index) =>
        <span key={operator.name}>{index > 0 && ', '}<Out href={operator.url}>{operator.name}</Out></span>) : 'Unverified'}</dd></div>
      <div><dt>Since</dt><dd>{watch.launched ?? 'Unverified'}{watch.ended && `–${watch.ended}`}</dd></div>
      <div><dt>Form</dt><dd>{watch.form}</dd></div>
      <div><dt>Sensors</dt><dd>{watch.sensors.map((name) => sensorNames[name]).join(', ') || 'Unverified'}</dd></div>
      <div><dt>Resolution</dt><dd>{spatialResolution(watch)}</dd></div>
      <div><dt>Updates</dt><dd>{watch.cadence ? cadenceNames[watch.cadence] : 'Unverified'}</dd></div>
      <div><dt>Data access</dt><dd>{watch.links.data ? <Out href={watch.links.data}>{access || 'Unverified'}</Out> : access || 'Unverified'}</dd></div>
    </dl>
    {watch.tagline && <blockquote>“{watch.tagline.text}” <Out href={watch.tagline.source}>Source ↗</Out></blockquote>}
    <div class="name-audit">
      <h4>Name audit</h4>
      <div class="audit-gauges">
        <div>
          <span>Global</span>
          <strong>{global.kind === 'none' ? global.text : <Out href={global.source}>{global.text}</Out>}</strong>
          {area && <>
            <small>{global.kind === 'sites' && <><Out href={area.source}>{area.text}</Out> </>}of Earth’s surface</small>
            <meter min="0" max="1" value={area.value} aria-label="Planet share" />
          </>}
          {domain && <small><Out href={domain.source}>{domain.text}</Out></small>}
        </div>
        <div><span>*</span><strong>{watch.noun}</strong>
          <small>{watch.sensors.map((sensor) => sensorNames[sensor]).join(' · ') || 'Unverified'}</small>
          <small>{spatialResolution(watch)}</small></div>
        <div><span>Watch</span><strong>{watch.cadence ? cadenceNames[watch.cadence] : 'Unverified'}</strong>
          <small>Latest data <span>{audit.latest_data ?? 'Unverified'}</span></small>
          <small>Checked {audit.checked}</small></div>
      </div>
    </div>
    {(watch.predecessor || watch.successor) && <p class="lineage">
      {watch.predecessor && <Lineage id={watch.predecessor} all={all} prefix="Preceded by" state={state} />}
      {watch.successor && <Lineage id={watch.successor} all={all} prefix="Succeeded by" state={state} />}
    </p>}
    <details class="card-sources"><summary>Sources</summary><ul>{watch.sources.map((source) =>
      <li key={source.url + source.supports}><Out href={source.url}>{source.supports} ↗</Out></li>)}</ul></details>
    <div class="card-actions">
      {href && <Out href={href} class="button primary">{watch.status === 'extinct' ? 'Archive ↗' : 'Visit ↗'}</Out>}
      {mapped && !watch.meta && <button type="button" onClick={() => state.showOnMap(watch)}>Show on globe</button>}
      <CopyLink url={() => new URL(watchHash, location.href).href} />
    </div>
  </article>;
}

function Lineage({ id, all, prefix, state }: { id: string; all: Watch[]; prefix: string; state: State }) {
  return <span>{prefix} <a href={`#/watch/${id}`} onClick={(event) => { event.preventDefault(); state.goToCard(id); }}>
    {all.find((watch) => watch.id === id)?.name ?? id}</a></span>;
}
