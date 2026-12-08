import { generateTid, formatTid, playerOt, giftOt } from './tid.js';

describe('tid', () => {
  test('generateTid is 16-bit', () => {
    for (let i = 0; i < 50; i++) {
      const t = generateTid();
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThan(0x10000);
    }
  });

  test('formatTid pads to five digits', () => {
    expect(formatTid(42)).toBe('00042');
    expect(formatTid(undefined)).toBe('00000');
  });

  test('playerOt reads trainerId and secretId', () => {
    expect(playerOt({ trainerId: 1, secretId: 2 })).toEqual({ tid: 1, sid: 2 });
    expect(playerOt({ trainerId: 0x12345, secretId: undefined })).toEqual({ tid: 0x2345, sid: 0 });
  });

  test('giftOt is fixed per gifter, case-insensitive, 16-bit each', () => {
    const a = giftOt('Bill');
    expect(a).toEqual(giftOt('bill'));
    expect(a).not.toEqual(giftOt('Oak'));
    expect(a.tid).toBeLessThan(0x10000);
    expect(a.sid).toBeLessThan(0x10000);
  });
});
