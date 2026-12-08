// safeSetPosition: teleport a grid-engine character without leaving a "zombie" blocker behind. It waits for an
// in-flight step, yields once, sets the position, purges grid-engine's internal blocker cache everywhere except
// the destination, sweeps the scene's own character tile index and syncs the sprite.
import { safeSetPosition, purgeGEBlockerCache } from './safeSetPosition.js';
import * as Tile from '../objects/Tile.js';

// ─── Fakes ────────────────────────────────────────────────────────────────────

/** A minimal RxJS-like subject: subscribe() returns { unsubscribe }. */
function makeSubject() {
  const subs = new Set();
  return {
    subs,
    observable: () => ({
      subscribe(fn) {
        subs.add(fn);
        return { unsubscribe: jest.fn(() => subs.delete(fn)) };
      },
    }),
    emit(value) { for (const fn of [...subs]) fn(value); },
  };
}

/** grid-engine's blocker cache memo: Map<x, Map<y, Map<layer, Set<gridChar>>>>. */
function makeMemo(entries) {
  const memo = new Map();
  for (const [x, y, layer, chars] of entries) {
    if (!memo.has(x)) memo.set(x, new Map());
    const yMap = memo.get(x);
    if (!yMap.has(y)) yMap.set(y, new Map());
    yMap.get(y).set(layer, new Set(chars));
  }
  return memo;
}
const charsAt = (memo, x, y, layer = 'ground') => [...(memo.get(x)?.get(y)?.get(layer) ?? [])];

/** A fake gridEngine with one or more characters; `moving` ids report isMoving() until stopped. */
function makeGridEngine({ chars = ['player'], moving = [], memo = new Map() } = {}) {
  const present = new Set(chars);
  const movingSet = new Set(moving);
  const gridChars = new Map(chars.map(id => [id, { id }]));
  const positionChangeFinished = makeSubject();
  const movementStopped = makeSubject();
  const ge = {
    present,
    gridChars,
    memo,
    positionChangeFinishedSubject: positionChangeFinished,
    movementStoppedSubject: movementStopped,
    hasCharacter: jest.fn(id => present.has(id)),
    isMoving: jest.fn(id => movingSet.has(id)),
    stopMovement: jest.fn(id => movingSet.delete(id)),
    setPosition: jest.fn(),
    positionChangeFinished: positionChangeFinished.observable,
    movementStopped: movementStopped.observable,
    geHeadless: {
      gridTilemap: {
        characters: gridChars,
        charBlockCache: { tilePosToCharacters: { memo } },
      },
    },
  };
  return ge;
}

function makeScene(geOpts) {
  return {
    gridEngine: makeGridEngine(geOpts),
    _charTileIndex: new Map(),
    _charLastTile: new Map(),
    _updateCharTileIndex: jest.fn(),
  };
}

const flush = () => new Promise(r => setImmediate(r));

afterEach(() => { jest.useRealTimers(); });

// ─── Guards ───────────────────────────────────────────────────────────────────

describe('guards', () => {
  test('does nothing without a scene or grid engine', async () => {
    await expect(safeSetPosition(null, 'player', { x: 1, y: 1 })).resolves.toBeUndefined();
    await expect(safeSetPosition({}, 'player', { x: 1, y: 1 })).resolves.toBeUndefined();
  });

  test('does nothing for a character grid-engine does not know', async () => {
    const scene = makeScene();
    await safeSetPosition(scene, 'ghost', { x: 1, y: 1 });
    expect(scene.gridEngine.setPosition).not.toHaveBeenCalled();
  });
});

// ─── Idle character ───────────────────────────────────────────────────────────

describe('idle character', () => {
  test('sets the position with the given layer, without stopping movement', async () => {
    const scene = makeScene();
    await safeSetPosition(scene, 'player', { x: 3, y: 4 }, 'upper');
    expect(scene.gridEngine.setPosition).toHaveBeenCalledWith('player', { x: 3, y: 4 }, 'upper');
    expect(scene.gridEngine.stopMovement).not.toHaveBeenCalled();
  });

  test('yields once before setting the position', async () => {
    const scene = makeScene();
    const done = safeSetPosition(scene, 'player', { x: 3, y: 4 });
    expect(scene.gridEngine.setPosition).not.toHaveBeenCalled();
    await done;
    expect(scene.gridEngine.setPosition).toHaveBeenCalledTimes(1);
  });

  test('skips the move if the character is removed during the yield', async () => {
    const scene = makeScene();
    const done = safeSetPosition(scene, 'player', { x: 3, y: 4 });
    scene.gridEngine.present.delete('player');
    await done;
    expect(scene.gridEngine.setPosition).not.toHaveBeenCalled();
  });

  test('moves the sprite to the destination tile\'s pixel position', async () => {
    const scene = makeScene();
    const sprite = { setPosition: jest.fn() };
    await safeSetPosition(scene, 'player', { x: 3, y: 4 }, undefined, { sprite });
    expect(sprite.setPosition).toHaveBeenCalledWith(3 * Tile.WIDTH, 4 * Tile.HEIGHT);
  });
});

// ─── Scene tile index sweep ───────────────────────────────────────────────────

describe('scene tile index', () => {
  test('removes the character from every indexed tile and re-indexes it at the destination', async () => {
    const scene = makeScene();
    scene._charTileIndex.set('1,1', new Set(['player']));
    scene._charTileIndex.set('2,2', new Set(['player', 'npc']));
    scene._charLastTile.set('player', '1,1');
    scene._charLastTile.set('npc', '2,2');

    await safeSetPosition(scene, 'player', { x: 5, y: 6 });

    expect(scene._charTileIndex.has('1,1')).toBe(false);            // emptied tile dropped
    expect([...scene._charTileIndex.get('2,2')]).toEqual(['npc']);  // others kept
    expect(scene._charLastTile.has('player')).toBe(false);
    expect(scene._charLastTile.get('npc')).toBe('2,2');
    expect(scene._updateCharTileIndex).toHaveBeenCalledWith('player', '5,6');
  });

  test('is skipped with sweepIndex: false', async () => {
    const scene = makeScene();
    scene._charTileIndex.set('1,1', new Set(['player']));
    await safeSetPosition(scene, 'player', { x: 5, y: 6 }, undefined, { sweepIndex: false });
    expect(scene._charTileIndex.get('1,1').has('player')).toBe(true);
    expect(scene._updateCharTileIndex).not.toHaveBeenCalled();
  });

  test('works on a scene without a tile index', async () => {
    const scene = { gridEngine: makeGridEngine() };
    await expect(safeSetPosition(scene, 'player', { x: 1, y: 1 })).resolves.toBeUndefined();
    expect(scene.gridEngine.setPosition).toHaveBeenCalled();
  });
});

// ─── Character mid-step ───────────────────────────────────────────────────────

describe('character mid-step', () => {
  test('waits for its own step to finish, then stops it and sets the position', async () => {
    const scene = makeScene({ chars: ['player', 'npc'], moving: ['player'] });
    const ge = scene.gridEngine;
    const done = safeSetPosition(scene, 'player', { x: 7, y: 7 });
    await flush();
    expect(ge.setPosition).not.toHaveBeenCalled();

    ge.positionChangeFinishedSubject.emit({ charId: 'npc' }); // someone else's step: keep waiting
    await flush();
    expect(ge.setPosition).not.toHaveBeenCalled();

    ge.positionChangeFinishedSubject.emit({ charId: 'player' });
    await done;
    expect(ge.stopMovement).toHaveBeenCalledWith('player');
    expect(ge.setPosition).toHaveBeenCalledWith('player', { x: 7, y: 7 }, undefined);
    expect(ge.positionChangeFinishedSubject.subs.size).toBe(0);
    expect(ge.movementStoppedSubject.subs.size).toBe(0);
  });

  test('a movement stop also ends the wait', async () => {
    const scene = makeScene({ moving: ['player'] });
    const done = safeSetPosition(scene, 'player', { x: 1, y: 2 });
    await flush();
    scene.gridEngine.movementStoppedSubject.emit({ charId: 'player' });
    await done;
    expect(scene.gridEngine.setPosition).toHaveBeenCalled();
  });

  test('gives up waiting after a second', async () => {
    jest.useFakeTimers();
    const scene = makeScene({ moving: ['player'] });
    const done = safeSetPosition(scene, 'player', { x: 1, y: 2 });
    jest.advanceTimersByTime(999);
    await Promise.resolve();
    expect(scene.gridEngine.setPosition).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    await done;
    expect(scene.gridEngine.setPosition).toHaveBeenCalled();
    expect(scene.gridEngine.positionChangeFinishedSubject.subs.size).toBe(0);
  });

  test('skips the move if the character is removed while waiting', async () => {
    const scene = makeScene({ moving: ['player'] });
    const done = safeSetPosition(scene, 'player', { x: 1, y: 2 });
    scene.gridEngine.present.delete('player');
    scene.gridEngine.positionChangeFinishedSubject.emit({ charId: 'player' });
    await done;
    expect(scene.gridEngine.stopMovement).not.toHaveBeenCalled();
    expect(scene.gridEngine.setPosition).not.toHaveBeenCalled();
  });

  test('a throwing stopMovement does not stop the teleport', async () => {
    const scene = makeScene({ moving: ['player'] });
    scene.gridEngine.stopMovement.mockImplementation(() => { throw new Error('grid-engine'); });
    const done = safeSetPosition(scene, 'player', { x: 1, y: 2 });
    scene.gridEngine.movementStoppedSubject.emit({ charId: 'player' });
    await done;
    expect(scene.gridEngine.setPosition).toHaveBeenCalled();
  });
});

// ─── Blocker cache purge ──────────────────────────────────────────────────────

describe('purgeGEBlockerCache', () => {
  test('removes the character from every cached tile except the destination', () => {
    const ge = makeGridEngine({ chars: ['player', 'npc'] });
    const player = ge.gridChars.get('player');
    const npc = ge.gridChars.get('npc');
    const memo = makeMemo([
      [1, 1, 'ground', [player]],        // zombie on the old tile
      [1, 2, 'ground', [player, npc]],
      [1, 2, 'upper', [player]],
      [5, 5, 'ground', [player]],        // destination
    ]);
    ge.geHeadless.gridTilemap.charBlockCache.tilePosToCharacters.memo = memo;

    purgeGEBlockerCache(ge, 'player', { x: 5, y: 5 });

    expect(charsAt(memo, 1, 1)).toEqual([]);
    expect(charsAt(memo, 1, 2)).toEqual([npc]);
    expect(charsAt(memo, 1, 2, 'upper')).toEqual([]);
    expect(charsAt(memo, 5, 5)).toEqual([player]);
  });

  test('with a layer, keeps only that layer at the destination', () => {
    const ge = makeGridEngine();
    const player = ge.gridChars.get('player');
    const memo = makeMemo([
      [5, 5, 'ground', [player]],        // stale: the old layer of the same tile
      [5, 5, 'upper', [player]],         // destination
    ]);
    ge.geHeadless.gridTilemap.charBlockCache.tilePosToCharacters.memo = memo;
    purgeGEBlockerCache(ge, 'player', { x: 5, y: 5 }, 'upper');
    expect(charsAt(memo, 5, 5, 'ground')).toEqual([]);
    expect(charsAt(memo, 5, 5, 'upper')).toEqual([player]);
  });

  test('safeSetPosition keeps the destination on the target layer only', async () => {
    const scene = makeScene();
    const ge = scene.gridEngine;
    const player = ge.gridChars.get('player');
    const memo = makeMemo([[5, 5, 'ground', [player]], [5, 5, 'upper', [player]]]);
    ge.geHeadless.gridTilemap.charBlockCache.tilePosToCharacters.memo = memo;
    await safeSetPosition(scene, 'player', { x: 5, y: 5 }, 'upper');
    expect(charsAt(memo, 5, 5, 'ground')).toEqual([]);
    expect(charsAt(memo, 5, 5, 'upper')).toEqual([player]);
  });

  test('safeSetPosition without a layer keeps the character\'s current layer', async () => {
    const scene = makeScene();
    const ge = scene.gridEngine;
    ge.getCharLayer = jest.fn(() => 'ground');
    const player = ge.gridChars.get('player');
    const memo = makeMemo([[5, 5, 'ground', [player]], [5, 5, 'upper', [player]]]);
    ge.geHeadless.gridTilemap.charBlockCache.tilePosToCharacters.memo = memo;
    await safeSetPosition(scene, 'player', { x: 5, y: 5 });
    expect(charsAt(memo, 5, 5, 'ground')).toEqual([player]);
    expect(charsAt(memo, 5, 5, 'upper')).toEqual([]);
  });

  test('without a destination purges every tile', () => {
    const ge = makeGridEngine();
    const player = ge.gridChars.get('player');
    const memo = makeMemo([[5, 5, 'ground', [player]]]);
    ge.geHeadless.gridTilemap.charBlockCache.tilePosToCharacters.memo = memo;
    purgeGEBlockerCache(ge, 'player');
    expect(charsAt(memo, 5, 5)).toEqual([]);
  });

  test('finds the character through geHeadless.gridCharacters when the tilemap lacks it', () => {
    const ge = makeGridEngine();
    const player = ge.gridChars.get('player');
    ge.geHeadless.gridTilemap.characters = new Map();
    ge.geHeadless.gridCharacters = new Map([['player', player]]);
    const memo = makeMemo([[1, 1, 'ground', [player]]]);
    ge.geHeadless.gridTilemap.charBlockCache.tilePosToCharacters.memo = memo;
    purgeGEBlockerCache(ge, 'player', { x: 9, y: 9 });
    expect(charsAt(memo, 1, 1)).toEqual([]);
  });

  test('is a no-op when grid-engine internals are missing', () => {
    expect(() => purgeGEBlockerCache(null, 'player', { x: 0, y: 0 })).not.toThrow();
    expect(() => purgeGEBlockerCache({}, 'player', { x: 0, y: 0 })).not.toThrow();
    expect(() => purgeGEBlockerCache({ geHeadless: { gridTilemap: { charBlockCache: {} } } }, 'player')).not.toThrow();

    const ge = makeGridEngine();
    const other = { id: 'other' };
    const memo = makeMemo([[1, 1, 'ground', [other]]]);
    ge.geHeadless.gridTilemap.charBlockCache.tilePosToCharacters.memo = memo;
    purgeGEBlockerCache(ge, 'unknown', { x: 0, y: 0 }); // character not in grid-engine
    expect(charsAt(memo, 1, 1)).toEqual([other]);
  });

  test('safeSetPosition purges the cache after setting the position', async () => {
    const scene = makeScene();
    const ge = scene.gridEngine;
    const player = ge.gridChars.get('player');
    const memo = makeMemo([[1, 1, 'ground', [player]], [4, 4, 'ground', []]]);
    ge.geHeadless.gridTilemap.charBlockCache.tilePosToCharacters.memo = memo;
    // grid-engine adds the character at the destination on setPosition.
    ge.setPosition.mockImplementation(() => memo.get(4).get(4).get('ground').add(player));

    await safeSetPosition(scene, 'player', { x: 4, y: 4 });

    expect(charsAt(memo, 1, 1)).toEqual([]);
    expect(charsAt(memo, 4, 4)).toEqual([player]);
  });
});
