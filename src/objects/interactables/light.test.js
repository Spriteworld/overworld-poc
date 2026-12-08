import Light from './light.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const TS = 32;

function makePointlight(x, y, color, radius, intensity, attenuation) {
  const handlers = {};
  const light = {
    x, y, color, radius, intensity, attenuation,
    setDepth: jest.fn(() => light),
    setName:  jest.fn(name => { light.name = name; return light; }),
    once:     jest.fn((evt, fn) => { handlers[evt] = fn; }),
    destroy:  () => handlers.destroy?.(),
  };
  return light;
}

function lightObj(name, x, y, props = {}) {
  return {
    name, type: 'light', x: x * TS, y: y * TS,
    properties: Object.entries(props).map(([n, value]) => ({ name: n, value })),
  };
}

function makeScene({ objs = [], nighttimeLightsOnly = false, day = true, darkness = null } = {}) {
  return {
    game: { config: { debug: { console: {}, nighttimeLightsOnly } } },
    findInteractions: jest.fn(type => (type === 'light' ? objs : [])),
    add:     { pointlight: jest.fn(makePointlight) },
    tweens:  { add: jest.fn() },
    scene:   { get: jest.fn(() => ({ time: { day } })) },
    darkness,
  };
}

function setup(opts) {
  const scene = makeScene(opts);
  const plugin = new Light(scene);
  plugin.init();
  return { scene, plugin, lights: plugin.getLights() };
}

// ─── init ─────────────────────────────────────────────────────────────────────

describe('Light init', () => {
  test('a map with no light objects has no lights', () => {
    const { scene, lights } = setup();
    expect(lights).toEqual([]);
    expect(scene.add.pointlight).not.toHaveBeenCalled();
  });

  test('creates a named pointlight per object, centred on its tile', () => {
    const { scene, lights } = setup({ objs: [lightObj('torch1', 3, 4), lightObj('torch2', 5, 6)] });

    expect(lights).toHaveLength(2);
    expect(scene.add.pointlight).toHaveBeenCalledWith(3 * TS + 16, 4 * TS + 8, '0xffffff', 100, 0.2, 0.06);
    expect(lights[0].name).toBe('torch1');
    expect(lights[0].setDepth).toHaveBeenCalledWith(9999);
  });

  test('map color/radius/intensity/attenuation are passed through', () => {
    const { scene, lights } = setup({ objs: [lightObj('lamp', 0, 0, { color: '#ff8800', radius: 40, intensity: 0.5, attenuation: 0.1 })] });
    expect(scene.add.pointlight).toHaveBeenCalledWith(16, 8, '0xff8800', 40, 0.5, 0.1);
    expect(lights[0]._darknessBase).toEqual({ radius: 40, intensity: 0.5 });
  });

  test('glow adds a looping tween to 3× radius and 2× intensity', () => {
    const { scene, lights } = setup({ objs: [lightObj('lamp', 0, 0, { radius: 50, intensity: 0.3, glow: true }), lightObj('plain', 1, 0)] });

    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    expect(scene.tweens.add).toHaveBeenCalledWith(expect.objectContaining({
      targets: lights[0], radius: 150, intensity: 0.6, yoyo: true, repeat: -1,
    }));
    expect(lights[0]._darknessGlowOn).toBe(true);
    expect(lights[1]._darknessGlowOn).toBeUndefined();
  });

  test('with a darkness overlay each light punches through it', () => {
    const darkness = { registerLight: jest.fn(() => 'spec') };
    const { lights } = setup({ objs: [lightObj('lamp', 2, 2, { radius: 50 })], darkness });

    expect(darkness.registerLight).toHaveBeenCalledTimes(1);
    expect(lights[0]._darknessSpec).toBe('spec');
    const [getX, getY, getR] = darkness.registerLight.mock.calls[0];
    lights[0].x = 99;
    expect([getX(), getY(), getR()]).toEqual([99, 2 * TS + 8, 30]);
  });

  test('a destroyed light drops out of getLights()', () => {
    const { lights } = setup({ objs: [lightObj('a', 0, 0), lightObj('b', 1, 0)] });
    const [a, b] = lights;
    a.destroy();
    expect(lights).toEqual([b]);
  });
});

// ─── nighttime-only debug toggle ──────────────────────────────────────────────

describe('Light nighttimeLightsOnly', () => {
  test('suppresses lights during the day', () => {
    const { lights } = setup({ objs: [lightObj('a', 0, 0)], nighttimeLightsOnly: true, day: true });
    expect(lights).toEqual([]);
  });

  test('lights are created at night', () => {
    const { lights } = setup({ objs: [lightObj('a', 0, 0)], nighttimeLightsOnly: true, day: false });
    expect(lights).toHaveLength(1);
  });

  test('dark maps keep their lights even during the day', () => {
    const darkness = { registerLight: jest.fn() };
    const { lights } = setup({ objs: [lightObj('a', 0, 0)], nighttimeLightsOnly: true, day: true, darkness });
    expect(lights).toHaveLength(1);
  });
});
