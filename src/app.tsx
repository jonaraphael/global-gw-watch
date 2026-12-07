import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { loadCoasts, loadFineCoast, loadGrid, type Coasts } from './data/load';
import type { RegistryData } from './data/types';
import type { Grid } from './globe/grid';
import { createState } from './state';
import { Charts } from './ui/Charts';
import { Wordmark } from './ui/common';
import { Globe } from './ui/Globe';
import { LayerPanel } from './ui/LayerPanel';
import { ProbeDrawer } from './ui/ProbeDrawer';
import { matchesSearch, Registry } from './ui/Registry';
import { About, AlertsPanel, Candidates, Footer, Method, ScanLine, Unclaimed } from './ui/Sections';
import { TimeBar } from './ui/TimeBar';

const nav = [
  ['map', 'Map'], ['registry', 'Registry'], ['candidates', 'To watch for'], ['state', 'State'], ['method', 'Method'],
];

export function App({ registry }: { registry: RegistryData }) {
  const state = useMemo(() => createState(registry), [registry]);
  const search = useMemo(() => signal(''), []);
  const [active, setActive] = useState('map');
  const [grid, setGrid] = useState<Grid | null>(null);
  const [coasts, setCoasts] = useState<Coasts | null>(null);
  const [error, setError] = useState<string | null>(registry.coverage ? null : 'Coverage data is unavailable.');
  const [heroNoun, setHeroNoun] = useState('*');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const hashChange = () => {
      if (location.hash.startsWith('#/watch/')) search.value = '';
      requestAnimationFrame(state.restore);
    };
    window.addEventListener('hashchange', hashChange);
    state.restore();
    const sections = Array.from(document.querySelectorAll<HTMLElement>('main > section[id]')).reverse();
    const onScroll = () => {
      const current = sections.find((section) => section.getBoundingClientRect().top <= 115);
      if (current) setActive(current.id);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('hashchange', hashChange);
      window.removeEventListener('scroll', onScroll);
    };
  }, [search, state]);

  useEffect(() => {
    let current = true;
    if (registry.coverage) loadGrid().then((value) => { if (current) setGrid(value); })
      .catch(() => { if (current) setError('Coverage data could not be loaded.'); });
    loadCoasts().then((value) => {
      if (!current) return;
      setCoasts(value);
      if (value.coarse === value.fine) {
        loadFineCoast().then((fine) => { if (current) setCoasts({ ...value, fine }); }).catch(() => {});
      }
    }).catch(() => {});
    return () => { current = false; };
  }, [registry]);

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    if (preference.matches || !state.watches.length) return;
    const cycle = state.watches.map(({ noun }) => noun);
    let index = 0;
    const timer = window.setInterval(() => {
      if (index === cycle.length || state.interacted.peek() || preference.matches) {
        setHeroNoun('*');
        window.clearInterval(timer);
      } else setHeroNoun(cycle[index++]);
    }, 450);
    return () => window.clearInterval(timer);
  }, [state]);

  const tab = state.sheet.value;
  const setTab = (sheet: 'layers' | 'probe') => { state.sheet.value = sheet; };
  return <>
    <a class="skip-link" href="#registry">Skip to the registry</a>
    <header class="site-header">
      <a class="brand" href="#map" aria-label="Global * Watch map"><Wordmark noun={active === 'map' ? heroNoun : '*'} /></a>
      <nav aria-label="Main navigation">{nav.map(([id, text]) => <a key={id} href={`#${id}`}
        aria-current={active === id ? 'location' : undefined}>{text}</a>)}</nav>
      <div class="nav-scan">{registry.fixture ? <span class="scan-line">Fixture data</span> : <ScanLine scan={registry.scan} />}</div>
      <form class="nav-search search-field" role="search" onSubmit={(event) => {
        event.preventDefault();
        const watch = state.watches.filter((item) => matchesSearch(item, search.value))
          .sort((a, b) => a.name.localeCompare(b.name))[0];
        if (watch) state.goToCard(watch.id);
        else document.getElementById('registry')?.scrollIntoView();
      }}>
        <span class="search-icon" aria-hidden="true" />
        <input aria-label="Search Watches" type="search" value={search.value}
          placeholder={`Search ${state.watches.length} Watches`}
          onInput={(event) => { state.requestedCard.value = null; search.value = event.currentTarget.value; }} />
      </form>
      <AlertsPanel scan={registry.scan} />
    </header>
    <main>
      <section id="map" aria-label="Mission Control" class={`mission sheet-${tab} ${expanded ? 'sheet-expanded' : ''}`}>
        <Globe state={state} grid={grid} coasts={coasts} loadError={error} />
        <LayerPanel state={state} />
        <ProbeDrawer state={state} grid={grid} />
        <TimeBar state={state} />
        <div class="sheet-tabs" role="tablist" aria-label="Map panels">
          <button id="layers-tab" role="tab" aria-selected={tab === 'layers'} aria-controls="map-layers"
            onKeyDown={(event) => { if (event.key === 'ArrowRight') { event.preventDefault(); setTab('probe'); document.getElementById('probe-tab')?.focus(); } }}
            onClick={() => setTab('layers')}>Layers</button>
          <button id="probe-tab" role="tab" aria-selected={tab === 'probe'} aria-controls="map-probe"
            onKeyDown={(event) => { if (event.key === 'ArrowLeft') { event.preventDefault(); setTab('layers'); document.getElementById('layers-tab')?.focus(); } }}
            onClick={() => setTab('probe')}>Probe</button>
          <button class="sheet-expand plain" type="button" aria-label={expanded ? 'Collapse map panels' : 'Expand map panels'}
            aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '⌄' : '⌃'}</button>
        </div>
      </section>
      <Registry watches={registry.watches} state={state} search={search} coverage={Boolean(registry.coverage)} />
      <Candidates candidates={registry.candidates} />
      <Charts watches={state.watches} earliest={state.earliest} />
      <Method registry={registry} watches={state.watches} />
      <About />
      <Unclaimed registry={registry} />
    </main>
    <Footer />
  </>;
}
