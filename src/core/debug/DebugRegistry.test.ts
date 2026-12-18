import { Color } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DebugRegistry } from './DebugRegistry';

describe('DebugRegistry', () => {
  it('records folders and controls and emits events', () => {
    const registry = new DebugRegistry(true);
    const onFolder = vi.fn();
    const onControl = vi.fn();
    registry.events.on('folder:add', onFolder);
    registry.events.on('control:add', onControl);

    const wind = { speed: 5, gusts: true, preset: 'calm', color: new Color(0xff0000) };
    const folder = registry
      .folder('Wind')
      .number(wind, 'speed', { min: 0, max: 30 })
      .boolean(wind, 'gusts')
      .select(wind, 'preset', ['calm', 'breezy', 'storm'])
      .color(wind, 'color')
      .button('reset', () => undefined);

    expect(folder.controls.map((c) => c.kind)).toEqual([
      'number',
      'boolean',
      'select',
      'color',
      'button',
    ]);
    expect(onFolder).toHaveBeenCalledOnce();
    expect(onControl).toHaveBeenCalledTimes(5);
  });

  it('reuses folders by name and builds nested paths', () => {
    const registry = new DebugRegistry(true);
    const shadows = registry.folder('Rendering').folder('Shadows');
    expect(registry.folder('Rendering').folder('Shadows')).toBe(shadows);
    expect(shadows.path).toBe('Rendering/Shadows');
    expect(registry.root.folders).toHaveLength(1);
  });

  it('removes folders', () => {
    const registry = new DebugRegistry(true);
    const onRemove = vi.fn();
    registry.events.on('folder:remove', onRemove);
    const folder = registry.folder('Temp');
    folder.remove();
    expect(registry.root.folders).toHaveLength(0);
    expect(onRemove).toHaveBeenCalledWith({ folder });
  });

  it('snapshots editable values by folder path', () => {
    const registry = new DebugRegistry(true);
    const sun = { intensity: 3.5, shadows: true, color: new Color(0xffeedd), label: 'noon' };
    const stats = { fps: 60 };
    registry
      .folder('Lighting')
      .number(sun, 'intensity')
      .boolean(sun, 'shadows', { label: 'cast shadows' })
      .color(sun, 'color')
      .text(sun, 'label')
      .monitor(stats, 'fps') // monitors and buttons are not part of the snapshot
      .button('noop', () => undefined);
    registry.folder('Empty');

    sun.intensity = 4;
    expect(registry.snapshot()).toEqual({
      Lighting: { intensity: 4, 'cast shadows': true, color: '#ffeedd', label: 'noon' },
    });
  });

  it('does nothing when disabled (production)', () => {
    const registry = new DebugRegistry(false);
    const onControl = vi.fn();
    registry.events.on('control:add', onControl);
    const target = { value: 1 };
    registry
      .folder('Anything')
      .number(target, 'value')
      .folder('Nested')
      .boolean({ on: true }, 'on');
    expect(registry.root.folders).toHaveLength(0);
    expect(registry.root.controls).toHaveLength(0);
    expect(onControl).not.toHaveBeenCalled();
    expect(registry.snapshot()).toEqual({});
  });
});
