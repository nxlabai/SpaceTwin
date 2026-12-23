import { describe, expect, it } from 'vitest';
import { ISOMETRIC_DEG, cameraMatrix, floorAt, projector, viewer, wholeSpan } from '../../src/scene/camera.ts';
import type { Camera, Place } from '../../src/scene/camera.ts';
import { roomSeen } from '../../src/scene/labels.ts';

const [W, H] = [1200, 800];
const camera = (more: Partial<Camera> = {}): Camera => ({ target: [30, 20], spanM: 40, azimuthDeg: 45, elevationDeg: ISOMETRIC_DEG, parallel: true, ...more });
const views = [camera(), camera({ parallel: false }), camera({ azimuthDeg: 200, elevationDeg: 15 }), camera({ azimuthDeg: 310, elevationDeg: 70, parallel: false }), camera({ elevationDeg: 90 })];
const seen = (c: Camera, place: Place) => {
  const s = projector(c, W, H)(place);
  if (!s) throw new Error('Behind the camera');
  return s;
};

describe('camera', () => {
  it('has its target in the middle and shows the span over the height', () => {
    for (const c of views) {
      const { x, y, pxPerM } = seen(c, [30, 20, 0]);
      expect([x, y]).toEqual([W / 2, H / 2]);
      expect(pxPerM).toBeCloseTo(H / 40, 9);
    }
  });

  it('gives the shader the same places as the labels', () => {
    for (const c of views) {
      const m = cameraMatrix(c, W / H, 80);
      for (const p of [[30, 20, 0], [12, 31, 2.1], [45, 8, 0.7]] satisfies Place[]) {
        const row = (i: number) => (m[i * 4] ?? 0) * p[0] + (m[i * 4 + 1] ?? 0) * p[1] + (m[i * 4 + 2] ?? 0) * p[2] + (m[i * 4 + 3] ?? 0);
        const [x, y, z, w] = [row(0), row(1), row(2), row(3)];
        const at = seen(c, p);
        expect(((x / w + 1) * W) / 2).toBeCloseTo(at.x, 6);
        expect(((1 - y / w) * H) / 2).toBeCloseTo(at.y, 6);
        // Everything within reach is drawn, and what is nearer has less depth.
        expect(Math.abs(z / w)).toBeLessThan(1);
      }
    }
  });

  it('finds the floor under a pixel again', () => {
    for (const c of views) {
      const { x, y } = seen(c, [22, 27, 0]);
      const at = floorAt(c, W, H, x, y);
      expect(at?.[0]).toBeCloseTo(22, 6);
      expect(at?.[1]).toBeCloseTo(27, 6);
    }
    expect(floorAt(camera({ parallel: false, elevationDeg: 15 }), W, H, W / 2, -900)).toBeNull();
  });

  it('shortens the three directions of a room alike in the isometric view, and keeps upright edges upright', () => {
    const c = camera();
    const from = seen(c, [30, 20, 0]);
    const along = ([[31, 20, 0], [30, 21, 0], [30, 20, 1]] satisfies Place[]).map((p) => { const to = seen(c, p); return Math.hypot(to.x - from.x, to.y - from.y); });
    expect(along[0]).toBeCloseTo(along[1] ?? NaN, 9);
    expect(along[0]).toBeCloseTo(along[2] ?? NaN, 9);
    expect(seen(c, [30, 20, 2]).x).toBeCloseTo(from.x, 9);
  });

  it('shows near things larger only with perspective', () => {
    const [near, far]: [Place, Place] = [[20, 10, 0], [40, 30, 0]];
    expect(seen(camera(), near).pxPerM).toBe(seen(camera(), far).pxPerM);
    expect(seen(camera({ parallel: false }), near).pxPerM).toBeGreaterThan(seen(camera({ parallel: false }), far).pxPerM);
    expect(projector(camera({ parallel: false }), W, H)([-200, -200, 200])).toBeNull();
  });

  it('tells the shader where one looks from', () => {
    expect(viewer(camera({ elevationDeg: 90 })).place[2]).toBeCloseTo(1, 9);
    const { place, direction } = viewer(camera({ parallel: false, azimuthDeg: 0 }));
    expect(direction).toBe(false);
    // Looking up on the plan, the camera stands below the target.
    expect(place[0]).toBeCloseTo(30, 9);
    expect(place[1]).toBeLessThan(20);
    expect(place[2]).toBeGreaterThan(0);
  });

  it('fits a whole plan from every side', () => {
    const bounds = { minX: 0, minY: 0, maxX: 60, maxY: 40 };
    for (const parallel of [true, false]) {
      for (const elevationDeg of [15, 35, 60, 90]) {
        const spanM = wholeSpan(bounds, W / H, elevationDeg, parallel);
        for (let azimuthDeg = 0; azimuthDeg < 360; azimuthDeg += 15) {
          for (const p of [[0, 0, 0], [60, 0, 0], [60, 40, 0], [0, 40, 0], [0, 0, 2.7], [60, 40, 2.7]] satisfies Place[]) {
            const { x, y } = seen(camera({ spanM, azimuthDeg, elevationDeg, parallel }), p);
            expect(x > 0 && x < W && y > 0 && y < H, `${String(azimuthDeg)}° ${String(elevationDeg)}° ${String(parallel)} ${p.join()}`).toBe(true);
          }
        }
      }
    }
  });
});

describe('room for a name in a view from the side', () => {
  const at = (azimuthDeg: number, elevationDeg = 30) => roomSeen(camera({ azimuthDeg, elevationDeg }), { x: 0, y: 0, pxPerM: 10 }, 8, 3);
  it('follows the turn of the building', () => {
    expect(at(0).width).toBeCloseTo(80, 6);
    expect(at(90).width).toBeCloseTo(30, 6);
    expect(at(45).width).toBeCloseTo(30 * Math.SQRT2, 6);
  });
  it('is lower the flatter one looks', () => {
    expect(at(0, 90).height).toBeCloseTo(30, 6);
    expect(at(0, 30).height).toBeCloseTo(15, 6);
  });
});
