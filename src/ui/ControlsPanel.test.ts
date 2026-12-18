import { describe, expect, it } from 'vitest';
import { interpretCaptureKey } from './ControlsPanel';

describe('interpretCaptureKey', () => {
  it('binds normal keys', () => {
    expect(interpretCaptureKey('KeyE')).toEqual({ kind: 'bind', binding: 'Key:KeyE' });
    expect(interpretCaptureKey('ShiftLeft')).toEqual({ kind: 'bind', binding: 'Key:ShiftLeft' });
  });

  it('uses Escape to cancel and Delete/Backspace to clear', () => {
    expect(interpretCaptureKey('Escape')).toEqual({ kind: 'cancel' });
    expect(interpretCaptureKey('Delete')).toEqual({ kind: 'clear' });
    expect(interpretCaptureKey('Backspace')).toEqual({ kind: 'clear' });
  });

  it('refuses reserved keys', () => {
    expect(interpretCaptureKey('F5').kind).toBe('reserved');
    expect(interpretCaptureKey('Backquote').kind).toBe('reserved');
    expect(interpretCaptureKey('Tab').kind).toBe('reserved');
    expect(interpretCaptureKey('').kind).toBe('reserved');
  });
});
