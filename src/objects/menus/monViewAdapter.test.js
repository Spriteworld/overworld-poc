import { Pokedex } from '@spriteworld/pokemon-data';
import { storedToMonView, partyToMonViews } from './monViewAdapter.js';
import { getGameDef } from '@Data/gameDef.js';

const dex = new Pokedex(getGameDef().game);
const stored = {
  pid: 7, species: 1, level: 12, exp: 1500, nickname: 'Leafy', gender: 'MALE', nature: 'adamant', ability: 'overgrow',
  item: 'oran_berry', hp: 10, status: 'POISONED', ball: 'poke_ball', ot: { tid: 42, sid: 0 },
  ivs: { hp: 31, attack: 30, defense: 1, spAttack: 2, spDefense: 3, speed: 4 },
  moves: [{ id: 'pound', pp: 30, ppUps: 0 }, { id: 'leer', pp: 30, ppUps: 0 }],
};

describe('storedToMonView', () => {
  test('maps a stored Pokémon to the shared mon view', () => {
    const v = storedToMonView(stored, dex, 3);
    expect(v).toMatchObject({
      name: 'LEAFY', species: 1, speciesName: 'BULBASAUR', level: 12, gender: 'MALE', hp: 10, status: 'POISON',
      types: ['GRASS', 'POISON'], nature: 'ADAMANT', ability: 'OVERGROW', ivs: stored.ivs, exp: 1500,
    });
    expect(v.maxHp).toBeGreaterThan(10);
    expect(v.stats.attack).toBeGreaterThan(0);
    expect(v.item).toMatch(/ORAN/);
    expect(v.moves).toHaveLength(2);
    expect(v.moves[0]).toMatchObject({ name: 'POUND', type: 'NORMAL', category: 'physical', power: 40, pp: 30 });
    expect(v.expNext).toBeGreaterThan(v.expLevel);
    expect(v.otId).toBe('00042');
    expect(v.ball).toMatch(/POK.* BALL/);
  });

  test('reads the stored Pokémon\'s own tid before ot.tid; no ID or ball gives null', () => {
    expect(storedToMonView({ ...stored, tid: 61234 }, dex, 3).otId).toBe('61234');
    const bare = { ...stored, ball: undefined, ot: undefined };
    expect(storedToMonView(bare, dex, 3)).toMatchObject({ otId: null, ball: null });
  });

  test('at the level cap expNext is expLevel, as the battle gives it', () => {
    const v = storedToMonView({ ...stored, level: 100, exp: undefined }, dex, 3);
    expect(v.expNext).toBe(v.expLevel);
    expect(v.exp).toBe(v.expLevel);
  });

  test('carries the shiny state the shared party screen shows (shiny icon, ★)', () => {
    expect(storedToMonView(stored, dex, 3).shiny).toBe(false);
    expect(storedToMonView({ ...stored, shiny: true }, dex, 3).shiny).toBe(true);
    // Shininess from the personality and OT: the same rule as data's isShiny.
    const shinyPid = { ...stored, personality: 0, ot: { tid: 0, sid: 0 }, tid: 0, sid: 0 };
    expect(storedToMonView(shinyPid, dex, 3).shiny).toBe(true);
    expect(storedToMonView({ ...stored, shiny: true }, dex, 1).shiny).toBe(false); // no shinies in Gen 1
    expect(partyToMonViews([{ ...stored, shiny: true }, stored], dex, 3).map(m => m.shiny)).toEqual([true, false]);
  });

  test('Gen 1/2 leave out what they don\'t have; an empty slot is null', () => {
    const v = storedToMonView(stored, dex, 1);
    expect([v.nature, v.ability, v.item]).toEqual([null, undefined, undefined]);
    expect(storedToMonView(null, dex)).toBeNull();
    expect(partyToMonViews([stored, null], dex, 3).map(m => m && m.name)).toEqual(['LEAFY', null]);
  });
});
