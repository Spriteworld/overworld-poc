// StateMachine: named states with onEnter / onUpdate / onExit hooks bound to an owner, and changes requested
// while a change is running (from inside a hook) queued and applied one per update().
import StateMachine from './StateMachine.js';

/** A machine over a fresh owner, with every hook call logged as 'enter:A' / 'update:A' / 'exit:A'. */
function makeMachine(names = ['IDLE', 'MOVE', 'JUMP'], owner = {}) {
  const log = [];
  const sm = new StateMachine(owner, 'test');
  for (const name of names) {
    sm.addState(name, {
      onEnter: () => log.push(`enter:${name}`),
      onUpdate: () => log.push(`update:${name}`),
      onExit: () => log.push(`exit:${name}`),
    });
  }
  return { sm, log, owner };
}

let logSpy;
let warnSpy;
beforeEach(() => {
  logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { logSpy.mockRestore(); warnSpy.mockRestore(); });

// ─── Construction and registration ────────────────────────────────────────────

describe('construction', () => {
  test('starts with no state', () => {
    const sm = new StateMachine({});
    expect(sm.currentState).toBeNull();
    expect(sm.previousState).toBeNull();
    expect(sm.isCurrentState('IDLE')).toBe(false);
  });

  test('uses the given id, or a unique generated one', () => {
    expect(new StateMachine({}, 'player').id).toBe('player');
    const a = new StateMachine({});
    const b = new StateMachine({});
    expect(a.id).not.toBe(b.id);
  });

  test('addState chains and accepts states without hooks', () => {
    const sm = new StateMachine({});
    expect(sm.addState('A').addState('B', {})).toBe(sm);
    sm.setState('A');
    sm.update(16);
    sm.setState('B');
    expect(sm.isCurrentState('B')).toBe(true);
  });
});

// ─── Transitions ──────────────────────────────────────────────────────────────

describe('setState', () => {
  test('a throwing hook does not leave the machine stuck mid-change', () => {
    const sm = new StateMachine({}, 'test');
    const log = [];
    sm.addState('IDLE', { onEnter: () => log.push('enter:IDLE') });
    sm.addState('BROKEN', { onEnter: () => { throw new Error('boom'); } });
    expect(() => sm.setState('BROKEN')).toThrow('boom');
    expect(sm.isChangingState).toBe(false);
    sm.setState('IDLE');
    expect(sm.isCurrentState('IDLE')).toBe(true);
    expect(log).toEqual(['enter:IDLE']);
  });

  test('enters the first state without an exit', () => {
    const { sm, log } = makeMachine();
    sm.setState('IDLE');
    expect(log).toEqual(['enter:IDLE']);
    expect(sm.isCurrentState('IDLE')).toBe(true);
    expect(sm.previousState).toBeNull();
  });

  test('exits the old state before entering the new one and remembers the previous state', () => {
    const { sm, log } = makeMachine();
    sm.setState('IDLE');
    sm.setState('MOVE');
    expect(log).toEqual(['enter:IDLE', 'exit:IDLE', 'enter:MOVE']);
    expect(sm.currentState.name).toBe('MOVE');
    expect(sm.previousState.name).toBe('IDLE');
  });

  test('ignores a change to the current state', () => {
    const { sm, log } = makeMachine();
    sm.setState('IDLE');
    sm.setState('IDLE');
    expect(log).toEqual(['enter:IDLE']);
  });

  test('ignores an unknown state', () => {
    const { sm, log } = makeMachine();
    sm.setState('IDLE');
    sm.setState('FLY');
    expect(log).toEqual(['enter:IDLE']);
    expect(sm.isCurrentState('IDLE')).toBe(true);
  });

  test('hooks run with the owner as this', () => {
    const owner = { name: 'player', seen: [] };
    const sm = new StateMachine(owner);
    sm.addState('A', {
      onEnter() { this.seen.push(`enter ${this.name}`); },
      onUpdate() { this.seen.push(`update ${this.name}`); },
      onExit() { this.seen.push(`exit ${this.name}`); },
    });
    sm.addState('B');
    sm.setState('A');
    sm.update(16);
    sm.setState('B');
    expect(owner.seen).toEqual(['enter player', 'update player', 'exit player']);
  });
});

// ─── Updates and queued changes ───────────────────────────────────────────────

describe('update', () => {
  test('does nothing before a state is set', () => {
    const { sm, log } = makeMachine();
    expect(() => sm.update(16)).not.toThrow();
    expect(log).toEqual([]);
  });

  test('runs the current state\'s onUpdate each tick', () => {
    const { sm, log } = makeMachine();
    sm.setState('MOVE');
    sm.update(16);
    sm.update(16);
    expect(log).toEqual(['enter:MOVE', 'update:MOVE', 'update:MOVE']);
  });

  test('a change requested from onEnter is queued and applied on the next update, instead of onUpdate', () => {
    const owner = {};
    const sm = new StateMachine(owner);
    const log = [];
    sm.addState('JUMP', {
      onEnter: () => { log.push('enter:JUMP'); sm.setState('IDLE'); },
      onUpdate: () => log.push('update:JUMP'),
      onExit: () => log.push('exit:JUMP'),
    });
    sm.addState('IDLE', { onEnter: () => log.push('enter:IDLE'), onUpdate: () => log.push('update:IDLE') });

    sm.setState('JUMP');
    expect(sm.isCurrentState('JUMP')).toBe(true);
    expect(sm.changingStateQueue).toEqual(['IDLE']);

    sm.update(16);
    expect(log).toEqual(['enter:JUMP', 'exit:JUMP', 'enter:IDLE']);

    sm.update(16);
    expect(log.at(-1)).toBe('update:IDLE');
  });

  test('a change requested from onExit is queued too', () => {
    const sm = new StateMachine({});
    sm.addState('A', { onExit: () => sm.setState('C') });
    sm.addState('B');
    sm.addState('C');
    sm.setState('A');
    sm.setState('B');
    expect(sm.isCurrentState('B')).toBe(true);
    sm.update(16);
    expect(sm.isCurrentState('C')).toBe(true);
    expect(sm.previousState.name).toBe('B');
  });

  test('queued changes are applied one per update, in order', () => {
    const sm = new StateMachine({});
    sm.addState('A', { onEnter: () => { sm.setState('B'); sm.setState('C'); } });
    sm.addState('B');
    sm.addState('C');
    sm.setState('A');
    sm.update(16);
    expect(sm.isCurrentState('B')).toBe(true);
    sm.update(16);
    expect(sm.isCurrentState('C')).toBe(true);
    expect(sm.changingStateQueue).toEqual([]);
  });

  test('a duplicate queued change is dropped once its state is reached', () => {
    const sm = new StateMachine({});
    const onUpdate = jest.fn();
    sm.addState('A', { onEnter: () => { sm.setState('B'); sm.setState('B'); } });
    sm.addState('B', { onUpdate });
    sm.setState('A');
    expect(sm.changingStateQueue).toEqual(['B', 'B']);
    sm.update(16); // A -> B
    sm.update(16); // second B: already current, dropped (this tick still skips onUpdate)
    expect(sm.isCurrentState('B')).toBe(true);
    expect(sm.changingStateQueue).toEqual([]);
    expect(onUpdate).not.toHaveBeenCalled();
    sm.update(16);
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });
});

// ─── Debug logging ────────────────────────────────────────────────────────────

describe('debug logging', () => {
  test('logs changes only when the owner\'s scene turns on debug.stateMachine', () => {
    const quiet = makeMachine(['A', 'B'], { scene: { game: { config: { debug: { stateMachine: false } } } } }).sm;
    quiet.setState('A');
    expect(logSpy).not.toHaveBeenCalled();

    const loud = makeMachine(['A', 'B'], { scene: { game: { config: { debug: { stateMachine: true } } } } }).sm;
    loud.setState('A');
    loud.setState('B');
    expect(logSpy).toHaveBeenCalledWith('[StateMachine (test)] change from none to A');
    expect(logSpy).toHaveBeenCalledWith('[StateMachine (test)] change from A to B');
  });

  test('warns about unknown states, with or without the flag', () => {
    makeMachine().sm.setState('NOPE');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('unknown state: NOPE'));
    expect(logSpy).not.toHaveBeenCalled();
  });

  test('a repeat of the current state is logged only with debug.stateMachine on', () => {
    const quiet = makeMachine(['A'], { scene: { game: { config: { debug: { stateMachine: false } } } } }).sm;
    quiet.setState('A');
    quiet.setState('A');
    expect(logSpy).not.toHaveBeenCalled();

    const loud = makeMachine(['A'], { scene: { game: { config: { debug: { stateMachine: true } } } } }).sm;
    loud.setState('A');
    loud.setState('A');
    expect(logSpy).toHaveBeenCalledWith('[StateMachine (test)] Tried to set state to the current state');
  });
});
