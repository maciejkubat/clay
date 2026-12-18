/**
 * A unit of game behaviour (physics, audio, HUD, wind, ...). All hooks are optional.
 *
 * While the game is paused, `fixedUpdate` is not called and `update` gets `dt = 0`. Systems
 * that must animate while paused (menus, audio fades) can read real frame time from the loop.
 */
export interface System<Ctx> {
  /** Unique name, used for lookup and debugging. */
  readonly name: string;
  /** Lower values update first. Systems with equal order keep registration order. Default 0. */
  readonly order?: number;
  /** Disabled systems are skipped in updates but stay registered. Default true. */
  enabled?: boolean;

  init?(ctx: Ctx): void | Promise<void>;
  /** Start of every frame, before fixed steps (e.g. latching input received since last frame). */
  beginFrame?(): void;
  fixedUpdate?(dt: number): void;
  update?(dt: number, alpha: number): void;
  /** Free GPU/audio resources and unsubscribe from events. */
  dispose?(): void;
}

/** Suggested `order` bands, so systems from different epics interleave predictably. */
export const SystemOrder = {
  Input: -100,
  Gameplay: 0,
  Physics: 100,
  Animation: 200,
  Camera: 300,
  Audio: 400,
  UI: 500,
  Debug: 1000,
} as const;

/**
 * Owns the systems and runs their lifecycle: `init` in update order (awaited one at a time,
 * so a system can rely on earlier ones), per-frame updates, and `dispose` in reverse order.
 */
export class SystemRegistry<Ctx> {
  private readonly systems: System<Ctx>[] = [];
  private context: Ctx | undefined;

  get initialized(): boolean {
    return this.context !== undefined;
  }

  get size(): number {
    return this.systems.length;
  }

  /** Adds a system. If the registry is already initialized, the system is initialized too. */
  async add<S extends System<Ctx>>(system: S): Promise<S> {
    if (this.systems.some((s) => s.name === system.name)) {
      throw new Error(`System "${system.name}" is already registered`);
    }
    const order = system.order ?? 0;
    const index = this.systems.findIndex((s) => (s.order ?? 0) > order);
    this.systems.splice(index === -1 ? this.systems.length : index, 0, system);

    if (this.context !== undefined) await system.init?.(this.context);
    return system;
  }

  get<S extends System<Ctx>>(name: string): S | undefined {
    return this.systems.find((s) => s.name === name) as S | undefined;
  }

  require<S extends System<Ctx>>(name: string): S {
    const system = this.get<S>(name);
    if (!system) throw new Error(`System "${name}" is not registered`);
    return system;
  }

  remove(name: string): void {
    const index = this.systems.findIndex((s) => s.name === name);
    if (index === -1) return;
    const [system] = this.systems.splice(index, 1);
    system?.dispose?.();
  }

  /** Systems in update order (read-only view, for debug tooling). */
  list(): readonly System<Ctx>[] {
    return this.systems;
  }

  async init(ctx: Ctx): Promise<void> {
    if (this.context !== undefined) throw new Error('SystemRegistry already initialized');
    this.context = ctx;
    // Snapshot: systems added during init are initialized by add() itself
    for (const system of [...this.systems]) await system.init?.(ctx);
  }

  beginFrame(): void {
    for (const system of this.systems) {
      if (system.enabled !== false) system.beginFrame?.();
    }
  }

  fixedUpdate(dt: number): void {
    for (const system of this.systems) {
      if (system.enabled !== false) system.fixedUpdate?.(dt);
    }
  }

  update(dt: number, alpha: number): void {
    for (const system of this.systems) {
      if (system.enabled !== false) system.update?.(dt, alpha);
    }
  }

  dispose(): void {
    for (let i = this.systems.length - 1; i >= 0; i--) this.systems[i]?.dispose?.();
    this.systems.length = 0;
    this.context = undefined;
  }
}
