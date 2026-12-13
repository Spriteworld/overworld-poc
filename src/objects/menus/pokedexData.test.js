import {
  dexEntries, dexNumber, dexName, baseStatRows, entryInfoRows, evolutionRoot, evolutionRows, learnsetRows,
} from './pokedexData.js';
import { GEN_3 } from '@spriteworld/data';

const BULBASAUR = {
  nat_dex_id: 1, species: 'BULBASAUR', types: ['GRASS', 'POISON'],
  base_stats: { HP: 45, ATTACK: 49, DEFENSE: 49, SPECIAL_ATTACK: 65, SPECIAL_DEFENSE: 65, SPEED: 45 },
  height: 0.7, weight: 6.9, abilities: [{ name: 'OVERGROW', hidden: false }, { name: 'CHLOROPHYLL', hidden: true }], capture_rate: 45, growth: 'MEDIUM_SLOW',
  base_exp_yield: 64, egg_groups: ['MONSTER', 'GRASS'],
};

/** A dex of the Eevee family (one species, three branches) and Bulbasaur's line. */
function fakeDex() {
  const evolutions = {
    1: [{ target: 2, method: 'LEVEL', value: 16 }],
    2: [{ target: 3, method: 'LEVEL', value: 32 }],
    133: [
      { target: 134, method: 'ITEM', value: 'WATER_STONE' },
      { target: 135, method: 'ITEM', value: 'THUNDER_STONE' },
      { target: 196, method: 'FRIENDSHIP_DAY', value: null },
    ],
  };
  const pre = {};
  for (const [from, list] of Object.entries(evolutions)) {
    for (const e of list) (pre[e.target] ??= []).push(Number(from));
  }
  const ids = [133, 1, 2, 3, 134, 135, 196];
  return {
    ids: () => [...ids],
    regionalIds: () => [1, 2, 3],
    getEntry: id => (id === 1 ? BULBASAUR : { nat_dex_id: id, species: `MON_${id}` }),
    getEvolutions: id => evolutions[id] ?? [],
    getPreEvolutions: id => pre[id] ?? [],
  };
}

describe('dexEntries', () => {
  test('the regional list in its own order, or every species by national id', () => {
    const dex = fakeDex();
    expect(dexEntries(dex, false).map(e => e.nat_dex_id)).toEqual([1, 2, 3]);
    expect(dexEntries(dex, true).map(e => e.nat_dex_id)).toEqual([1, 2, 3, 133, 134, 135, 196]);
  });
});

describe('dexNumber', () => {
  test('the regional place, or the national id, padded to three digits', () => {
    expect(dexNumber({ nat_dex_id: 133 }, 4, false)).toBe('No.005');
    expect(dexNumber({ nat_dex_id: 133 }, 4, true)).toBe('No.133');
  });
});

describe('dexName', () => {
  test('capitals once seen, ??? before', () => {
    expect(dexName(BULBASAUR, true)).toBe('BULBASAUR');
    expect(dexName(BULBASAUR, false)).toBe('???');
    expect(dexName(null, true)).toBe('???');
  });
});

describe('baseStatRows', () => {
  test('six stats and their total', () => {
    const { rows, total } = baseStatRows(BULBASAUR);
    expect(rows.map(r => r.label)).toEqual(['HP', 'ATTACK', 'DEFENSE', 'SP. ATK', 'SP. DEF', 'SPEED']);
    expect(rows.map(r => r.value)).toEqual([45, 49, 49, 65, 65, 45]);
    expect(total).toBe(318);
  });

  test('Generation 1 has one SPECIAL', () => {
    const { rows, total } = baseStatRows(BULBASAUR, 1);
    expect(rows.map(r => r.label)).toEqual(['HP', 'ATTACK', 'DEFENSE', 'SPECIAL', 'SPEED']);
    expect(total).toBe(253);
  });

  test('missing stats count as 0', () => {
    expect(baseStatRows({}).total).toBe(0);
  });
});

describe('entryInfoRows', () => {
  test('every row the entry has data for', () => {
    expect(entryInfoRows(BULBASAUR)).toEqual([
      { label: 'TYPE', value: 'GRASS / POISON' },
      { label: 'HEIGHT', value: '0.7 m' },
      { label: 'WEIGHT', value: '6.9 kg' },
      { label: 'ABILITY', value: 'OVERGROW' },
      { label: 'CATCH RATE', value: '45' },
      { label: 'GROWTH', value: 'MEDIUM SLOW' },
      { label: 'BASE EXP.', value: '64' },
      { label: 'EGG GROUP', value: 'MONSTER / GRASS' },
    ]);
  });

  test('names each ability but a hidden one', () => {
    const ability = entryInfoRows({ ...BULBASAUR, abilities: [{ name: 'SHED_SKIN', hidden: false }, { name: 'GUTS', hidden: false }] })
      .find(r => r.label === 'ABILITY');
    expect(ability.value).toBe('SHED SKIN / GUTS');
  });

  test('leaves out what the entry lacks (FireRed data has no abilities or egg groups)', () => {
    const rows = entryInfoRows({ ...BULBASAUR, abilities: [], egg_groups: [] });
    expect(rows.map(r => r.label)).not.toContain('ABILITY');
    expect(rows.map(r => r.label)).not.toContain('EGG GROUP');
    expect(entryInfoRows(null)).toEqual([]);
  });
});

describe('evolutions', () => {
  test('the root is the first stage', () => {
    const dex = fakeDex();
    expect(evolutionRoot(3, dex)).toBe(1);
    expect(evolutionRoot(196, dex)).toBe(133);
    expect(evolutionRoot(1, dex)).toBe(1);
  });

  test('a line, depth first, with how each stage evolves', () => {
    expect(evolutionRows(2, fakeDex())).toEqual([
      { id: 1, depth: 0, how: null },
      { id: 2, depth: 1, how: 'Lv.16' },
      { id: 3, depth: 2, how: 'Lv.32' },
    ]);
  });

  test('branches sit at the same depth', () => {
    const rows = evolutionRows(135, fakeDex());
    expect(rows.map(r => [r.id, r.depth])).toEqual([[133, 0], [134, 1], [135, 1], [196, 1]]);
    expect(rows.slice(1).every(r => typeof r.how === 'string' && r.how)).toBe(true);
  });

  test('a species that does not evolve is one row', () => {
    expect(evolutionRows(999, fakeDex())).toEqual([{ id: 999, depth: 0, how: null }]);
  });
});

describe('learnsetRows', () => {
  test('each level-up move with its level, name and type; ??? for a move the data lacks', () => {
    const dex = { generation: GEN_3, getLevelUpLearnset: () => [[1, 33], [4, 45], [7, 99999]] };
    expect(learnsetRows(1, dex)).toEqual([
      { level: 1, name: 'TACKLE', type: 'NORMAL' },
      { level: 4, name: 'GROWL', type: 'NORMAL' },
      { level: 7, name: '???', type: null },
    ]);
  });
});
