import { SHADER_KEYS } from '@Worlds/_base/shaders/keys.js';
import { playBattleStartTransition } from './battleTransition.js';

// The asset keys module imports the images themselves: only the keys are used.
jest.mock('@/asset-key.js', () => ({ SHADER_ASSET_KEYS: { WIPE: 'wipe', CLOSE_BARS: 'close-bars' } }));

/** A camera with Phaser's post-pipeline list calls, enough for the transition. */
function fakeCamera(existing) {
  const camera = {
    postPipelines: [...existing],
    setPostPipeline(name) { this.postPipelines.push({ name, setTexture() {}, progress: 0 }); },
    getPostPipeline(name) {
      const got = this.postPipelines.filter(p => p.name === name);
      return got.length === 1 ? got[0] : got;
    },
    removePostPipeline(p) { this.postPipelines = this.postPipelines.filter(q => q !== p && q.name !== p); },
    resetPostPipeline() { this.postPipelines = []; },
  };
  return camera;
}

describe('playBattleStartTransition', () => {
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  test("takes only its wipe off the map's camera: the time-of-day tint and weather stay for the map's wake", () => {
    const tint = { name: SHADER_KEYS.TIME_OVERLAY };
    const rain = { name: 'rain' };
    const camera = fakeCamera([tint, rain]);
    let onComplete;
    const mapScene = { cameras: { main: camera }, tweens: { addCounter: cfg => { onComplete = cfg.onComplete; } } };
    const onMidpoint = jest.fn(() => {
      expect(camera.postPipelines).toEqual([tint, rain]);
    });

    playBattleStartTransition(mapScene, { onMidpoint });
    expect(camera.postPipelines.map(p => p.name)).toEqual([SHADER_KEYS.TIME_OVERLAY, 'rain', SHADER_KEYS.GRADIENT]);
    onComplete();
    expect(onMidpoint).toHaveBeenCalledTimes(1);
  });

  test('logs its start only with debug.console.battle on', () => {
    const scene = battle => ({
      cameras: { main: fakeCamera([]) },
      tweens: { addCounter() {} },
      game: { config: { debug: { console: { battle } } } },
    });
    playBattleStartTransition(scene(false));
    expect(console.log).not.toHaveBeenCalled();
    playBattleStartTransition(scene(true), { isTrainer: true });
    expect(console.log).toHaveBeenCalledWith('[battleTransition] start', { isTrainer: true, gradientKey: 'close-bars' });
  });
});
