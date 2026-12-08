jest.mock('@Utilities/monInfo.js', () => ({ monStats: jest.fn() }));

import { STATS } from '@spriteworld/pokemon-data';
import { monStats } from '@Utilities/monInfo.js';
import { drawStatsPanel } from './pokemonStats.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeGraphics() {
  const g = { kind: 'graphics', calls: [] };
  for (const m of ['fillStyle', 'lineStyle', 'fillRoundedRect', 'strokeRoundedRect']) {
    g[m] = jest.fn((...args) => { g.calls.push([m, ...args]); return g; });
  }
  g.callsTo = (m) => g.calls.filter(c => c[0] === m).map(c => c.slice(1));
  return g;
}

function makeMenu() {
  const registered = [];
  const scene = {
    add: {
      graphics: jest.fn(() => makeGraphics()),
      text: jest.fn((x, y, text, style) => {
        const t = { kind: 'text', x, y, text, style };
        t.setOrigin = jest.fn(() => t);
        return t;
      }),
    },
  };
  return { scene, reg: jest.fn(o => { registered.push(o); return o; }), registered };
}

const LABELS = ['HP', 'ATK', 'DEF', 'SPA', 'SPD', 'SPE'];

/** Draws the panel and splits the output into the background and one { label, value, bar } per row. */
function draw(opts) {
  const menu = makeMenu();
  drawStatsPanel(menu, { x: 10, y: 20, w: 200, ...opts });
  const [panel, ...rest] = menu.registered;
  const rows = [];
  for (let i = 0; i < rest.length; i += 3) {
    const [label, bar, value] = rest.slice(i, i + 3);
    const [, fill] = bar.callsTo('fillRoundedRect');
    rows.push({
      label: label.text, labelColour: label.style.color, labelY: label.y,
      value: value.text, valueX: value.x,
      barColour: bar.callsTo('fillStyle')[1][0], fillW: fill[2],
    });
  }
  return { panel, rows };
}

const row = (rows, label) => rows.find(r => r.label === label);

const GREY = '#555555';
const RED  = '#e03030';
const BLUE = '#3060e0';
// Bar: x + 32 px labels, leaving 32 px for the value and an 8 px gap.
const BAR_W = 200 - 32 - 32 - 8;

const baseStats = (hp, atk, def, spa, spd, spe) => ({
  base_stats: {
    [STATS.HP]: hp, [STATS.ATTACK]: atk, [STATS.DEFENSE]: def,
    [STATS.SPECIAL_ATTACK]: spa, [STATS.SPECIAL_DEFENSE]: spd, [STATS.SPEED]: spe,
  },
});

beforeEach(() => monStats.mockReset());

// ─── Layout ───────────────────────────────────────────────────────────────────

describe('drawStatsPanel layout', () => {
  test('draws a rounded background just inside the given bounds, then six rows', () => {
    const { panel, rows } = draw({ mon: null, entry: baseStats(1, 1, 1, 1, 1, 1) });

    // Six 26 px rows plus 8 px padding, starting half the padding above y.
    expect(panel.callsTo('fillRoundedRect')).toEqual([[10, 16, 200, 6 * 26 + 8, 6]]);
    expect(rows.map(r => r.label)).toEqual(LABELS);
    expect(rows.map(r => r.labelY)).toEqual([20, 46, 72, 98, 124, 150]);
  });

  test('each value sits just right of its bar', () => {
    const { rows } = draw({ mon: null, entry: baseStats(1, 1, 1, 1, 1, 1) });
    expect(rows[0].valueX).toBe(10 + 32 + BAR_W + 6);
  });
});

// ─── Pokédex (base stat) mode ─────────────────────────────────────────────────

describe('drawStatsPanel with no mon (Pokédex base stats)', () => {
  test('shows the entry\'s base stats in grey labels, scaled against 255', () => {
    const { rows } = draw({ mon: null, entry: baseStats(45, 49, 49, 65, 65, 255) });

    expect(rows.map(r => r.value)).toEqual(['45', '49', '49', '65', '65', '255']);
    expect(rows.every(r => r.labelColour === GREY)).toBe(true);
    expect(row(rows, 'SPE').fillW).toBe(BAR_W);
    expect(row(rows, 'SPA').fillW).toBeCloseTo(BAR_W * 65 / 255);
    expect(monStats).not.toHaveBeenCalled();
  });

  test('a missing entry shows zeroes with a minimum 3 px bar', () => {
    const { rows } = draw({ mon: null, entry: undefined });
    expect(rows.map(r => r.value)).toEqual(['0', '0', '0', '0', '0', '0']);
    expect(rows.every(r => r.fillW === 3)).toBe(true);
  });

  test.each([
    [200, 'green',  0x48c050],
    [128, 'green',  0x48c050],
    [100, 'yellow', 0xf0c040],
    [70,  'red',    0xe04040],
  ])('a base stat of %p has a %s bar', (stat, _name, colour) => {
    const { rows } = draw({ mon: null, entry: baseStats(stat, 1, 1, 1, 1, 1) });
    expect(row(rows, 'HP').barColour).toBe(colour);
  });
});

// ─── Stored Pokémon mode ──────────────────────────────────────────────────────

describe('drawStatsPanel with a stored Pokémon', () => {
  const STORED = { hp: 200, attack: 150, defense: 90, spAttack: 60, spDefense: 300, speed: 400 };

  test('shows the mon\'s own stats, HP scaled against 400 and the rest against 300', () => {
    monStats.mockReturnValue(STORED);
    const mon = { species: 1, level: 50 };
    const { rows } = draw({ mon, entry: baseStats(1, 1, 1, 1, 1, 1) });

    expect(monStats).toHaveBeenCalledWith(mon);
    expect(rows.map(r => r.value)).toEqual(['200', '150', '90', '60', '300', '400']);
    expect(row(rows, 'HP').fillW).toBeCloseTo(BAR_W / 2);
    expect(row(rows, 'ATK').fillW).toBeCloseTo(BAR_W / 2);
    expect(row(rows, 'SPE').fillW).toBe(BAR_W); // capped at full
  });

  test('a nature colours its raised stat red and its lowered stat blue', () => {
    monStats.mockReturnValue(STORED);
    const { rows } = draw({ mon: { species: 1, nature: 'adamant' } }); // +Atk −SpA

    expect(row(rows, 'ATK').labelColour).toBe(RED);
    expect(row(rows, 'SPA').labelColour).toBe(BLUE);
    expect(['HP', 'DEF', 'SPD', 'SPE'].map(l => row(rows, l).labelColour)).toEqual([GREY, GREY, GREY, GREY]);
  });

  test('a neutral nature (same stat up and down) leaves every label grey', () => {
    monStats.mockReturnValue(STORED);
    const { rows } = draw({ mon: { species: 1, nature: 'hardy' } });
    expect(rows.every(r => r.labelColour === GREY)).toBe(true);
  });

  test('no nature, or an unknown one, leaves every label grey', () => {
    monStats.mockReturnValue(STORED);
    expect(draw({ mon: { species: 1 } }).rows.every(r => r.labelColour === GREY)).toBe(true);
    expect(draw({ mon: { species: 1, nature: 'grumpy' } }).rows.every(r => r.labelColour === GREY)).toBe(true);
  });

  test('an unknown species (no stats) shows zeroes', () => {
    monStats.mockReturnValue(null);
    const { rows } = draw({ mon: { species: 9999 } });
    expect(rows.map(r => r.value)).toEqual(['0', '0', '0', '0', '0', '0']);
  });
});
