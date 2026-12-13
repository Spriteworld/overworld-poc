import { enemySpecies, seenDriver, withPokedexSeen } from './seenDriver.js';

jest.mock('../store/index.js', () => ({ __esModule: true, default: { commit: jest.fn() } }));

const sendOut = (side, species) => ({ type: 'switch:in', side, species });

/** A driver that plays `steps` (each a list of events) one per call. */
function fakeDriver(steps, extra = {}) {
  let i = 0;
  const next = () => ({ events: steps[i++] ?? [], request: { kind: i >= steps.length ? 'end' : 'commands' } });
  return { start: jest.fn(next), submit: jest.fn(next), getState: jest.fn(() => ({ type: 'trainer' })), ended: false,
    bags: 'bags', result: null, log: 'log', ...extra };
}

describe('enemySpecies', () => {
  test('the species each enemy switch-in sends out, in order; the player\'s side and other events are skipped', () => {
    expect(enemySpecies([
      sendOut(0, 25), sendOut(1, 7), { type: 'message', side: 1, species: 1 }, sendOut(1, '19'), sendOut(1, null),
    ])).toEqual([7, 19]);
  });

  test('no events, none sent out', () => {
    expect(enemySpecies()).toEqual([]);
  });
});

describe('seenDriver', () => {
  test('reports each enemy sent out as start and submit return its events, and passes them on unchanged', () => {
    const inner = fakeDriver([[sendOut(0, 25), sendOut(1, 7)], [{ type: 'move:use' }], [sendOut(1, 19)]]);
    const seen = jest.fn();
    const driver = seenDriver(inner, seen);

    const first = driver.start();
    expect(first.events).toEqual([sendOut(0, 25), sendOut(1, 7)]);
    expect(seen.mock.calls).toEqual([[7]]);
    driver.submit({ commands: [] });
    expect(seen.mock.calls).toEqual([[7]]); // a trainer's next Pokémon isn't seen until it's sent out
    driver.submit({ commands: [] });
    expect(seen.mock.calls).toEqual([[7], [19]]);
    expect(inner.submit).toHaveBeenCalledWith({ commands: [] });
  });

  test('the rest of the driver reads through to the battle', () => {
    const inner = fakeDriver([]);
    const driver = seenDriver(inner, () => {});
    expect(driver.getState()).toEqual({ type: 'trainer' });
    expect([driver.bags, driver.log, driver.result, driver.ended]).toEqual(['bags', 'log', null, false]);
    inner.ended = true;
    inner.result = { outcome: 'win' };
    expect([driver.ended, driver.result]).toEqual([true, { outcome: 'win' }]);
  });
});

describe('withPokedexSeen', () => {
  const store = { commit: jest.fn() };
  beforeEach(() => store.commit.mockClear());

  test('wraps the battle so each Pokémon sent out commits pokedex/SEE; the rest of the payload is kept', () => {
    const payload = { battle: fakeDriver([[sendOut(1, 16)]]), meta: { writeBack: true }, speed: 2 };
    const data = withPokedexSeen(payload, store);
    expect(data).toMatchObject({ meta: { writeBack: true }, speed: 2 });
    expect(data.battle).not.toBe(payload.battle);
    data.battle.start();
    expect(store.commit).toHaveBeenCalledWith('pokedex/SEE', 16);
  });

  test('a battle that writes nothing back marks nothing: a stand-in player, or a scripted battle', () => {
    const standIn = { battle: fakeDriver([]), meta: { writeBack: false } };
    expect(withPokedexSeen(standIn, store)).toBe(standIn);
    const scripted = { battle: fakeDriver([], { getState: () => ({ scripted: true }) }), meta: { writeBack: false } };
    expect(withPokedexSeen(scripted, store)).toBe(scripted);
    const scriptedOwn = { battle: fakeDriver([], { getState: () => ({ scripted: true }) }), meta: {} };
    expect(withPokedexSeen(scriptedOwn, store)).toBe(scriptedOwn);
  });
});
