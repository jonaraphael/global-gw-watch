import { execFileSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';

describe('Atom feed', () => {
  test('orders changes by date, escapes text and links to the changed card', () => {
    const changes = [
      { date: '2025-07-12', type: 'added', id: 'tidal', text: 'Range < 5 km.' },
      { date: '2026-12-07', type: 'candidate-added', id: 'seed', text: 'Water & sediment.' },
    ];
    const names = { tidal: ['registry', 'Global Tidal Watch'], seed: ['candidates', 'Seed Atlas'] };
    const build = [
      'import json, runpy, sys',
      'atom = runpy.run_path("scripts/build-feed.py")["atom"]',
      'sys.stdout.buffer.write(atom(*json.load(sys.stdin)))',
    ].join('\n');
    const xml = execFileSync('python3', ['-c', build], {
      input: JSON.stringify([changes, names]), encoding: 'utf-8',
    });
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
    const nativeFeed = 'https://jonaraphael.com/global-gw-watch/feed.xml';
    expect(xml).toContain(`<id>${nativeFeed}</id>`);
    expect(xml).toContain(`<link href="${nativeFeed}" rel="self" />`);
    expect(xml).toContain('<updated>2026-12-07T00:00:00Z</updated>');
    expect(xml).toContain('globalwatch/#candidate-seed');
    expect(xml).toContain('globalwatch/#/watch/tidal');
    expect(xml).toContain('Range &lt; 5 km.');
    expect(xml.indexOf('Water &amp; sediment.')).toBeLessThan(xml.indexOf('Range &lt; 5 km.'));
  });
});
