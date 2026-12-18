import { describe, expect, it, vi } from 'vitest';
import { SystemRegistry, type System } from './SystemRegistry';

type Ctx = { log: string[] };

function system(name: string, order?: number, extra: Partial<System<Ctx>> = {}): System<Ctx> {
  let ctx: Ctx | undefined;
  return {
    name,
    ...(order !== undefined && { order }),
    init: (c) => {
      ctx = c;
      c.log.push(`init ${name}`);
    },
    update: () => ctx?.log.push(`update ${name}`),
    dispose: () => ctx?.log.push(`dispose ${name}`),
    ...extra,
  };
}

describe('SystemRegistry', () => {
  it('initializes and updates by order, keeping registration order for ties', async () => {
    const registry = new SystemRegistry<Ctx>();
    const ctx: Ctx = { log: [] };
    await registry.add(system('physics', 100));
    await registry.add(system('input', -100));
    await registry.add(system('gameplay-a'));
    await registry.add(system('gameplay-b'));
    await registry.init(ctx);
    registry.update(0.016, 0);

    expect(ctx.log).toEqual([
      'init input',
      'init gameplay-a',
      'init gameplay-b',
      'init physics',
      'update input',
      'update gameplay-a',
      'update gameplay-b',
      'update physics',
    ]);
  });

  it('awaits async init in sequence', async () => {
    const registry = new SystemRegistry<Ctx>();
    const ctx: Ctx = { log: [] };
    await registry.add(
      system('assets', -1, {
        init: async (c) => {
          await new Promise((r) => setTimeout(r, 5));
          c.log.push('assets ready');
        },
      }),
    );
    await registry.add(system('renderer'));
    await registry.init(ctx);
    expect(ctx.log).toEqual(['assets ready', 'init renderer']);
  });

  it('initializes systems added after init immediately', async () => {
    const registry = new SystemRegistry<Ctx>();
    const ctx: Ctx = { log: [] };
    await registry.init(ctx);
    await registry.add(system('late'));
    expect(ctx.log).toEqual(['init late']);
  });

  it('calls beginFrame on enabled systems', async () => {
    const registry = new SystemRegistry<Ctx>();
    const a = vi.fn();
    const b = vi.fn();
    await registry.add<System<Ctx>>({ name: 'a', beginFrame: a });
    const sb = await registry.add<System<Ctx>>({ name: 'b', beginFrame: b });
    sb.enabled = false;
    registry.beginFrame();
    expect(a).toHaveBeenCalledOnce();
    expect(b).not.toHaveBeenCalled();
  });

  it('skips disabled systems', async () => {
    const registry = new SystemRegistry<Ctx>();
    const fixedUpdate = vi.fn();
    const s = await registry.add<System<Ctx>>({ name: 'wind', fixedUpdate });
    s.enabled = false;
    registry.fixedUpdate(0.01);
    expect(fixedUpdate).not.toHaveBeenCalled();
    s.enabled = true;
    registry.fixedUpdate(0.01);
    expect(fixedUpdate).toHaveBeenCalledWith(0.01);
  });

  it('rejects duplicate names and supports lookup and removal', async () => {
    const registry = new SystemRegistry<Ctx>();
    const ctx: Ctx = { log: [] };
    await registry.add(system('audio'));
    await expect(registry.add(system('audio'))).rejects.toThrow('already registered');
    await registry.init(ctx);
    expect(registry.get('audio')?.name).toBe('audio');
    expect(() => registry.require('missing')).toThrow('not registered');
    registry.remove('audio');
    expect(ctx.log).toContain('dispose audio');
    expect(registry.size).toBe(0);
  });

  it('disposes in reverse order', async () => {
    const registry = new SystemRegistry<Ctx>();
    const ctx: Ctx = { log: [] };
    await registry.add(system('a', 1));
    await registry.add(system('b', 2));
    await registry.init(ctx);
    ctx.log.length = 0;
    registry.dispose();
    expect(ctx.log).toEqual(['dispose b', 'dispose a']);
    expect(registry.initialized).toBe(false);
  });
});
