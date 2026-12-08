// Unit tests for control.js with a fake runner. End-to-end parallel behaviour
// (real child ScriptRunners, abort handling, nesting) lives in ../index.test.js.

import control from './control.js';

// ─── Factories ────────────────────────────────────────────────────────────────

/** A fake runner whose constructor records the child runners it spawns. */
function makeRunner({ template = null, owner = null } = {}) {
  const children = [];
  class FakeRunner {
    constructor(scene, cmds, options) {
      this.scene = scene;
      this.cmds = cmds;
      this.options = options;
      this.run = jest.fn(done => { this.done = done; });
      children.push(this);
    }
  }
  const runner = Object.create(FakeRunner.prototype);
  Object.assign(runner, {
    _scene: { mapVars: {} },
    _owner: owner,
    _step: jest.fn(),
    _branch: jest.fn(),
    _resolveTemplate: jest.fn(() => template),
  });
  return { runner, children };
}

// ─── parallel ─────────────────────────────────────────────────────────────────

describe('parallel', () => {
  test('spawns one child runner per branch on the same scene', () => {
    const { runner, children } = makeRunner({ owner: 'Oak' });
    const branches = [[{ cmd: 'a' }], [{ cmd: 'b' }, { cmd: 'c' }]];
    control.parallel(runner, { cmd: 'parallel', branches });

    expect(children).toHaveLength(2);
    expect(children.map(c => c.cmds)).toEqual(branches);
    children.forEach(c => {
      expect(c.scene).toBe(runner._scene);
      expect(c.options).toEqual({ child: true, owner: 'Oak' });
      expect(c.run).toHaveBeenCalledWith(expect.any(Function));
    });
  });

  test('passes each child a copy of its branch, not the branch itself', () => {
    const { runner, children } = makeRunner();
    const branch = [{ cmd: 'a' }];
    control.parallel(runner, { cmd: 'parallel', branches: [branch] });
    expect(children[0].cmds).not.toBe(branch);
  });

  test('continues only after every branch has finished', () => {
    const { runner, children } = makeRunner();
    control.parallel(runner, { cmd: 'parallel', branches: [[], [], []] });
    children[2].done();
    children[0].done();
    expect(runner._step).not.toHaveBeenCalled();
    children[1].done();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('a non-array branch runs as an empty child', () => {
    const { runner, children } = makeRunner();
    control.parallel(runner, { cmd: 'parallel', branches: ['junk'] });
    expect(children[0].cmds).toEqual([]);
  });

  test.each([
    ['an empty list', []],
    ['no branches',   undefined],
    ['a non-array',   'nope'],
  ])('with %s it continues straight away', (_label, branches) => {
    const { runner, children } = makeRunner();
    control.parallel(runner, { cmd: 'parallel', branches });
    expect(children).toHaveLength(0);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── call_script ──────────────────────────────────────────────────────────────

describe('call_script', () => {
  test('branches into the normalized template', () => {
    const template = [{ type: 'class', propertytype: 'cmd-text', value: { text: 'Hi' } }];
    const { runner } = makeRunner({ template });
    control.call_script(runner, { cmd: 'call_script', script: 'Greeting' });

    expect(runner._resolveTemplate).toHaveBeenCalledWith('Greeting');
    expect(runner._branch).toHaveBeenCalledWith([{ cmd: 'text', text: 'Hi' }]);
  });

  test('works on a deep copy so the stored template is never modified', () => {
    const template = [{ cmd: 'if_flag', key: 'a', then: [{ type: 'class', propertytype: 'cmd-wait', value: {} }] }];
    const snapshot = structuredClone(template);
    const { runner } = makeRunner({ template });
    control.call_script(runner, { cmd: 'call_script', script: 'T' });

    expect(template).toEqual(snapshot);
    expect(runner._branch.mock.calls[0][0][0].then).toEqual([{ cmd: 'wait' }]);
  });

  test('continues when the template cannot be found', () => {
    const { runner } = makeRunner();
    control.call_script(runner, { cmd: 'call_script', script: 'Missing' });
    expect(runner._branch).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('copies object args into mapVars', () => {
    const { runner } = makeRunner({ template: [] });
    runner._scene.mapVars = { keep: 1, who: 'old' };
    control.call_script(runner, { cmd: 'call_script', script: 'T', args: { who: 'Brock', badge: 'boulder' } });
    expect(runner._scene.mapVars).toEqual({ keep: 1, who: 'Brock', badge: 'boulder' });
  });

  test('parses JSON string args', () => {
    const { runner } = makeRunner({ template: [] });
    control.call_script(runner, { cmd: 'call_script', script: 'T', args: '{"n": 3}' });
    expect(runner._scene.mapVars).toEqual({ n: 3 });
  });

  test('ignores malformed JSON args but still runs the template', () => {
    const { runner } = makeRunner({ template: [{ cmd: 'wait' }] });
    control.call_script(runner, { cmd: 'call_script', script: 'T', args: '{oops' });
    expect(runner._scene.mapVars).toEqual({});
    expect(runner._branch).toHaveBeenCalledWith([{ cmd: 'wait' }]);
  });

  test('applies args even when the template is missing', () => {
    const { runner } = makeRunner();
    control.call_script(runner, { cmd: 'call_script', script: 'Missing', args: { a: 1 } });
    expect(runner._scene.mapVars).toEqual({ a: 1 });
  });
});
