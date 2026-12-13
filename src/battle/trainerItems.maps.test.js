/**
 * Every trainer item list in the checked-out worlds' maps (`trainer-items` on a trainer, `items` on a
 * start_battle) holds items a trainer can use, at most four (toBattleConfig.js trainerItems; battle docs/AI.md
 * "Trainer items"). Checked in Gen 3, the newest item tables; Gen 1/2 worlds would need their own run.
 */
import fs from 'fs';
import path from 'path';
import { trainerItems } from './toBattleConfig.js';

const WORLDS = path.resolve(__dirname, '../../worlds');

function mapFiles() {
  const out = [];
  for (const world of fs.readdirSync(WORLDS)) {
    const dir = path.join(WORLDS, world, 'maps');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) if (f.endsWith('.json')) out.push(path.join(dir, f));
  }
  return out;
}

/** [where, entries] for every item list in a map. */
function itemLists(file) {
  const lists = [];
  const map = JSON.parse(fs.readFileSync(file, 'utf8'));
  const walk = (v, where) => {
    if (Array.isArray(v)) { v.forEach(x => walk(x, where)); return; }
    if (!v || typeof v !== 'object') return;
    if (v.name === 'trainer-items' && Array.isArray(v.value)) lists.push([where, v.value]);
    if (v.propertytype === 'cmd-start_battle' && Array.isArray(v.value?.items)) lists.push([`${where} start_battle`, v.value.items]);
    for (const x of Object.values(v)) walk(x, where);
  };
  for (const layer of map.layers ?? []) {
    for (const o of layer.objects ?? []) walk(o.properties, `${path.basename(file)} ${o.name}`);
  }
  return lists;
}

const ALL = mapFiles().flatMap(itemLists);
const count = entries => entries.reduce((n, e) => n + ((e.value ?? e).qty ?? 1), 0);

test('the worlds have trainer item lists to check', () => {
  expect(ALL.length).toBeGreaterThan(0);
});

test.each(ALL)('%s: usable trainer items, at most four', (where, entries) => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const items = trainerItems(entries, 3);
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
  expect(items).toHaveLength(count(entries));
  expect(items.length).toBeLessThanOrEqual(4);
});

test('kanto: the Champion carries four Full Restores whichever starter the rival has (pokefirered trainers.h)', () => {
  const champion = ALL.filter(([where]) => where.startsWith('pokemon_league_champions_room.json'));
  if (!fs.existsSync(path.join(WORLDS, 'kanto', 'maps'))) return;
  expect(champion).toHaveLength(3);
  for (const [, entries] of champion) expect(trainerItems(entries, 3)).toEqual(Array(4).fill('full_restore'));
});
