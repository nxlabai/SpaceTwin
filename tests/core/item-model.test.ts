import { describe, expect, it } from 'vitest';
import { CATALOGUE } from '../../src/core/catalogue.ts';
import { itemModel, usualHeight } from '../../src/core/item-model.ts';
import type { ItemKind } from '../../src/core/item-model.ts';
import type { FloorPlan, ItemShape } from '../../src/core/schema/index.ts';

type Outline = ItemShape['bodies'][number]['outlineM'];
type Category = FloorPlan['items'][number]['category'];
const box = (x: number, y: number, w: number, d: number): Outline => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
const ring = (n: number, radius: (i: number) => number): Outline => Array.from({ length: n }, (_, i) => [radius(i) * Math.cos((i * 2 * Math.PI) / n), radius(i) * Math.sin((i * 2 * Math.PI) / n)]);
const shape = (widthM: number, depthM: number, ...bodies: ItemShape['bodies']): ItemShape => ({ definitionId: 'x', widthM, depthM, bodies });
const single = (w: number, d: number, ...cellsM: Outline[]): ItemShape => shape(w, d, { outlineM: box(-w / 2, -d / 2, w, d), cellsM });

const CHAIR = { outlineM: box(-0.25, -0.28, 0.5, 0.54), cellsM: [box(-0.25, -0.2, 0.5, 0.46), box(-0.25, -0.28, 0.5, 0.07)] };

describe('kinds from category and size', () => {
  const kinds: readonly (readonly [string, Category, ItemShape, ItemKind])[] = [
    ['chair', 'furniture', shape(0.5, 0.54, CHAIR), 'seat'],
    ['sofa', 'furniture', single(2.2, 0.85, box(-0.9, -0.2, 0.9, 0.6), box(0, -0.2, 0.9, 0.6), box(-1.1, -0.42, 2.2, 0.2)), 'sofa'],
    ['desk', 'furniture', single(1.6, 0.8), 'table'],
    ['shelf', 'furniture', single(0.9, 0.4), 'cabinet'],
    ['partition', 'fixture', single(1.5, 0.03), 'panel'],
    ['plant', 'furniture', shape(1.1, 1.1, { outlineM: ring(32, (i) => (i % 2 === 0 ? 0.55 : 0.24)), cellsM: [] }), 'plant'],
    ['plinth', 'furniture', single(1.6, 1.6, box(-0.8, -0.8, 1.6, 1.6), box(-0.5, -0.5, 1, 1)), 'display'],
    ['toilet', 'fixture', single(0.4, 0.7), 'toilet'],
    ['basins', 'fixture', single(2.4, 0.55), 'counter'],
    ['press', 'equipment', single(2.4, 2), 'machine'],
    ['conveyor', 'equipment', single(14, 1.1), 'conveyor'],
    ['lamp', 'lighting', single(1.2, 0.3), 'lamp'],
  ];
  it.each(kinds)('%s', (_, category, own, kind) => {
    expect(itemModel(category, own).kind).toBe(kind);
  });

  it('a round table among its stools is a table, although a stool may be as large', () => {
    const stools = [0, 1, 2].map((i) => ({ outlineM: ring(12, () => 0.22).map(([x, y]): [number, number] => [x + 0.75 * Math.cos(i * 2.1), y + 0.75 * Math.sin(i * 2.1)]), cellsM: [] }));
    expect(itemModel('furniture', shape(1.7, 1.6, { outlineM: ring(20, () => 0.4), cellsM: [] }, ...stools)).kind).toBe('table');
  });
});

describe('solids', () => {
  it('stand on the floor, reach the stated height and stay inside the outline', () => {
    for (const [category, own] of [['furniture', shape(0.5, 0.54, CHAIR)], ['furniture', single(1.6, 0.8)], ['fixture', single(2.4, 0.55)], ['equipment', single(2.4, 2)], ['equipment', single(1.1, 14)]] as const) {
      const { solids, heightM } = itemModel(category, own);
      expect(Math.min(...solids.map((s) => s.fromM))).toBe(0);
      expect(Math.max(...solids.map((s) => s.toM))).toBe(heightM);
      for (const { outline, fromM, toM } of solids) {
        expect(toM).toBeGreaterThan(fromM);
        for (const [x, y] of outline) expect(Math.abs(x) <= own.widthM / 2 + 0.03 && Math.abs(y) <= own.depthM / 2 + 0.03).toBe(true);
      }
    }
  });

  it('a chair has a back that is higher than its seat', () => {
    const tops = itemModel('furniture', shape(0.5, 0.54, CHAIR)).solids.filter((s) => s.surface === 'seat').map((s) => s.toM);
    expect(tops).toEqual([0.45, 0.8]);
  });

  it('details drawn on a machine stand on its housing', () => {
    const { solids, heightM } = itemModel('equipment', single(2.4, 2, box(-1.2, -1, 2.4, 2), box(-0.9, -0.7, 1.8, 1.3), box(-0.4, -0.3, 0.8, 0.6)));
    const top = (surface: string) => Math.max(...solids.filter((s) => s.surface === surface).map((s) => s.toM));
    expect(top('metal')).toBeLessThan(top('metal-mid'));
    expect(heightM).toBeGreaterThan(top('metal-mid'));
  });

  it('an item without a shape is drawn from its size', () => {
    const { kind, solids } = itemModel('furniture', { widthM: 1.6, depthM: 0.8 });
    expect([kind, solids.length]).toEqual(['table', 5]);
  });

  it('are the same every time, plants included', () => {
    const plant = shape(1.1, 1.1, { outlineM: ring(32, (i) => (i % 2 === 0 ? 0.55 : 0.24)), cellsM: [] });
    expect(itemModel('furniture', plant)).toEqual(itemModel('furniture', plant));
  });
});

it('heights are marked as estimates, and machines keep the height of the rules for the drawing', () => {
  expect(usualHeight('furniture', single(1.6, 0.8))).toEqual({ basis: 'assumed', value: 0.73, rule: 'usual height: table' });
  expect(usualHeight('equipment', single(2.4, 2))).toBeNull();
  expect(usualHeight('lighting', single(1.2, 0.3))).toBeNull();
  expect(usualHeight('furniture', undefined)).toBeNull();
});

describe('things from the catalogue', () => {
  it.each(CATALOGUE.map((c) => [c.id, c] as const))('%s is what it says, as high as it says, and stays inside its outline', (id, item) => {
    const model = itemModel(item.category, item, false, id);
    expect(model.kind).toBe(item.kind);
    expect(model.solids.length).toBeGreaterThan(0);
    expect(Math.max(...model.solids.filter((s) => s.surface !== 'device' || id === 'television').map((s) => s.toM))).toBeCloseTo(model.heightM, 6);
    // Pictures stretch the model to the height of the item, which must not spoil its proportions. Lamps are one plain body.
    if (item.kind !== 'lamp') {
      expect(item.heightM / model.heightM).toBeGreaterThan(0.5);
      expect(item.heightM / model.heightM).toBeLessThan(2);
    }
    // Leaves reach over the outline.
    const slack = item.kind === 'plant' ? 0.1 : 0.011;
    for (const { outline, fromM, toM } of model.solids) {
      expect(toM).toBeGreaterThan(fromM);
      for (const [x, y] of outline) {
        expect(Math.abs(x)).toBeLessThanOrEqual(item.widthM / 2 + slack);
        expect(Math.abs(y)).toBeLessThanOrEqual(item.depthM / 2 + slack);
      }
    }
  });

  it('has no id twice', () => {
    expect(new Set(CATALOGUE.map((c) => c.id)).size).toBe(CATALOGUE.length);
  });
});
