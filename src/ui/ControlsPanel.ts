import type { Engine } from '@core/Engine';
import { ACTION_IDS, ACTIONS, MAX_BINDINGS_PER_ACTION, type Action } from '@core/input/actions';
import {
  describeBinding,
  isReservedKey,
  keyBinding,
  mouseBinding,
  wheelBinding,
  type Binding,
} from '@core/input/bindings';
import type { InputManager } from '@core/input/InputManager';
import { SETTINGS_SCHEMA } from '@core/settings/settingsSchema';
import { SystemOrder, type System } from '@core/SystemRegistry';

/** What a key press means while waiting for a new binding. */
export type CaptureResult =
  | { kind: 'bind'; binding: Binding }
  | { kind: 'cancel' }
  | { kind: 'clear' }
  | { kind: 'reserved'; code: string };

export function interpretCaptureKey(code: string): CaptureResult {
  if (code === 'Escape') return { kind: 'cancel' };
  if (code === 'Delete' || code === 'Backspace') return { kind: 'clear' };
  if (isReservedKey(code) || code === '') return { kind: 'reserved', code };
  return { kind: 'bind', binding: keyBinding(code) };
}

const SLOT_NAMES = ['primary', 'secondary'];

const STYLE = `
.controls-button {
  position: fixed; left: 12px; bottom: 12px; z-index: 10;
  padding: 6px 12px; border: 1px solid rgba(255,255,255,0.35); border-radius: 6px;
  background: rgba(10,14,20,0.6); color: #e8edf2; font: 13px system-ui, sans-serif; cursor: pointer;
}
.controls-button:hover, .controls-button:focus-visible { background: rgba(10,14,20,0.85); }
.controls-panel {
  width: min(520px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow: auto;
  padding: 20px 24px; border: none; border-radius: 12px;
  background: rgba(14,18,25,0.96); color: #e8edf2;
  font: 14px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  box-shadow: 0 20px 60px rgba(0,0,0,0.5);
}
.controls-panel::backdrop { background: rgba(0,0,0,0.45); }
.controls-panel h2 { margin: 0 0 12px; font-size: 1.25rem; }
.controls-panel h3 { margin: 18px 0 8px; font-size: 0.8rem; text-transform: uppercase;
  letter-spacing: 0.08em; color: #9fb0c2; }
.controls-panel label { display: flex; align-items: center; gap: 10px; margin: 6px 0; }
.controls-panel label > span:first-child { flex: 0 0 170px; }
.controls-panel input[type=range] { flex: 1; accent-color: #ff9a3d; }
.controls-panel input[type=checkbox] { accent-color: #ff9a3d; width: 16px; height: 16px; }
.controls-panel output { flex: 0 0 40px; text-align: right; font-variant-numeric: tabular-nums; }
.controls-panel table { width: 100%; border-collapse: collapse; }
.controls-panel th { text-align: left; font-weight: normal; padding: 3px 0; }
.controls-panel td { padding: 3px 0 3px 8px; width: 34%; }
.controls-panel .slot {
  width: 100%; padding: 5px 8px; border: 1px solid rgba(255,255,255,0.2); border-radius: 5px;
  background: rgba(255,255,255,0.06); color: inherit; font: inherit; cursor: pointer;
}
.controls-panel .slot:hover, .controls-panel .slot:focus-visible { border-color: #ff9a3d; }
.controls-panel .slot[aria-pressed=true] { border-color: #ff9a3d; background: rgba(255,154,61,0.18); }
.controls-panel .slot.empty { color: #7d8a98; }
.controls-panel .hint { margin: 4px 0 0; font-size: 0.82rem; color: #9fb0c2; min-height: 1.2em; }
.controls-panel .status { margin: 10px 0 0; min-height: 1.3em; color: #ffc48a; }
.controls-panel .actions { display: flex; justify-content: space-between; margin-top: 16px; }
.controls-panel .actions button {
  padding: 7px 14px; border: 1px solid rgba(255,255,255,0.3); border-radius: 6px;
  background: transparent; color: inherit; font: inherit; cursor: pointer;
}
.controls-panel .actions button.primary { background: #ff9a3d; border-color: #ff9a3d; color: #17120c; }
`;

interface Capture {
  action: Action;
  slot: number;
  button: HTMLButtonElement;
}

/**
 * Controls settings and key rebinding (T-9.1.3, T-9.1.4): mouse sensitivity, invert-Y and
 * raw input, plus two binding slots per action. Click a slot, then press a key or click the
 * slot with a mouse button (or turn the wheel over it). Esc cancels, Delete clears. A binding
 * that was used by another action moves here and the panel says so.
 *
 * Opened from a small "Controls" button until the settings menu exists (US-8.1/US-8.2), and
 * from the debug panel. Game input is suspended while it's open.
 */
export class ControlsPanel implements System<Engine> {
  readonly name = 'controls-panel';
  readonly order = SystemOrder.UI;

  private engine: Engine | undefined;
  private input: InputManager | undefined;
  private dialog: HTMLDialogElement | undefined;
  private openButton: HTMLButtonElement | undefined;
  private style: HTMLStyleElement | undefined;
  private statusEl: HTMLElement | undefined;
  private hintEl: HTMLElement | undefined;
  private readonly slotButtons = new Map<string, HTMLButtonElement>();
  private capture: Capture | undefined;
  /** A left-click bound a slot: ignore the click event that follows the mousedown. */
  private suppressClick = false;
  /** Esc just cancelled a capture: don't let the same key press close the dialog too. */
  private swallowCancel = false;
  private readonly cleanup: (() => void)[] = [];
  private readonly showOpenButton: boolean;

  constructor(options: { showOpenButton?: boolean } = {}) {
    this.showOpenButton = options.showOpenButton ?? true;
  }

  get isOpen(): boolean {
    return this.dialog?.open ?? false;
  }

  init(engine: Engine): void {
    this.engine = engine;
    this.input = engine.systems.require<InputManager>('input');

    this.style = document.createElement('style');
    this.style.textContent = STYLE;
    document.head.appendChild(this.style);
    this.dialog = this.buildDialog();
    document.body.appendChild(this.dialog);

    // Mouse and keyboard settings: no button on touch-only devices (touch controls are US-9.3)
    if (this.showOpenButton && window.matchMedia('(any-pointer: fine)').matches) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'controls-button';
      button.textContent = 'Controls';
      button.dataset.testid = 'open-controls';
      button.addEventListener('click', () => this.open());
      document.body.appendChild(button);
      this.openButton = button;
    }

    this.cleanup.push(
      engine.events.on('input:bindings', () => this.renderBindings()),
      engine.settings.select(
        (s) => s.controls,
        () => this.renderSettings(),
      ),
    );
    engine.debug.folder('Input').button('Open controls panel', () => this.open());
  }

  open(): void {
    if (!this.dialog || !this.input || this.isOpen) return;
    this.input.exitPointerLock();
    this.input.state.releaseAll();
    this.input.state.suspended = true;
    this.renderSettings();
    this.renderBindings();
    this.setStatus('');
    this.dialog.showModal();
  }

  close(): void {
    if (!this.dialog?.open) return;
    // Resume input synchronously: the dialog's 'close' event is fired asynchronously, so a
    // key pressed right after closing (or a reload on the next tick) would otherwise still
    // see input suspended.
    this.endCapture();
    if (this.input) this.input.state.suspended = false;
    this.dialog.close();
  }

  dispose(): void {
    this.endCapture();
    this.close();
    this.cleanup.splice(0).forEach((off) => off());
    this.dialog?.remove();
    this.openButton?.remove();
    this.style?.remove();
  }

  private buildDialog(): HTMLDialogElement {
    const dialog = document.createElement('dialog');
    dialog.className = 'controls-panel';
    dialog.dataset.testid = 'controls-panel';
    dialog.setAttribute('aria-labelledby', 'controls-title');
    const c = SETTINGS_SCHEMA.controls;
    const slider = (key: 'mouseSensitivity' | 'mountedSensitivity', label: string) => `
      <label><span>${label}</span>
        <input type="range" data-setting="${key}" min="${c[key].min}" max="${c[key].max}" step="${c[key].step}">
        <output data-output="${key}"></output></label>`;
    const rows = ACTION_IDS.map(
      (action) => `
        <tr><th scope="row">${ACTIONS[action].label}</th>${SLOT_NAMES.map(
          (_, slot) =>
            `<td><button type="button" class="slot" data-action="${action}" data-slot="${slot}"
              aria-pressed="false"></button></td>`,
        ).join('')}</tr>`,
    ).join('');

    dialog.innerHTML = `
      <h2 id="controls-title">Controls</h2>
      <h3>Mouse</h3>
      ${slider('mouseSensitivity', 'Sensitivity')}
      ${slider('mountedSensitivity', 'Sensitivity (gun mounted)')}
      <label><span>Invert vertical look</span><input type="checkbox" data-setting="invertY"></label>
      <label><span>Raw mouse input</span><input type="checkbox" data-setting="rawInput"></label>
      <p class="hint">Raw input ignores the system's pointer acceleration. It applies the next time the mouse is captured.</p>
      <h3>Key bindings</h3>
      <table>
        <thead><tr><th></th><th scope="col">Primary</th><th scope="col">Secondary</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="hint" data-hint>Click a slot to change it.</p>
      <p class="status" role="status" aria-live="polite" data-testid="controls-status"></p>
      <div class="actions">
        <button type="button" data-reset>Reset to defaults</button>
        <button type="button" class="primary" data-close>Done</button>
      </div>`;

    this.hintEl = dialog.querySelector<HTMLElement>('[data-hint]') ?? undefined;
    this.statusEl = dialog.querySelector<HTMLElement>('.status') ?? undefined;
    dialog.querySelectorAll<HTMLButtonElement>('.slot').forEach((button) => {
      this.slotButtons.set(`${button.dataset.action}:${button.dataset.slot}`, button);
      button.addEventListener('click', this.onSlotClick);
      button.addEventListener('mousedown', this.onSlotMouseDown);
      button.addEventListener('wheel', this.onSlotWheel, { passive: false });
    });
    dialog.querySelectorAll<HTMLInputElement>('input[data-setting]').forEach((el) => {
      el.addEventListener('input', () => this.onSettingInput(el));
    });
    dialog.querySelector('[data-reset]')?.addEventListener('click', () => this.resetDefaults());
    dialog.querySelector('[data-close]')?.addEventListener('click', () => this.close());
    dialog.addEventListener('contextmenu', (event) => event.preventDefault());
    dialog.addEventListener('cancel', (event) => {
      // Esc while waiting for a key cancels the capture, not the dialog
      if (this.capture || this.swallowCancel) {
        event.preventDefault();
        this.endCapture();
      }
    });
    // Close on Esc ourselves: after a cancelled close request, Chrome can ignore the next Esc
    dialog.addEventListener('keydown', (event) => {
      if (event.code === 'Escape' && !this.capture && !event.defaultPrevented) {
        event.preventDefault();
        this.close();
      }
    });
    dialog.addEventListener('close', () => {
      // Also handle closes that don't go through close() (e.g. native dialog dismissal).
      this.endCapture();
      if (this.input) this.input.state.suspended = false;
      this.openButton?.focus();
    });
    return dialog;
  }

  private onSettingInput(el: HTMLInputElement): void {
    if (!this.engine) return;
    const key = el.dataset.setting;
    if (el.type === 'checkbox') {
      this.engine.settings.set('controls', { [key as 'invertY']: el.checked });
    } else {
      this.engine.settings.set('controls', { [key as 'mouseSensitivity']: Number(el.value) });
    }
  }

  private renderSettings(): void {
    if (!this.dialog || !this.engine) return;
    const controls = this.engine.settings.current.controls as Record<string, number | boolean>;
    this.dialog.querySelectorAll<HTMLInputElement>('input[data-setting]').forEach((el) => {
      const value = controls[el.dataset.setting ?? ''];
      if (el.type === 'checkbox') el.checked = value === true;
      else el.value = String(value);
    });
    this.dialog.querySelectorAll<HTMLOutputElement>('output[data-output]').forEach((out) => {
      out.value = Number(controls[out.dataset.output ?? '']).toFixed(2);
    });
  }

  private renderBindings(): void {
    if (!this.input) return;
    const { bindings, layout } = this.input;
    for (const action of ACTION_IDS) {
      for (let slot = 0; slot < MAX_BINDINGS_PER_ACTION; slot++) {
        const button = this.slotButtons.get(`${action}:${slot}`);
        if (!button || button === this.capture?.button) continue;
        const binding = bindings[action][slot];
        const name = binding ? describeBinding(binding, layout) : '—';
        button.textContent = name;
        button.classList.toggle('empty', !binding);
        button.setAttribute(
          'aria-label',
          `${ACTIONS[action].label}, ${SLOT_NAMES[slot]}: ${binding ? name : 'not bound'}`,
        );
      }
    }
  }

  private readonly onSlotClick = (event: MouseEvent): void => {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    const button = event.currentTarget as HTMLButtonElement;
    if (this.capture?.button === button) return; // the mousedown already handled it
    this.startCapture(button);
  };

  private readonly onSlotMouseDown = (event: MouseEvent): void => {
    const button = event.currentTarget as HTMLButtonElement;
    if (this.capture?.button !== button) return;
    event.preventDefault();
    if (event.button === 0) this.suppressClick = true;
    this.finishCapture(mouseBinding(event.button));
  };

  private readonly onSlotWheel = (event: WheelEvent): void => {
    if (this.capture?.button !== event.currentTarget || event.deltaY === 0) return;
    event.preventDefault();
    this.finishCapture(wheelBinding(event.deltaY));
  };

  private readonly onCaptureKey = (event: KeyboardEvent): void => {
    if (!this.capture) return;
    // Keep the key away from the dialog (Enter/Space would click buttons) and debug shortcuts
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const result = interpretCaptureKey(event.code);
    switch (result.kind) {
      case 'cancel':
        this.swallowCancel = true;
        setTimeout(() => (this.swallowCancel = false));
        this.endCapture();
        break;
      case 'clear':
        this.finishCapture(undefined);
        break;
      case 'reserved':
        this.setStatus(`${describeBinding(keyBinding(result.code))} can't be bound.`);
        break;
      case 'bind':
        this.finishCapture(result.binding);
        break;
    }
  };

  /** Mouse down outside the slot that's waiting: cancel. */
  private readonly onCaptureOutside = (event: MouseEvent): void => {
    if (this.capture && event.target !== this.capture.button) this.endCapture();
  };

  private startCapture(button: HTMLButtonElement): void {
    this.endCapture();
    const action = button.dataset.action as Action;
    const slot = Number(button.dataset.slot);
    this.capture = { action, slot, button };
    button.setAttribute('aria-pressed', 'true');
    button.textContent = 'Press a key…';
    button.setAttribute('aria-label', `${ACTIONS[action].label}, ${SLOT_NAMES[slot]}: press a key`);
    this.setHint(
      'Press a key, or click this slot with a mouse button. Esc cancels, Delete clears.',
    );
    this.setStatus('');
    window.addEventListener('keydown', this.onCaptureKey, true);
    window.addEventListener('mousedown', this.onCaptureOutside, true);
  }

  private finishCapture(binding: Binding | undefined): void {
    if (!this.capture || !this.input) return;
    const { action, slot } = this.capture;
    this.endCapture();
    const displaced = this.input.setBinding(action, slot, binding);
    if (binding && displaced) {
      this.setStatus(
        `${describeBinding(binding, this.input.layout)} moved from “${ACTIONS[displaced].label}” to “${ACTIONS[action].label}”.`,
      );
    } else if (!binding) {
      this.setStatus(`${ACTIONS[action].label} ${SLOT_NAMES[slot]} binding cleared.`);
    }
  }

  private endCapture(): void {
    window.removeEventListener('keydown', this.onCaptureKey, true);
    window.removeEventListener('mousedown', this.onCaptureOutside, true);
    const capture = this.capture;
    if (!capture) return;
    this.capture = undefined;
    capture.button.setAttribute('aria-pressed', 'false');
    this.setHint('Click a slot to change it.');
    this.renderBindings();
  }

  private resetDefaults(): void {
    this.endCapture();
    this.input?.resetBindings();
    this.engine?.settings.reset('controls');
    this.setStatus('Controls reset to defaults.');
  }

  private setStatus(text: string): void {
    if (this.statusEl) this.statusEl.textContent = text;
  }

  private setHint(text: string): void {
    if (this.hintEl) this.hintEl.textContent = text;
  }
}
