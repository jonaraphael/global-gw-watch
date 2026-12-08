import { useEffect, useMemo, useState } from 'preact/hooks';
import { loadCoasts, loadCoverage, type Coasts } from './data/load';
import type { RegistryData } from './data/types';
import type { Grid } from './globe/grid';
import { createState } from './state';
import { Charts } from './ui/Charts';
import { MapLink, Wordmark } from './ui/common';
import { Globe } from './ui/Globe';
import { LayerPanel } from './ui/LayerPanel';
import { ProbeDrawer } from './ui/ProbeDrawer';
import { Registry } from './ui/Registry';
import { About, Candidates, Footer, Method, Unclaimed } from './ui/Sections';
import { TimeBar } from './ui/TimeBar';
import { useUnwatchedDetails } from './ui/Unwatched';

const nav = [
  ['registry', 'Registry'], ['candidates', 'To watch for'], ['state', 'State'], ['method', 'Method'],
];


// The header gives the wordmark a fixed width so the search field never moves; the cycle shows only nouns that fit it.
function fitsBrand(noun: string) {
  const link = document.querySelector<HTMLElement>('.brand a');
  const mark = link?.querySelector<HTMLElement>('.wordmark');
  if (!link || !mark) return true;
  const probe = mark.cloneNode(true) as HTMLElement;
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position: absolute; visibility: hidden; pointer-events: none;';
  const slot = probe.querySelector<HTMLElement>('span')!;
  slot.textContent = noun;
  slot.style.overflow = 'visible';
  link.append(probe);
  const fits = probe.getBoundingClientRect().width <= link.parentElement!.getBoundingClientRect().width - 1;
  probe.remove();
  return fits;
}
export function App({ initialRegistry }: { initialRegistry: RegistryData }) {
  const [{ registry, grid }, setCoverage] = useState<{ registry: RegistryData; grid: Grid | null }>({ registry: initialRegistry, grid: null });
  const state = useMemo(() => createState(registry), [registry]);
  const [active, setActive] = useState('map');
  const [coasts, setCoasts] = useState<Coasts | null>(null);
  const [error, setError] = useState<string | null>(initialRegistry.coverage ? null : 'Coverage data is unavailable.');
  const [heroNoun, setHeroNoun] = useState('*');
  const unwatchedDetails = useUnwatchedDetails(state, grid, registry.coverage);

  useEffect(() => {
    const hashChange = () => state.restore();
    window.addEventListener('hashchange', hashChange);
    state.restore(true);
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
  }, [state]);

  useEffect(() => {
    let current = true;
    if (initialRegistry.coverage) loadCoverage(initialRegistry).then((value) => { if (current) setCoverage(value); })
      .catch(() => { if (current) setError('Coverage data could not be loaded.'); });
    loadCoasts().then((value) => { if (current) setCoasts(value); }).catch(() => {});
    return () => { current = false; };
  }, [initialRegistry]);

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    if (preference.matches || !state.watches.length) return;
    const cycle = state.watches.map(({ noun }) => noun).filter(fitsBrand).slice(0, 9);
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
  const expanded = state.sheetExpanded.value;
  const setTab = (sheet: 'layers' | 'probe') => { state.sheet.value = sheet; };
  return <>
    <a class="skip-link" href="#map-surface" onClick={(event) => {
      event.preventDefault();
      document.getElementById('map')?.scrollIntoView();
      document.getElementById('map-surface')?.focus({ preventScroll: true });
    }}>Skip to the map</a>
    <a class="skip-link" href="#registry">Skip to the registry</a>
    <header class="site-header">
      <h1 class="brand"><MapLink state={state} label="Global * Watch"><Wordmark noun={active === 'map' ? heroNoun : '*'} /></MapLink></h1>
      <nav aria-label="Main navigation">
        <MapLink state={state} current={active === 'map'}>Map</MapLink>
        {nav.map(([id, text]) => <a key={id} href={`#${id}`} aria-current={active === id ? 'location' : undefined}>{text}</a>)}
      </nav>
      <form class="nav-search search-field" role="search" onSubmit={(event) => {
        event.preventDefault();
        state.submitSearch();
      }}>
        <span class="search-icon" aria-hidden="true" />
        <input aria-label="Search Watches" type="search" value={state.search.value}
          placeholder={`Search ${state.watches.length} Watches`}
          onInput={(event) => { state.search.value = event.currentTarget.value; }} />
      </form>
    </header>
    <main>
      {state.missingWatch.value && <p class="watch-notice" role="status">This Watch is absent from the registry. <a href="#registry">Browse the registry</a></p>}
      <section id="map" aria-label="Mission Control" class={`mission sheet-${tab} ${expanded ? 'sheet-expanded' : ''}`}>
        <Globe state={state} grid={grid} coasts={coasts} unwatchedDetails={unwatchedDetails} loadError={error} />
        <TimeBar state={state} />
        <div class="sheet-tabs">
          <div role="tablist" aria-label="Map panels">
            {(['layers', 'probe'] as const).map((id) => <button key={id} id={`${id}-tab`} role="tab"
              aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} aria-controls={`map-${id}`}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === 'Home' ? 'layers' : event.key === 'End' || id === 'layers' ? 'probe' : 'layers';
                setTab(next);
                document.getElementById(`${next}-tab`)?.focus();
              }}
              onClick={() => setTab(id)}>{id === 'layers' ? 'Layers' : 'Probe'}</button>)}
          </div>
          <button class="sheet-expand plain" type="button" aria-label={expanded ? 'Collapse map panels' : 'Expand map panels'}
            aria-expanded={expanded} onClick={() => { state.sheetExpanded.value = !expanded; }}>{expanded ? '⌄' : '⌃'}</button>
        </div>
        <ProbeDrawer state={state} grid={grid} />
        <LayerPanel state={state} unwatchedDetails={unwatchedDetails} />
      </section>
      <Registry watches={registry.watches} state={state} coverage={Boolean(registry.coverage)} />
      <Candidates candidates={registry.candidates} watches={registry.watches} />
      <Charts watches={state.watches} labelFor={state.labelFor} />
      <Method registry={registry} watches={state.watches} />
      <About />
      <Unclaimed registry={registry} />
    </main>
    <Footer state={state} />
  </>;
}
