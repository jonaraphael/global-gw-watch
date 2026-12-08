import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { Position, UnwatchedShares, Watch } from '../data/types';
import { percent } from '../data/gauge';
import { lastOperatingYear, pauseYear } from '../globe/grid';
import type { State } from '../state';
export { percent };

export const unwatchedShareLabel = 'Grid-cell area with no mapped footprint';

export function unwatchedLine({ earth, land, ocean }: UnwatchedShares) {
  return `Earth ${percent(earth)} · Land ${percent(land)} · Ocean ${percent(ocean)}`;
}

export function soleContributorLine(label: string, share: number) {
  return `${label} alone in grid cells spanning ${percent(share)} of Earth`;
}

export function onlyWatchLine(label: string, share: number) {
  return `${label} is the only Watch mapped over ${percent(share)} of Earth`;
}

export function Out({ href, children, class: className }: { href: string; children: ComponentChildren; class?: string }) {
  return <a href={href} target="_blank" rel="noopener" class={className}>{children}</a>;
}

export function Wordmark({ noun = '*' }: { noun?: string }) {
  return <span class="wordmark">Global <span>{noun}</span> Watch</span>;
}

export function MapLink({ state, children, current, label }: {
  state: State; children: ComponentChildren; current?: boolean; label?: string;
}) {
  const href = state.mapHash.value;
  return <a href={href} aria-current={current ? 'location' : undefined} aria-label={label} onClick={(event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || location.hash !== href) return;
    event.preventDefault();
    document.getElementById('map')?.scrollIntoView({ behavior: 'instant' });
  }}>{children}</a>;
}

export function WatchLink({ state, id, children, class: className, label, description }: {
  state: State; id: string; children: ComponentChildren; class?: string; label?: string; description?: string;
}) {
  return <a href={`#/watch/${id}`} class={className} aria-label={label} aria-describedby={description} onClick={(event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    state.goToCard(id);
  }}>{children}</a>;
}

export function coordinateLine([lon, lat]: Position) {
  return `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`;
}

export function operatingNote(watch: Watch, year: number) {
  if (watch.service?.state === 'planned') return 'planned';
  if (watch.launched == null) return 'launch year unverified';
  if (year < watch.launched) return 'not yet launched';
  const last = lastOperatingYear(watch);
  if (year <= last) return null;
  const paused = pauseYear(watch);
  if (paused != null && last === paused - 1) return `paused ${paused}`;
  if (watch.ended != null) return `${watch.status === 'renamed' ? 'renamed' : 'ended'} ${watch.ended}`;
  if (watch.last_verified) return `last verified ${watch.last_verified.year}`;
  return null;
}

export function CopyLink({ url, class: className }: { url: () => string; class?: string }) {
  const [copied, setCopied] = useState(false);
  const [share, setShare] = useState('');
  const copy = async () => {
    const target = url();
    try {
      await navigator.clipboard.writeText(target);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setShare(target);
    }
  };
  return <span class="copy-link">
    <button type="button" class={className} onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>
    {share && <input readonly aria-label="Link to copy" value={share} onFocus={(event) => event.currentTarget.select()} />}
    <span class="sr-only" role="status">{copied ? 'Link copied' : ''}</span>
  </span>;
}

export function SectionHeading({ title, label, children }: { title: string; label?: string; children?: ComponentChildren }) {
  return <header class="section-heading">
    {label && <p class="eyebrow">{label}</p>}
    <h2>{title}</h2>
    {children && <p>{children}</p>}
  </header>;
}
