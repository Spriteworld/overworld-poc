jest.mock('@Objects/Darkness.js', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(function (scene) {
    this.scene           = scene;
    this.setRadius       = jest.fn();
    this.registerLight   = jest.fn((getX, getY, getRadius) => ({ getX, getY, getRadius }));
    this.unregisterLight = jest.fn();
    this.destroy         = jest.fn();
  }),
}));

// The real @Objects barrel pulls in the whole object graph; the commands only need Tile.
jest.mock('@Objects', () => ({ Tile: { WIDTH: 32, HEIGHT: 32 } }));

import Darkness from '@Objects/Darkness.js';
import darknessCmds from './darkness.js';

const TS = 32;

// ─── Factories ────────────────────────────────────────────────────────────────

/** A fake Phaser PointLight with the fields the duck-test looks for. */
function makeLight({ name = 'torch', x = 0, y = 0, radius = 100, intensity = 0.2, attenuation = 0.06, color } = {}) {
  const light = {
    name, x, y, radius, intensity, attenuation,
    color:    color ?? { setFromRGB: jest.fn() },
    destroy:  jest.fn(),
    setDepth: jest.fn(() => light),
    setName:  jest.fn(n => { light.name = n; return light; }),
  };
  return light;
}

/** A tween manager that records tweens and lets tests fire onComplete. */
function makeTweens() {
  const tweens = {
    added: [],
    add:   jest.fn(cfg => { tweens.added.push(cfg); return cfg; }),
    killTweensOf: jest.fn(),
    completeLast() { tweens.added[tweens.added.length - 1].onComplete?.(); },
  };
  return tweens;
}

function makeScene({ lights = [], others = [], darkness = null } = {}) {
  const list = [...lights, ...others];
  const scene = {
    darkness,
    cameras:  { main: { width: 640, height: 480 } },
    tweens:   makeTweens(),
    children: {
      list,
      getByName: jest.fn(n => list.find(o => o.name === n) ?? null),
    },
    add: {
      pointlight: jest.fn((x, y, color, radius, intensity, attenuation) => {
        const l = makeLight({ name: undefined, x, y, radius, intensity, attenuation });
        l.ctorColor = color;
        list.push(l);
        return l;
      }),
    },
  };
  return scene;
}

function makeRunner(scene) {
  return { _scene: scene, _step: jest.fn() };
}

/** A pre-built darkness instance (as if enabled earlier). */
function existingDarkness() {
  return new Darkness({});
}

let warnSpy;
beforeEach(() => {
  jest.clearAllMocks();
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warnSpy.mockRestore());

// ─── darkness_enable ──────────────────────────────────────────────────────────

describe('darkness_enable', () => {
  test('creates a Darkness overlay on the scene and continues', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);

    darknessCmds.darkness_enable(runner, {});

    expect(Darkness).toHaveBeenCalledWith(scene);
    expect(scene.darkness).toBeInstanceOf(Darkness);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('is idempotent: an existing overlay is kept', () => {
    const dark   = existingDarkness();
    Darkness.mockClear();
    const scene  = makeScene({ darkness: dark });
    const runner = makeRunner(scene);

    darknessCmds.darkness_enable(runner, {});

    expect(Darkness).not.toHaveBeenCalled();
    expect(scene.darkness).toBe(dark);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('registers point lights already on the scene, using 0.6 of their live radius', () => {
    const torch  = makeLight({ name: 'torch', x: 10, y: 20, radius: 50 });
    const sprite = { name: 'npc', x: 0, y: 0 }; // not a point light
    const scene  = makeScene({ lights: [torch], others: [sprite] });

    darknessCmds.darkness_enable(makeRunner(scene), {});

    expect(scene.darkness.registerLight).toHaveBeenCalledTimes(1);
    const spec = torch._darknessSpec;
    expect(spec).toBeDefined();
    torch.x = 11; torch.y = 22; torch.radius = 100;
    expect(spec.getX()).toBe(11);
    expect(spec.getY()).toBe(22);
    expect(spec.getRadius()).toBeCloseTo(60);
    expect(sprite._darknessSpec).toBeUndefined();
  });

  test('does not re-register a light that already has a darkness spec', () => {
    const torch = makeLight();
    torch._darknessSpec = 'already';
    const scene = makeScene({ lights: [torch] });

    darknessCmds.darkness_enable(makeRunner(scene), {});

    expect(scene.darkness.registerLight).not.toHaveBeenCalled();
    expect(torch._darknessSpec).toBe('already');
  });

  test('tolerates a scene without a children list', () => {
    const scene = makeScene();
    delete scene.children;
    const runner = makeRunner(scene);

    expect(() => darknessCmds.darkness_enable(runner, {})).not.toThrow();
    expect(runner._step).toHaveBeenCalled();
  });

  test('with a radius in tiles, tweens to it and continues only when the tween completes', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);

    darknessCmds.darkness_enable(runner, { radius: 3, duration: 400 });

    const [px, dur, done] = scene.darkness.setRadius.mock.calls[0];
    expect(px).toBe(3 * TS);
    expect(dur).toBe(400);
    expect(runner._step).not.toHaveBeenCalled();
    done();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('pixels:true takes the radius as raw pixels; duration defaults to 0', () => {
    const scene = makeScene();

    darknessCmds.darkness_enable(makeRunner(scene), { radius: 72, pixels: true });

    expect(scene.darkness.setRadius).toHaveBeenCalledWith(72, 0, expect.any(Function));
  });

  test('a non-numeric radius is ignored', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);

    darknessCmds.darkness_enable(runner, { radius: '3' });

    expect(scene.darkness.setRadius).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── darkness_disable ─────────────────────────────────────────────────────────

describe('darkness_disable', () => {
  test('without darkness on the scene, just continues', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);

    darknessCmds.darkness_disable(runner, {});

    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('instantly destroys the overlay and clears scene.darkness', () => {
    const dark   = existingDarkness();
    const scene  = makeScene({ darkness: dark });
    const runner = makeRunner(scene);

    darknessCmds.darkness_disable(runner, {});

    expect(dark.setRadius).not.toHaveBeenCalled();
    expect(dark.destroy).toHaveBeenCalledTimes(1);
    expect(scene.darkness).toBeNull();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('with a duration, widens the radius past the camera first, then tears down', () => {
    const dark   = existingDarkness();
    const scene  = makeScene({ darkness: dark });
    const runner = makeRunner(scene);

    darknessCmds.darkness_disable(runner, { duration: 800 });

    const [px, dur, done] = dark.setRadius.mock.calls[0];
    expect(px).toBe(640 * 1.5); // max(640, 480) * 1.5
    expect(dur).toBe(800);
    expect(dark.destroy).not.toHaveBeenCalled();
    expect(scene.darkness).toBe(dark);
    expect(runner._step).not.toHaveBeenCalled();

    done();
    expect(dark.destroy).toHaveBeenCalledTimes(1);
    expect(scene.darkness).toBeNull();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── darkness_set_radius ──────────────────────────────────────────────────────

describe('darkness_set_radius', () => {
  test('warns and continues when no darkness is active', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);

    darknessCmds.darkness_set_radius(runner, { radius: 2 });

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('no darkness'));
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('warns and continues when radius is missing', () => {
    const dark   = existingDarkness();
    const scene  = makeScene({ darkness: dark });
    const runner = makeRunner(scene);

    darknessCmds.darkness_set_radius(runner, {});

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('missing "radius"'));
    expect(dark.setRadius).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('tweens to the radius in tiles and continues on completion', () => {
    const dark   = existingDarkness();
    const scene  = makeScene({ darkness: dark });
    const runner = makeRunner(scene);

    darknessCmds.darkness_set_radius(runner, { radius: 1.5, duration: 250 });

    const [px, dur, done] = dark.setRadius.mock.calls[0];
    expect(px).toBe(1.5 * TS);
    expect(dur).toBe(250);
    expect(runner._step).not.toHaveBeenCalled();
    done();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('pixels:true passes the raw radius', () => {
    const dark = existingDarkness();
    darknessCmds.darkness_set_radius(makeRunner(makeScene({ darkness: dark })), { radius: 40, pixels: true });
    expect(dark.setRadius).toHaveBeenCalledWith(40, 0, expect.any(Function));
  });
});

// ─── add_light ────────────────────────────────────────────────────────────────

describe('add_light', () => {
  test('warns and continues without a name', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);

    darknessCmds.add_light(runner, { x: 1, y: 1 });

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('missing "name"'));
    expect(scene.add.pointlight).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('refuses a name that is already in use', () => {
    const scene  = makeScene({ lights: [makeLight({ name: 'torch' })] });
    const runner = makeRunner(scene);

    darknessCmds.add_light(runner, { name: 'torch' });

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('already in use'));
    expect(scene.add.pointlight).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('places the light at the tile centre, 1/4 down, with defaults', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);

    darknessCmds.add_light(runner, { name: 'lamp', x: 2, y: 3 });

    expect(scene.add.pointlight).toHaveBeenCalledWith(
      2 * TS + TS / 2, 3 * TS + TS / 4, 0xffffff, 100, 0.2, 0.06,
    );
    const light = scene.add.pointlight.mock.results[0].value;
    expect(light.setDepth).toHaveBeenCalledWith(9999);
    expect(light.name).toBe('lamp');
    expect(light._darknessBase).toEqual({ radius: 100, intensity: 0.2 });
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('x/y default to tile 0,0', () => {
    const scene = makeScene();
    darknessCmds.add_light(makeRunner(scene), { name: 'lamp' });
    expect(scene.add.pointlight).toHaveBeenCalledWith(TS / 2, TS / 4, 0xffffff, 100, 0.2, 0.06);
  });

  test('pixels:true uses raw coordinates and custom radius/intensity/attenuation', () => {
    const scene = makeScene();

    darknessCmds.add_light(makeRunner(scene), {
      name: 'lamp', x: 7, y: 9, pixels: true, radius: 60, intensity: 0.5, attenuation: 0.1,
    });

    expect(scene.add.pointlight).toHaveBeenCalledWith(7, 9, 0xffffff, 60, 0.5, 0.1);
  });

  test.each([
    ['#ff8800', 0xff8800],
    ['0x00FF00', 0x00ff00],
    ['0000ff', 0x0000ff],
    [0x1abcdef, 0xabcdef], // numbers are masked to 24 bits
    ['#fff', 0xffffff],     // shorthand is not accepted → default white
    ['nope', 0xffffff],
  ])('color %p becomes %p', (color, expected) => {
    const scene = makeScene();
    darknessCmds.add_light(makeRunner(scene), { name: 'lamp', color });
    expect(scene.add.pointlight.mock.calls[0][2]).toBe(expected);
  });

  test('glow:true starts a yoyo pulse tween from the base radius/intensity', () => {
    const scene = makeScene();

    darknessCmds.add_light(makeRunner(scene), { name: 'lamp', radius: 80, intensity: 0.4, glow: true });

    const light = scene.add.pointlight.mock.results[0].value;
    expect(light._darknessGlowOn).toBe(true);
    expect(scene.tweens.add).toHaveBeenCalledWith(expect.objectContaining({
      targets: light, radius: 240, intensity: 0.8, yoyo: true, repeat: -1, duration: 5000,
    }));
  });

  test('registers with an active darkness overlay, tracking the live position', () => {
    const dark  = existingDarkness();
    const scene = makeScene({ darkness: dark });

    darknessCmds.add_light(makeRunner(scene), { name: 'lamp', x: 1, y: 1, radius: 50 });

    const light = scene.add.pointlight.mock.results[0].value;
    expect(dark.registerLight).toHaveBeenCalledTimes(1);
    light.x = 5; light.y = 6; light.radius = 10;
    expect(light._darknessSpec.getX()).toBe(5);
    expect(light._darknessSpec.getY()).toBe(6);
    expect(light._darknessSpec.getRadius()).toBeCloseTo(6);
  });

  test('without darkness, no registration happens', () => {
    const scene = makeScene();
    darknessCmds.add_light(makeRunner(scene), { name: 'lamp' });
    const light = scene.add.pointlight.mock.results[0].value;
    expect(light._darknessSpec).toBeUndefined();
  });
});

// ─── remove_light ─────────────────────────────────────────────────────────────

describe('remove_light', () => {
  test('warns and continues without a name', () => {
    const runner = makeRunner(makeScene());
    darknessCmds.remove_light(runner, {});
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('missing "name"'));
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('warns and continues when the name is unknown', () => {
    const runner = makeRunner(makeScene());
    darknessCmds.remove_light(runner, { name: 'ghost' });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('"ghost" not found'));
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('does not destroy a named object that is not a point light', () => {
    const sprite = { name: 'npc', destroy: jest.fn() };
    const runner = makeRunner(makeScene({ others: [sprite] }));

    darknessCmds.remove_light(runner, { name: 'npc' });

    expect(sprite.destroy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('unregisters from darkness, kills tweens and destroys the light', () => {
    const dark  = existingDarkness();
    const torch = makeLight({ name: 'torch' });
    torch._darknessSpec = 'spec-1';
    const scene  = makeScene({ lights: [torch], darkness: dark });
    const runner = makeRunner(scene);

    darknessCmds.remove_light(runner, { name: 'torch' });

    expect(dark.unregisterLight).toHaveBeenCalledWith('spec-1');
    expect(torch._darknessSpec).toBeNull();
    expect(scene.tweens.killTweensOf).toHaveBeenCalledWith(torch);
    expect(torch.destroy).toHaveBeenCalledTimes(1);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('a light with no darkness spec is still destroyed', () => {
    const torch = makeLight({ name: 'torch' });
    const scene = makeScene({ lights: [torch], darkness: existingDarkness() });

    darknessCmds.remove_light(makeRunner(scene), { name: 'torch' });

    expect(scene.darkness.unregisterLight).not.toHaveBeenCalled();
    expect(torch.destroy).toHaveBeenCalled();
  });
});

// ─── set_light ────────────────────────────────────────────────────────────────

describe('set_light', () => {
  test('warns and continues without a name', () => {
    const runner = makeRunner(makeScene());
    darknessCmds.set_light(runner, { radius: 10 });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('missing "name"'));
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('warns and continues when the light is unknown', () => {
    const runner = makeRunner(makeScene());
    darknessCmds.set_light(runner, { name: 'ghost', radius: 10 });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('"ghost" not found'));
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('without a duration, numeric fields are applied instantly', () => {
    const torch  = makeLight({ name: 'torch' });
    const scene  = makeScene({ lights: [torch] });
    const runner = makeRunner(scene);

    darknessCmds.set_light(runner, { name: 'torch', radius: 40, intensity: 0.9, attenuation: 0.2 });

    expect(scene.tweens.killTweensOf).toHaveBeenCalledWith(torch);
    expect(torch).toMatchObject({ radius: 40, intensity: 0.9, attenuation: 0.2 });
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('non-numeric fields are ignored', () => {
    const torch = makeLight({ name: 'torch', radius: 100 });
    darknessCmds.set_light(makeRunner(makeScene({ lights: [torch] })), { name: 'torch', radius: '40' });
    expect(torch.radius).toBe(100);
  });

  test('with a duration, tweens the numeric fields and continues on completion', () => {
    const torch  = makeLight({ name: 'torch' });
    const scene  = makeScene({ lights: [torch] });
    const runner = makeRunner(scene);

    darknessCmds.set_light(runner, { name: 'torch', radius: 40, duration: 300 });

    expect(scene.tweens.add).toHaveBeenCalledWith(expect.objectContaining({
      targets: torch, radius: 40, duration: 300, ease: 'Quad.easeOut',
    }));
    expect(scene.tweens.added[0]).not.toHaveProperty('intensity');
    expect(runner._step).not.toHaveBeenCalled();
    scene.tweens.completeLast();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('a duration with no numeric change continues immediately', () => {
    const torch  = makeLight({ name: 'torch' });
    const scene  = makeScene({ lights: [torch] });
    const runner = makeRunner(scene);

    darknessCmds.set_light(runner, { name: 'torch', duration: 300 });

    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  describe('color', () => {
    test('uses color.setFromRGB when available', () => {
      const torch = makeLight({ name: 'torch' });
      darknessCmds.set_light(makeRunner(makeScene({ lights: [torch] })), { name: 'torch', color: '#102030' });
      expect(torch.color.setFromRGB).toHaveBeenCalledWith({ r: 0x10, g: 0x20, b: 0x30 });
    });

    test('falls back to color.setTo', () => {
      const torch = makeLight({ name: 'torch', color: { setTo: jest.fn() } });
      darknessCmds.set_light(makeRunner(makeScene({ lights: [torch] })), { name: 'torch', color: 'ff0080' });
      expect(torch.color.setTo).toHaveBeenCalledWith(0xff, 0x00, 0x80);
    });

    test('falls back to assigning r/g/b directly', () => {
      const torch = makeLight({ name: 'torch', color: { r: 0, g: 0, b: 0 } });
      darknessCmds.set_light(makeRunner(makeScene({ lights: [torch] })), { name: 'torch', color: 0x0a0b0c });
      expect(torch.color).toEqual({ r: 10, g: 11, b: 12 });
    });

    test('an invalid color is ignored', () => {
      const torch = makeLight({ name: 'torch' });
      darknessCmds.set_light(makeRunner(makeScene({ lights: [torch] })), { name: 'torch', color: 'red' });
      expect(torch.color.setFromRGB).not.toHaveBeenCalled();
    });
  });

  describe('glow', () => {
    /** A torch that add_light set glowing (base radius 100, intensity 0.2). */
    function glowingTorch(scene) {
      darknessCmds.add_light(makeRunner(scene), { name: 'torch', glow: true });
      const light = scene.add.pointlight.mock.results[0].value;
      scene.tweens.add.mockClear();
      scene.tweens.added.length = 0;
      return light;
    }

    test('stopping a glow snaps radius/intensity back to the base before applying changes', () => {
      const scene = makeScene();
      const torch = glowingTorch(scene);
      torch.radius = 250; torch.intensity = 0.37; // mid-pulse

      darknessCmds.set_light(makeRunner(scene), { name: 'torch', glow: false, attenuation: 0.3 });

      expect(torch.radius).toBe(100);
      expect(torch.intensity).toBe(0.2);
      expect(torch.attenuation).toBe(0.3);
      expect(torch._darknessGlowOn).toBe(false);
      expect(scene.tweens.add).not.toHaveBeenCalled();
    });

    test('omitting glow restores a running glow, based on the new values', () => {
      const scene = makeScene();
      const torch = glowingTorch(scene);

      darknessCmds.set_light(makeRunner(scene), { name: 'torch', radius: 50, intensity: 0.1 });

      expect(torch._darknessGlowOn).toBe(true);
      expect(torch._darknessBase).toEqual({ radius: 50, intensity: 0.1 });
      expect(scene.tweens.add).toHaveBeenCalledWith(expect.objectContaining({
        targets: torch, radius: 150, intensity: 0.2, yoyo: true, repeat: -1,
      }));
    });

    test('with a duration, the glow restarts only after the set tween completes', () => {
      const scene  = makeScene();
      const torch  = glowingTorch(scene);
      const runner = makeRunner(scene);

      darknessCmds.set_light(runner, { name: 'torch', radius: 60, duration: 200 });

      expect(scene.tweens.add).toHaveBeenCalledTimes(1);
      expect(torch._darknessGlowOn).toBe(false);
      torch.radius = 60; // the tween reached its target
      scene.tweens.completeLast();

      expect(scene.tweens.add).toHaveBeenCalledTimes(2);
      expect(scene.tweens.added[1]).toMatchObject({ radius: 180, yoyo: true });
      expect(torch._darknessGlowOn).toBe(true);
      expect(runner._step).toHaveBeenCalledTimes(1);
    });

    test('glow:true starts a pulse on a light that was not glowing', () => {
      const torch = makeLight({ name: 'torch', radius: 30, intensity: 0.5 });
      const scene = makeScene({ lights: [torch] });

      darknessCmds.set_light(makeRunner(scene), { name: 'torch', glow: true });

      expect(torch._darknessGlowOn).toBe(true);
      expect(scene.tweens.add).toHaveBeenCalledWith(expect.objectContaining({ radius: 90, intensity: 1 }));
    });

    test('a light that never glowed keeps its current values when tweens are stopped', () => {
      const torch = makeLight({ name: 'torch', radius: 77 });
      torch._darknessBase = { radius: 10, intensity: 0.1 };
      const scene = makeScene({ lights: [torch] });

      darknessCmds.set_light(makeRunner(scene), { name: 'torch' });

      expect(torch.radius).toBe(77);
      expect(scene.tweens.add).not.toHaveBeenCalled();
    });
  });
});
