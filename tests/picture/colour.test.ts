import { describe, expect, it } from 'vitest';
import { deltaE, hexOf, labOf, rgbOf } from './colour.ts';

describe('colour difference', () => {
  // Pairs 1, 7, 9, 17, 25 and 34 of the test data by Sharma, Wu and Dalal (2005).
  it.each([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425], [[50, 0, 0], [50, -1, 2], 2.3669], [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.5, 0], [73, 25, -18], 27.1492], [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644], [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ] as const)('of %j and %j is %f', (a, b, expected) => {
    expect(deltaE(a, b)).toBeCloseTo(expected, 4);
    expect(deltaE(b, a)).toBeCloseTo(expected, 4);
  });
  it('starts from the colours of the screen', () => {
    expect(labOf([255, 255, 255])[0]).toBeCloseTo(100, 3);
    expect(labOf(rgbOf('#ff0000'))[1]).toBeCloseTo(80.09, 1);
    expect(hexOf(rgbOf('#7eb0c4'))).toBe('#7eb0c4');
  });
});
