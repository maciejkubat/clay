import { describe, expect, it, vi } from 'vitest';
import { GAME_STATE_TRANSITIONS, type GameStatePayloads } from './GameState';
import { StateMachine, type StateDefinitions } from './StateMachine';

type Payloads = {
  idle: void;
  aiming: { target: string };
  firing: void;
};

function makeMachine(states: Partial<StateDefinitions<Payloads, { log: string[] }>> = {}) {
  const ctx = { log: [] as string[] };
  const onTransition = vi.fn();
  const machine = new StateMachine<Payloads, typeof ctx>({
    context: ctx,
    states: { idle: {}, aiming: {}, firing: {}, ...states },
    transitions: { idle: ['aiming'], aiming: ['firing', 'idle'], firing: ['idle'] },
    onTransition,
  });
  return { machine, ctx, onTransition };
}

describe('StateMachine', () => {
  it('runs exit and enter hooks with payload and previous state', () => {
    const { machine, ctx, onTransition } = makeMachine({
      idle: { exit: (c, to) => c.log.push(`exit idle -> ${to}`) },
      aiming: { enter: (c, p, from) => c.log.push(`enter aiming(${p.target}) from ${from}`) },
    });
    machine.start('idle');
    machine.transition('aiming', { target: 'clay-1' });

    expect(machine.current).toBe('aiming');
    expect(ctx.log).toEqual(['exit idle -> aiming', 'enter aiming(clay-1) from idle']);
    expect(onTransition).toHaveBeenNthCalledWith(1, undefined, 'idle');
    expect(onTransition).toHaveBeenNthCalledWith(2, 'idle', 'aiming');
  });

  it('rejects transitions not in the table', () => {
    const { machine } = makeMachine();
    machine.start('idle');
    expect(machine.canTransition('firing')).toBe(false);
    expect(() => machine.transition('firing')).toThrow('Invalid state transition: idle -> firing');
    expect(machine.current).toBe('idle');
  });

  it('requires start() before transition() and only allows one start', () => {
    const { machine } = makeMachine();
    expect(() => machine.transition('aiming', { target: 'x' })).toThrow('not started');
    machine.start('idle');
    expect(() => machine.start('idle')).toThrow('already started');
  });

  it('queues transitions requested from inside hooks', () => {
    const { machine, ctx } = makeMachine({
      idle: {
        enter: (c, _p, from) => {
          c.log.push('enter idle');
          if (from === undefined) machine.transition('aiming', { target: 'auto' });
        },
        exit: (c) => c.log.push('exit idle'),
      },
      aiming: { enter: (c) => c.log.push('enter aiming') },
    });
    machine.start('idle');
    expect(ctx.log).toEqual(['enter idle', 'exit idle', 'enter aiming']);
    expect(machine.current).toBe('aiming');
  });

  it('forwards updates to the current state only', () => {
    const idleUpdate = vi.fn();
    const aimingUpdate = vi.fn();
    const aimingFixed = vi.fn();
    const { machine } = makeMachine({
      idle: { update: idleUpdate },
      aiming: { update: aimingUpdate, fixedUpdate: aimingFixed },
    });
    machine.start('idle');
    machine.transition('aiming', { target: 't' });
    machine.update(0.016, 0.5);
    machine.fixedUpdate(0.01);
    expect(idleUpdate).not.toHaveBeenCalled();
    expect(aimingUpdate).toHaveBeenCalledWith(expect.anything(), 0.016, 0.5);
    expect(aimingFixed).toHaveBeenCalledWith(expect.anything(), 0.01);
  });
});

describe('Game state transitions', () => {
  const states: StateDefinitions<GameStatePayloads, null> = {
    boot: {},
    menu: {},
    loading: {},
    playing: {},
    paused: {},
    summary: {},
  };

  it('allows the full round flow including pause and retry', () => {
    const machine = new StateMachine({
      context: null,
      states,
      transitions: GAME_STATE_TRANSITIONS,
    });
    const load = { venueId: 'countryside', modeId: 'trap-dtl' };
    machine.start('boot');
    machine.transition('menu');
    machine.transition('loading', load);
    machine.transition('playing');
    machine.transition('paused');
    machine.transition('playing');
    machine.transition('summary');
    machine.transition('loading', load);
    machine.transition('playing');
    machine.transition('menu');
    expect(machine.current).toBe('menu');
  });

  it('does not allow skipping loading', () => {
    const machine = new StateMachine({
      context: null,
      states,
      transitions: GAME_STATE_TRANSITIONS,
    });
    machine.start('boot');
    machine.transition('menu');
    expect(machine.canTransition('playing')).toBe(false);
  });
});
