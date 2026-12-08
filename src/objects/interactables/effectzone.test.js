jest.mock('@Worlds/_base/shaders/keys.js', () => ({
  SHADER_KEYS: { HEAVY_RAIN: 'HeavyRain', HEAVY_SNOW: 'HeavySnow' },
}));

// Each weather class records its construction and exposes zone-mask pipelines.
function mockFxClass(variants) {
  const Cls = jest.fn().mockImplementation(function (scene, cfg) {
    this.scene    = scene;
    this.cfg      = cfg;
    this.pipeline = { setZoneMask: jest.fn() };
  });
  return { __esModule: true, default: Cls, ...variants };
}
jest.mock('@Objects/RainFx.js', () => {
  const m = mockFxClass({ RAIN_VARIANTS: { light_rain: { v: 'light_rain' }, heavy_rain: { v: 'heavy_rain' } } });
  // Rain also has a puddle pipeline that takes the mask.
  const Base = m.default.getMockImplementation();
  m.default.mockImplementation(function (...args) {
    Base.apply(this, args);
    this._puddlePipeline = { setZoneMask: jest.fn() };
  });
  return m;
});
jest.mock('@Objects/FogFx.js',       () => mockFxClass({ FOG_VARIANTS:       { fog: { v: 'fog' }, light_fog: { v: 'light_fog' } } }));
jest.mock('@Objects/SandstormFx.js', () => mockFxClass({ SANDSTORM_VARIANTS: { sandstorm: { v: 'sandstorm' } } }));
jest.mock('@Objects/SnowFx.js',      () => mockFxClass({ SNOW_VARIANTS:      { snow: { v: 'snow' }, heavy_snow: { v: 'heavy_snow' } } }));
jest.mock('@Objects/SunlightFx.js',  () => mockFxClass({ SUNLIGHT_VARIANTS:  { harsh_sunlight: { v: 'harsh_sunlight' } } }));
jest.mock('@Objects/Darkness.js', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(function () {
    this.setZoneMask   = jest.fn();
    this.registerLight = jest.fn(() => 'spec');
  }),
}));

import EffectZone from './effectzone.js';
import RainFx from '@Objects/RainFx.js';
import FogFx from '@Objects/FogFx.js';
import SandstormFx from '@Objects/SandstormFx.js';
import SnowFx from '@Objects/SnowFx.js';
import SunlightFx from '@Objects/SunlightFx.js';
import Darkness from '@Objects/Darkness.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const TS = 32;

function zone(effectType, x, y, w, h, extra = {}) {
  const { feather, ...rest } = extra;
  const props = [];
  if (effectType !== undefined) props.push({ name: 'effect_type', value: effectType });
  if (feather !== undefined)    props.push({ name: 'feather', value: feather });
  return { type: 'effect_zone', x: x * TS, y: y * TS, width: w * TS, height: h * TS, properties: props, ...rest };
}

function makeGraphics() {
  const g = {};
  for (const fn of ['fillStyle', 'fillRect', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'fillPath', 'setAlpha', 'destroy']) {
    g[fn] = jest.fn(() => g);
  }
  return g;
}

function makeScene({ zones = [], lights = null, existing = {} } = {}) {
  const textures = new Set();
  const gfx = [];
  const rts = [];
  return {
    sys:    { settings: { key: 'Route1' } },
    config: { tilemap: { width: 20, height: 15, widthInPixels: 20 * TS, heightInPixels: 15 * TS } },
    findInteractions: jest.fn(type => (type === 'effect_zone' ? zones : [])),
    make:   { graphics: jest.fn(() => { const g = makeGraphics(); gfx.push(g); return g; }) },
    add: {
      renderTexture: jest.fn((x, y, w, h) => {
        const rt = {
          w, h,
          setVisible:  jest.fn(),
          draw:        jest.fn(),
          saveTexture: jest.fn(key => textures.add(key)),
          destroy:     jest.fn(),
        };
        rts.push(rt);
        return rt;
      }),
    },
    textures: {
      exists: jest.fn(key => textures.has(key)),
      remove: jest.fn(key => textures.delete(key)),
    },
    mapPlugins: lights ? { light: { getLights: () => lights } } : {},
    ...existing,
    _textures: textures,
    _gfx: gfx,
    _rts: rts,
  };
}

function setup(opts) {
  const scene = makeScene(opts);
  const plugin = new EffectZone(scene);
  plugin.init();
  return { scene, plugin };
}

const MAP_W = 20 * TS, MAP_H = 15 * TS;

beforeEach(() => {
  [RainFx, FogFx, SandstormFx, SnowFx, SunlightFx, Darkness].forEach(c => c.mockClear());
});

// ─── zone grouping ────────────────────────────────────────────────────────────

describe('EffectZone init', () => {
  test('a map with no effect zones builds nothing', () => {
    const { scene } = setup();
    expect(scene.make.graphics).not.toHaveBeenCalled();
  });

  test('zones without an effect_type or with an unknown one are ignored', () => {
    const { scene } = setup({ zones: [zone(undefined, 0, 0, 2, 2), zone('lava', 0, 0, 2, 2)] });
    expect(scene.make.graphics).not.toHaveBeenCalled();
  });

  test('several zones of one effect share one mask and one effect', () => {
    const { scene } = setup({ zones: [zone('light_rain', 0, 0, 2, 2), zone('light_rain', 10, 5, 3, 1)] });

    expect(RainFx).toHaveBeenCalledTimes(1);
    expect(scene._rts).toHaveLength(1);
    expect(scene._gfx[0].fillRect).toHaveBeenCalledTimes(2);
  });

  test('different effects each get their own mask', () => {
    const { scene } = setup({ zones: [zone('light_rain', 0, 0, 2, 2), zone('fog', 5, 5, 2, 2)] });

    expect(scene._textures).toEqual(new Set(['_zone_mask_Route1_light_rain', '_zone_mask_Route1_fog']));
  });
});

// ─── weather effects ──────────────────────────────────────────────────────────

describe('EffectZone weather', () => {
  test.each([
    ['light_rain',     RainFx,      'rainFx',      { v: 'light_rain' }],
    ['heavy_rain',     RainFx,      'heavyRainFx', { v: 'heavy_rain', shaderKey: 'HeavyRain' }],
    ['fog',            FogFx,       'fogFx',       { v: 'fog' }],
    ['light_fog',      FogFx,       'fogFx',       { v: 'light_fog' }],
    ['sandstorm',      SandstormFx, 'sandstormFx', { v: 'sandstorm' }],
    ['snow',           SnowFx,      'snowFx',      { v: 'snow' }],
    ['heavy_snow',     SnowFx,      'heavySnowFx', { v: 'heavy_snow', shaderKey: 'HeavySnow' }],
    ['harsh_sunlight', SunlightFx,  'sunlightFx',  { v: 'harsh_sunlight' }],
  ])('%s builds its effect masked to the zone', (type, Cls, sceneKey, cfg) => {
    const { scene } = setup({ zones: [zone(type, 0, 0, 2, 2)] });

    expect(Cls).toHaveBeenCalledWith(scene, cfg);
    const fx = Cls.mock.instances[0];
    expect(scene[sceneKey]).toBe(fx);
    expect(fx.pipeline.setZoneMask).toHaveBeenCalledWith(`_zone_mask_Route1_${type}`, MAP_W, MAP_H);
  });

  test('rain masks its puddle pipeline too', () => {
    const { scene } = setup({ zones: [zone('light_rain', 0, 0, 2, 2)] });
    expect(scene.rainFx._puddlePipeline.setZoneMask).toHaveBeenCalledWith('_zone_mask_Route1_light_rain', MAP_W, MAP_H);
  });

  test('an effect the map already has (map-wide weather) is not added again', () => {
    const existingRain = { pre: true };
    const { scene } = setup({ zones: [zone('light_rain', 0, 0, 2, 2)], existing: { rainFx: existingRain } });

    expect(RainFx).not.toHaveBeenCalled();
    expect(scene.rainFx).toBe(existingRain);
    expect(scene.make.graphics).not.toHaveBeenCalled();
  });

  test('fog and light_fog share the fog slot: only the first is built', () => {
    setup({ zones: [zone('fog', 0, 0, 2, 2), zone('light_fog', 5, 5, 2, 2)] });
    expect(FogFx).toHaveBeenCalledTimes(1);
    expect(FogFx.mock.calls[0][1]).toEqual({ v: 'fog' });
  });
});

// ─── darkness ─────────────────────────────────────────────────────────────────

describe('EffectZone darkness', () => {
  test('builds a zone-masked Darkness overlay', () => {
    const { scene } = setup({ zones: [zone('darkness', 0, 0, 4, 4)] });

    expect(Darkness).toHaveBeenCalledWith(scene);
    expect(scene.darkness.setZoneMask).toHaveBeenCalledWith('_zone_mask_Route1_darkness', MAP_W, MAP_H);
  });

  test('registers the map\'s existing lights that are not yet registered', () => {
    const lit  = { x: 10, y: 20, radius: 50 };
    const done = { x: 0, y: 0, radius: 10, _darknessSpec: 'old' };
    const { scene } = setup({ zones: [zone('darkness', 0, 0, 4, 4)], lights: [lit, done] });

    expect(scene.darkness.registerLight).toHaveBeenCalledTimes(1);
    expect(lit._darknessSpec).toBe('spec');
    expect(done._darknessSpec).toBe('old');
    const [getX, getY, getR] = scene.darkness.registerLight.mock.calls[0];
    expect([getX(), getY(), getR()]).toEqual([10, 20, 30]);
  });

  test('a map that is already dark keeps its overlay', () => {
    const dark = { pre: true };
    const { scene } = setup({ zones: [zone('darkness', 0, 0, 4, 4)], existing: { darkness: dark } });
    expect(Darkness).not.toHaveBeenCalled();
    expect(scene.darkness).toBe(dark);
  });
});

// ─── mask ─────────────────────────────────────────────────────────────────────

describe('EffectZone mask', () => {
  test('is one pixel per tile, hidden, with rect zones in tile units', () => {
    const { scene } = setup({ zones: [zone('snow', 3, 4, 5, 2)] });
    const [g] = scene._gfx;
    const [rt] = scene._rts;

    expect(scene.add.renderTexture).toHaveBeenCalledWith(0, 0, 20, 15);
    expect(rt.setVisible).toHaveBeenCalledWith(false);
    expect(g.fillStyle).toHaveBeenCalledWith(0xffffff, 1);
    expect(g.fillRect).toHaveBeenCalledWith(3, 4, 5, 2);
    expect(rt.draw).toHaveBeenCalledTimes(1);
    expect(rt.draw).toHaveBeenCalledWith(g, 0, 0);
    expect(rt.saveTexture).toHaveBeenCalledWith('_zone_mask_Route1_snow');
    expect(g.destroy).toHaveBeenCalled();
  });

  test('polygon zones are traced in tile units', () => {
    const tri = zone('snow', 2, 2, 0, 0, { polygon: [{ x: 0, y: 0 }, { x: 64, y: 0 }, { x: 0, y: 96 }] });
    const { scene } = setup({ zones: [tri] });
    const [g] = scene._gfx;

    expect(g.fillRect).not.toHaveBeenCalled();
    expect(g.moveTo).toHaveBeenCalledWith(2, 2);
    expect(g.lineTo.mock.calls).toEqual([[4, 2], [2, 5]]);
    expect(g.closePath).toHaveBeenCalled();
    expect(g.fillPath).toHaveBeenCalled();
  });

  test('feather draws 8 offset copies per ring before the solid fill', () => {
    const { scene } = setup({ zones: [zone('snow', 0, 0, 2, 2, { feather: 2 })] });
    const [rt] = scene._rts;
    const [g] = scene._gfx;

    expect(rt.draw).toHaveBeenCalledTimes(2 * 8 + 1);
    expect(rt.draw).toHaveBeenLastCalledWith(g, 0, 0);
    expect(g.setAlpha.mock.calls.map(c => c[0])).toEqual([0.125, 0.25, 1]);
    // Outer ring first, spread 1.5 px per ring: first copy at angle 0.
    expect(rt.draw.mock.calls[0]).toEqual([g, 3, 0]);
  });

  test('a stale mask texture from an earlier visit is replaced', () => {
    const scene = makeScene({ zones: [zone('snow', 0, 0, 2, 2)] });
    scene._textures.add('_zone_mask_Route1_snow');
    new EffectZone(scene).init();
    expect(scene.textures.remove).toHaveBeenCalledWith('_zone_mask_Route1_snow');
  });
});

// ─── destroy ──────────────────────────────────────────────────────────────────

describe('EffectZone destroy', () => {
  test('removes the mask textures and render textures', () => {
    const { scene, plugin } = setup({ zones: [zone('snow', 0, 0, 2, 2), zone('fog', 5, 5, 2, 2)] });
    plugin.destroy();

    expect(scene._textures.size).toBe(0);
    scene._rts.forEach(rt => expect(rt.destroy).toHaveBeenCalled());
    expect(plugin._maskRTs).toEqual([]);
    expect(plugin._maskKeys).toEqual([]);
  });

  test('destroy without init is safe', () => {
    expect(() => new EffectZone(makeScene()).destroy()).not.toThrow();
  });
});
