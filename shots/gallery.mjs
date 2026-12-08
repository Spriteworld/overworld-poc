import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OUT_DIR } from './options.js';

// ─── UI screenshot gallery ──────────────────────────────────────────────────
// Writes <OUT_DIR>/index.html from the PNGs npm run shots:ui left there (it runs as that run's globalTeardown;
// `npm run shots:gallery` writes it alone). One section per screen; in it a row per window theme, a column per UI
// scale, so a screen can be compared across every combination at a glance. A viewport picker switches window
// sizes. Plain HTML with relative links: open the file straight from disk.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const dirs = d => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name) : []);
const pngs = d => (fs.existsSync(d) ? fs.readdirSync(d).filter(f => f.endsWith('.png')).sort() : []);
const scaleOf = d => Number(d.replace(/^scale-/, ''));

/** Collect { viewport: { screens: Map<file, Map<theme, Map<column, relPath>>>, columns: Set } }. */
function scan(out) {
  const result = {};
  for (const vp of dirs(out).sort()) {
    const groups = { ui: new Map(), battle: new Map(), title: new Map() };
    const columns = { ui: new Set(), battle: new Set(['battle']), title: new Set(['title']) };
    const add = (group, file, row, col, rel) => {
      if (!groups[group].has(file)) groups[group].set(file, new Map());
      const rows = groups[group].get(file);
      if (!rows.has(row)) rows.set(row, new Map());
      rows.get(row).set(col, rel);
    };
    for (const theme of dirs(path.join(out, vp)).sort()) {
      if (theme === 'title') {
        for (const f of pngs(path.join(out, vp, theme))) add('title', f, '—', 'title', `${vp}/title/${f}`);
        continue;
      }
      for (const sub of dirs(path.join(out, vp, theme))) {
        const group = sub === 'battle' ? 'battle' : 'ui';
        if (group === 'ui') columns.ui.add(sub);
        for (const f of pngs(path.join(out, vp, theme, sub))) add(group, f, theme, sub, `${vp}/${theme}/${sub}/${f}`);
      }
    }
    columns.ui = new Set([...columns.ui].sort((a, b) => scaleOf(a) - scaleOf(b)));
    result[vp] = { groups, columns };
  }
  return result;
}

function section(file, rows, columns) {
  const name = file.replace(/^\d+-/, '').replace(/\.png$/, '');
  const cols = [...columns];
  const head = cols.map(c => `<th>${esc(c.replace(/^scale-/, '×'))}</th>`).join('');
  const body = [...rows.keys()].sort().map((row) => {
    const cells = cols.map((c) => {
      const rel = rows.get(row).get(c);
      return rel ? `<td><a href="${esc(rel)}"><img loading="lazy" src="${esc(rel)}" alt="${esc(`${name} ${row} ${c}`)}"></a></td>` : '<td class="none">—</td>';
    }).join('');
    return `<tr><th scope="row">${esc(row)}</th>${cells}</tr>`;
  }).join('\n');
  return `<section id="${esc(name)}"><h3>${esc(name)}</h3>
<table><thead><tr><th></th>${cols.length > 1 ? head : ''}</tr></thead><tbody>
${body}
</tbody></table></section>`;
}

export function writeGallery(out = path.resolve(ROOT, OUT_DIR)) {
  const data = scan(out);
  const vps = Object.keys(data);
  if (!vps.length) return null;
  const count = vps.reduce((n, vp) => n + Object.values(data[vp].groups)
    .reduce((m, g) => m + [...g.values()].reduce((k, rows) => k + [...rows.values()].reduce((j, c) => j + c.size, 0), 0), 0), 0);

  const panels = vps.map((vp, i) => {
    const { groups, columns } = data[vp];
    const part = (title, group) => (groups[group].size
      ? `<h2>${title}</h2>\n${[...groups[group].keys()].sort().map(f => section(f, groups[group].get(f), columns[group])).join('\n')}`
      : '');
    const toc = Object.values(groups).flatMap(g => [...g.keys()].sort())
      .map(f => f.replace(/^\d+-/, '').replace(/\.png$/, ''))
      .map(n => `<a href="#${esc(n)}">${esc(n)}</a>`).join(' · ');
    return `<div class="vp" data-vp="${esc(vp)}"${i ? ' hidden' : ''}>
<nav>${toc}</nav>
${part('Overworld UI <small>(rows: window theme · columns: UI scale)</small>', 'ui')}
${part('Battle and evolution <small>(rows: window theme · the UI scale option does not reach them)</small>', 'battle')}
${part('Title screen <small>(neither themed nor scaled)</small>', 'title')}
</div>`;
  }).join('\n');

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>UI screenshots</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { font: 14px/1.4 system-ui, sans-serif; margin: 1rem 1.5rem; background: #1b1d22; color: #e6e6e6; }
  a { color: #8cc4ff; }
  h2 { margin-top: 2.5rem; border-bottom: 1px solid #444; } h2 small { font-weight: normal; color: #999; }
  h3 { margin: 1.5rem 0 .4rem; }
  nav { position: sticky; top: 0; background: #1b1d22; padding: .5rem 0; border-bottom: 1px solid #333; z-index: 1; }
  table { border-collapse: collapse; }
  th, td { padding: 4px; vertical-align: top; } thead th { text-align: center; color: #aaa; }
  tbody th { text-align: right; color: #aaa; white-space: nowrap; }
  img { display: block; width: var(--w, 320px); image-rendering: pixelated; border: 1px solid #333; }
  td.none { color: #666; text-align: center; }
  .bar { display: flex; gap: 1.5rem; align-items: center; flex-wrap: wrap; }
</style></head><body>
<div class="bar">
  <h1>UI screenshots</h1>
  <label>Window size <select id="vp">${vps.map(v => `<option>${esc(v)}</option>`).join('')}</select></label>
  <label>Thumbnail <input id="w" type="range" min="160" max="900" value="320"></label>
  <span>${count} images · <code>npm run shots:ui</code> (docs/Screenshots.md)</span>
</div>
${panels}
<script>
  const vp = document.getElementById('vp'), w = document.getElementById('w');
  vp.onchange = () => document.querySelectorAll('.vp').forEach(d => { d.hidden = d.dataset.vp !== vp.value; });
  w.oninput = () => document.body.style.setProperty('--w', w.value + 'px');
</script>
</body></html>
`;
  fs.writeFileSync(path.join(out, 'index.html'), html);
  return { file: path.join(out, 'index.html'), count };
}

/** Playwright globalTeardown. */
export default async function globalTeardown() {
  const r = writeGallery();
  if (r) console.log(`UI screenshots: ${r.count} images, gallery ${path.relative(ROOT, r.file)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await globalTeardown();
