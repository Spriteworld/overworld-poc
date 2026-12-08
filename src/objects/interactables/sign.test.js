import Phaser from 'phaser';
import Sign from './sign.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeScene(signs = []) {
  return {
    game: {
      events: new Phaser.Events.EventEmitter(),
      config: { tilemap: { id: 'map' }, debug: { console: { interactableShout: false } } },
    },
    findInteractions:      jest.fn(type => (type === 'sign' ? signs : [])),
    interactTile:          jest.fn(),
    getPropertiesFromTile: obj => new Map(Object.entries(obj.props ?? {})),
    getPropertyFromTile:   (obj, name) => obj.props?.[name],
  };
}

function setup(signs) {
  const scene = makeScene(signs);
  const sign  = new Sign(scene);
  sign.init();
  sign.event();
  const textbox = jest.fn();
  scene.game.events.on('textbox-changedata', textbox);
  return { scene, sign, textbox };
}

const signObj = (props = { text: 'PALLET TOWN\\nShades of your journey await!' }) => ({ type: 'sign', name: 'townSign', props });

// ─── init ─────────────────────────────────────────────────────────────────────

describe('Sign init', () => {
  test('registers each sign as an interact tile', () => {
    const a = signObj();
    const b = { ...signObj(), name: 'routeSign' };
    const { scene } = setup([a, b]);

    expect(scene.interactTile).toHaveBeenCalledTimes(2);
    expect(scene.interactTile).toHaveBeenCalledWith(scene.game.config.tilemap, a, 0x00afe4);
  });

  test('a map with no signs registers nothing', () => {
    const { scene } = setup([]);
    expect(scene.interactTile).not.toHaveBeenCalled();
  });
});

// ─── interact ─────────────────────────────────────────────────────────────────

describe('Sign interact', () => {
  test('Z shows the sign text', () => {
    const { scene, textbox } = setup();
    const obj = signObj();
    scene.game.events.emit('interact-with-obj', { obj });

    expect(textbox).toHaveBeenCalledWith('PALLET TOWN\\nShades of your journey await!', obj);
  });

  test('a sign with no properties shows nothing', () => {
    const { scene, textbox } = setup();
    scene.game.events.emit('interact-with-obj', { obj: signObj({}) });
    expect(textbox).not.toHaveBeenCalled();
  });

  test('other object types are ignored', () => {
    const { scene, textbox } = setup();
    scene.game.events.emit('interact-with-obj', { obj: { type: 'npc', props: { text: 'Hi' } } });
    expect(textbox).not.toHaveBeenCalled();
  });

  test('destroy stops listening', () => {
    const { scene, sign, textbox } = setup();
    sign.destroy();
    scene.game.events.emit('interact-with-obj', { obj: signObj() });
    expect(textbox).not.toHaveBeenCalled();
  });
});
