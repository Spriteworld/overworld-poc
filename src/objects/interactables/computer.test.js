import Phaser from 'phaser';
import Computer from './computer.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeScene(objsByType = {}) {
  return {
    game: {
      events: new Phaser.Events.EventEmitter(),
      config: { tilemap: { id: 'map' }, debug: { console: { interactableShout: false } } },
    },
    findInteractions: jest.fn(type => objsByType[type] ?? []),
    interactTile:     jest.fn(),
  };
}

function setup(objsByType) {
  const scene = makeScene(objsByType);
  const pc    = new Computer(scene);
  pc.init();
  pc.event();
  return { scene, pc };
}

// ─── init ─────────────────────────────────────────────────────────────────────

describe('Computer init', () => {
  test('registers every personal and Pokémon Center PC as an interact tile', () => {
    const home   = { name: 'pc', type: 'personalComputer' };
    const center = { name: 'pc2', type: 'pokecenterComputer' };
    const { scene } = setup({ personalComputer: [home], pokecenterComputer: [center] });

    expect(scene.interactTile).toHaveBeenCalledTimes(2);
    expect(scene.interactTile).toHaveBeenCalledWith(scene.game.config.tilemap, home, 0x00afe4);
    expect(scene.interactTile).toHaveBeenCalledWith(scene.game.config.tilemap, center, 0x00afe4);
  });

  test('a map with no PCs registers nothing', () => {
    const { scene } = setup({});
    expect(scene.interactTile).not.toHaveBeenCalled();
  });
});

// ─── interact ─────────────────────────────────────────────────────────────────

describe('Computer interact', () => {
  test.each(['personalComputer', 'pokecenterComputer'])('Z on a %s opens the PC with its type', (type) => {
    const { scene } = setup({});
    const open = jest.fn();
    scene.game.events.on('computer-open', open);

    scene.game.events.emit('interact-with-obj', { obj: { type } });
    expect(open).toHaveBeenCalledWith({ type });
  });

  test('other object types are ignored', () => {
    const { scene } = setup({});
    const open = jest.fn();
    scene.game.events.on('computer-open', open);

    scene.game.events.emit('interact-with-obj', { obj: { type: 'sign' } });
    expect(open).not.toHaveBeenCalled();
  });

  test('destroy stops listening', () => {
    const { scene, pc } = setup({});
    const open = jest.fn();
    scene.game.events.on('computer-open', open);

    pc.destroy();
    scene.game.events.emit('interact-with-obj', { obj: { type: 'personalComputer' } });
    expect(open).not.toHaveBeenCalled();
    expect(scene.game.events.listenerCount('interact-with-obj')).toBe(0);
  });
});
