import type { Engine } from '@core/Engine';
import { SystemOrder, type System } from '@core/SystemRegistry';
import { FreeFlyController } from './FreeFlyController';

const MOVE_KEYS: Record<string, [axis: 'forward' | 'right' | 'up', sign: number]> = {
  KeyW: ['forward', 1],
  ArrowUp: ['forward', 1],
  KeyS: ['forward', -1],
  ArrowDown: ['forward', -1],
  KeyD: ['right', 1],
  ArrowRight: ['right', 1],
  KeyA: ['right', -1],
  ArrowLeft: ['right', -1],
  KeyE: ['up', 1],
  Space: ['up', 1],
  KeyQ: ['up', -1],
  KeyC: ['up', -1],
};

function isTyping(event: Event): boolean {
  const target = event.target as HTMLElement | null;
  return !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/**
 * Debug free-fly camera (T-12.4.4). While active, the scene renders from the rig's spectator
 * camera: WASD/arrows move, Q/E (or C/Space) go down/up, Shift is fast, hold the right mouse
 * button and drag to look, and the mouse wheel changes speed.
 *
 * It uses real frame time, so it also works while the game is paused.
 */
export class FreeFlyCamera implements System<Engine> {
  readonly name = 'debug-free-camera';
  readonly order = SystemOrder.Debug;

  private engine: Engine | undefined;
  private controller: FreeFlyController | undefined;
  private readonly pressed = new Set<string>();
  private looking = false;
  private _active = false;

  get active(): boolean {
    return this._active;
  }

  set active(value: boolean) {
    if (value === this._active || !this.engine) return;
    this._active = value;
    this.engine.rig.setMode(value ? 'spectator' : 'player');
    if (!value) this.releaseInput();
  }

  get speed(): number {
    return this.controller?.speed ?? 0;
  }

  set speed(value: number) {
    if (this.controller) this.controller.speed = value;
  }

  init(engine: Engine): void {
    this.engine = engine;
    this.controller = new FreeFlyController(engine.rig.spectatorCamera);
    const canvas = engine.renderer.domElement;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.releaseInput);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  update(): void {
    if (!this._active || !this.engine || !this.controller) return;
    const input = this.controller.input;
    input.forward = this.axis('forward');
    input.right = this.axis('right');
    input.up = this.axis('up');
    input.fast = this.pressed.has('ShiftLeft') || this.pressed.has('ShiftRight');
    this.controller.update(this.engine.loop.frameDelta);
  }

  dispose(): void {
    if (!this.engine) return;
    const canvas = this.engine.renderer.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.releaseInput);
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('wheel', this.onWheel);
    canvas.removeEventListener('contextmenu', this.onContextMenu);
  }

  private axis(name: 'forward' | 'right' | 'up'): number {
    let value = 0;
    for (const code of this.pressed) {
      const binding = MOVE_KEYS[code];
      if (binding && binding[0] === name) value += binding[1];
    }
    return Math.max(-1, Math.min(1, value));
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this._active || isTyping(event)) return;
    this.pressed.add(event.code);
    if (event.code in MOVE_KEYS) event.preventDefault(); // e.g. Space/arrows scrolling
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.pressed.delete(event.code);
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!this._active || event.button !== 2) return;
    this.looking = true;
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (event.button === 2) this.looking = false;
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.looking || !this.controller) return;
    this.controller.input.lookX += event.movementX;
    this.controller.input.lookY += event.movementY;
  };

  private readonly onWheel = (event: WheelEvent): void => {
    if (!this._active || !this.controller) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.2 : 1 / 1.2;
    this.controller.speed = Math.min(500, Math.max(0.5, this.controller.speed * factor));
  };

  private readonly onContextMenu = (event: MouseEvent): void => {
    if (this._active) event.preventDefault();
  };

  private readonly releaseInput = (): void => {
    this.pressed.clear();
    this.looking = false;
  };
}
