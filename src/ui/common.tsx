import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { Position } from '../data/types';

export function Out({ href, children, class: className }: { href: string; children: ComponentChildren; class?: string }) {
  return <a href={href} target="_blank" rel="noopener" class={className}>{children}</a>;
}

export function Wordmark({ noun = '*' }: { noun?: string }) {
  return <span class="wordmark">Global <span>{noun}</span> Watch</span>;
}

export function coordinateLine([lon, lat]: Position) {
  return `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`;
}

export function percent(value: number) {
  if (!Number.isFinite(value)) return 'Unverified';
  if (value > 0 && value < 0.0001) return '<0.01%';
  return new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: value < 0.1 ? 2 : 1 }).format(value);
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
