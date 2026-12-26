import { describe, expect, it } from 'vitest';
import { seekTargetForKey } from '../src/utils/shortcuts';

describe('seekTargetForKey', () => {
  it('moves by steps, by pages and to the ends', () => {
    expect(seekTargetForKey('ArrowRight', 50, 200)).toBe(60);
    expect(seekTargetForKey('ArrowDown', 50, 200)).toBe(40);
    expect(seekTargetForKey('PageUp', 50, 200)).toBe(80);
    expect(seekTargetForKey('Home', 50, 200)).toBe(0);
    expect(seekTargetForKey('End', 50, 200)).toBe(200);
  });

  it('never leaves the song', () => {
    expect(seekTargetForKey('PageDown', 5, 200)).toBe(0);
    expect(seekTargetForKey('PageUp', 195, 200)).toBe(200);
  });

  it('leaves the other keys to the shortcuts', () => {
    expect(seekTargetForKey('n', 50, 200)).toBeNull();
    expect(seekTargetForKey(' ', 50, 200)).toBeNull();
  });
});
