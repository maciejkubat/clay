import GUI, { type Controller } from 'lil-gui';
import type { DebugControl, DebugFolder, DebugRegistry } from '@core/debug/DebugRegistry';

/**
 * lil-gui panel generated from the DebugRegistry (T-12.4.1). Only bundled in debug builds
 * (loaded through `installDebugTools`). Mirrors registry changes live: folders and controls
 * registered later (e.g. by a system's init) appear immediately, removed folders disappear.
 */
export class DebugPanel {
  readonly gui: GUI;
  private readonly registry: DebugRegistry;
  private readonly guis = new Map<DebugFolder, GUI>();
  private readonly unsubscribe: (() => void)[] = [];

  constructor(registry: DebugRegistry) {
    this.registry = registry;
    this.gui = new GUI({ title: 'Debug  ( ` )', width: 300 });
    this.gui.domElement.classList.add('debug-panel');
    this.guis.set(registry.root, this.gui);

    this.build(registry.root);
    this.unsubscribe.push(
      registry.events.on('folder:add', ({ folder }) => this.ensureFolder(folder)),
      registry.events.on('control:add', ({ folder, control }) =>
        this.addControl(this.ensureFolder(folder), control),
      ),
      registry.events.on('folder:remove', ({ folder }) => this.removeFolder(folder)),
    );
  }

  get visible(): boolean {
    return !this.gui._hidden;
  }

  set visible(value: boolean) {
    this.gui.show(value);
  }

  toggle(): void {
    this.visible = !this.visible;
  }

  dispose(): void {
    this.unsubscribe.forEach((off) => off());
    this.gui.destroy();
    this.guis.clear();
  }

  private build(folder: DebugFolder): void {
    const gui = this.ensureFolder(folder);
    for (const control of folder.controls) this.addControl(gui, control);
    folder.folders.forEach((child) => this.build(child));
  }

  private ensureFolder(folder: DebugFolder): GUI {
    const existing = this.guis.get(folder);
    if (existing) return existing;
    const parent = folder.parent ? this.ensureFolder(folder.parent) : this.gui;
    const gui = parent.addFolder(folder.name);
    // Nested folders start closed to keep the panel short
    if (folder.parent && folder.parent !== this.registry.root) gui.close();
    this.guis.set(folder, gui);
    return gui;
  }

  private removeFolder(folder: DebugFolder): void {
    const gui = this.guis.get(folder);
    if (!gui) return;
    // Forget the folder and all its descendants
    for (const [f] of this.guis) {
      for (let p: DebugFolder | undefined = f; p; p = p.parent) {
        if (p === folder) {
          this.guis.delete(f);
          break;
        }
      }
    }
    gui.destroy();
  }

  private addControl(gui: GUI, control: DebugControl): Controller {
    if (control.kind === 'button') {
      return gui.add({ [control.label]: control.action }, control.label);
    }

    const target = control.target as Record<string, unknown>;
    let controller: Controller;
    switch (control.kind) {
      case 'number':
        controller = gui.add(target, control.key, control.min, control.max, control.step);
        break;
      case 'color':
        controller = gui.addColor(target, control.key);
        break;
      case 'select':
        controller = gui.add(target, control.key, control.options as Record<string, unknown>);
        break;
      case 'monitor': {
        controller = gui.add(target, control.key).listen().disable();
        if (control.decimals !== undefined) controller.decimals(control.decimals);
        break;
      }
      default:
        controller = gui.add(target, control.key);
    }
    // Values may also change from code (or a keyboard shortcut); keep the UI in sync
    if (control.kind !== 'monitor') controller.listen();
    if (control.label) controller.name(control.label);
    if ('onChange' in control && control.onChange) {
      const onChange = control.onChange as (value: unknown) => void;
      controller.onChange((value: unknown) => onChange(value));
    }
    return controller;
  }
}
