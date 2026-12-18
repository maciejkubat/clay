export type Entity = number;

/** Typed key for a component store. Create one per component with `defineComponent`. */
export interface ComponentType<T> {
  readonly id: number;
  readonly name: string;
  /** Phantom field that carries the value type; never set at runtime. */
  readonly __value?: T;
}

let nextComponentId = 0;

export function defineComponent<T>(name: string): ComponentType<T> {
  return { id: nextComponentId++, name };
}

/**
 * Lightweight entity/component store (ECS-lite). Entities are numeric ids, components are
 * plain objects kept in one Map per component type. Systems hold the behaviour.
 *
 * This is deliberately simple. Hot paths with many instances (grass, particles, fragments)
 * should use their own typed arrays or instanced meshes rather than one entity each.
 */
export class World {
  private nextEntity: Entity = 1;
  private readonly freeEntities: Entity[] = [];
  private readonly alive = new Set<Entity>();
  private readonly stores = new Map<number, Map<Entity, unknown>>();

  get entityCount(): number {
    return this.alive.size;
  }

  createEntity(): Entity {
    const entity = this.freeEntities.pop() ?? this.nextEntity++;
    this.alive.add(entity);
    return entity;
  }

  destroyEntity(entity: Entity): void {
    if (!this.alive.delete(entity)) return;
    for (const store of this.stores.values()) store.delete(entity);
    this.freeEntities.push(entity);
  }

  isAlive(entity: Entity): boolean {
    return this.alive.has(entity);
  }

  add<T>(entity: Entity, type: ComponentType<T>, value: T): T {
    if (!this.alive.has(entity)) throw new Error(`Entity ${entity} is not alive`);
    this.store(type).set(entity, value);
    return value;
  }

  get<T>(entity: Entity, type: ComponentType<T>): T | undefined {
    return this.stores.get(type.id)?.get(entity) as T | undefined;
  }

  /** Like `get`, but throws if the component is missing. */
  require<T>(entity: Entity, type: ComponentType<T>): T {
    const value = this.get(entity, type);
    if (value === undefined) throw new Error(`Entity ${entity} has no ${type.name} component`);
    return value;
  }

  has(entity: Entity, type: ComponentType<unknown>): boolean {
    return this.stores.get(type.id)?.has(entity) ?? false;
  }

  remove(entity: Entity, type: ComponentType<unknown>): void {
    this.stores.get(type.id)?.delete(entity);
  }

  /**
   * Calls `callback` for every entity that has all the given component types. Iterates the
   * smallest store and doesn't allocate (hoist the `types` array out of per-frame code).
   * Destroying the current entity inside the callback is safe.
   */
  each(types: readonly ComponentType<unknown>[], callback: (entity: Entity) => void): void {
    let smallest: Map<Entity, unknown> | undefined;
    for (const type of types) {
      const store = this.stores.get(type.id);
      if (!store) return; // nothing has this component
      if (!smallest || store.size < smallest.size) smallest = store;
    }
    if (!smallest) return;

    outer: for (const entity of smallest.keys()) {
      for (const type of types) {
        if (!this.stores.get(type.id)?.has(entity)) continue outer;
      }
      callback(entity);
    }
  }

  /** Number of entities that have all the given components. */
  count(types: readonly ComponentType<unknown>[]): number {
    let n = 0;
    this.each(types, () => n++);
    return n;
  }

  clear(): void {
    this.alive.clear();
    this.stores.clear();
    this.freeEntities.length = 0;
    this.nextEntity = 1;
  }

  private store<T>(type: ComponentType<T>): Map<Entity, T> {
    let store = this.stores.get(type.id);
    if (!store) {
      store = new Map();
      this.stores.set(type.id, store);
    }
    return store as Map<Entity, T>;
  }
}
