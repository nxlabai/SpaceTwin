import type { Surface as ItemSurface } from '../core/item-model.ts';
import type { Finish, WallFinish } from './finishes.ts';

/** How the colour of a surface varies. Everything is computed in the shader: no pictures, so no licences to keep. */
export const PATTERNS = ['plain', 'tile', 'planks', 'specks', 'carpet', 'clouds', 'brushed', 'leaf', 'panels', 'slats', 'boards', 'glow'] as const;
export type Pattern = (typeof PATTERNS)[number];

export interface Look {
  /** Colour under full light, as sRGB. */
  readonly colour: string;
  readonly pattern: Pattern;
  /** Size of one tile, plank or cloud, in metres. */
  readonly scaleM: number;
  /** 0 is a mirror, 1 is chalk. */
  readonly roughness: number;
}
const look = (colour: string, pattern: Pattern = 'plain', scaleM = 1, roughness = 0.9): Look => ({ colour, pattern, scaleM, roughness });

export type Surface =
  | `floor-${Finish}` | `wall-${Exclude<WallFinish, 'paint' | 'glass'>}` | ItemSurface | 'seat-light' | 'seat-light-seam'
  | 'wall' | 'skirting' | 'wall-top' | 'column' | 'door' | 'handle' | 'frame' | 'glass' | 'sill' | 'shutter' | 'safety' | 'ground';

/**
 * Colours aim at the reference picture, which shows them lit: see section 2 of DESIGN_GUIDELINES.md. Floors in the
 * middle of a room get a little less than full light, so the colours here are slightly lighter than the targets.
 */
export const LOOKS: Readonly<Record<Surface, Look>> = {
  'floor-tile': look('#e0cda8', 'tile', 0.6, 0.45), 'floor-planks': look('#d8c29d', 'planks', 0.12, 0.6), 'floor-wide-planks': look('#ae8e6b', 'planks', 0.2, 0.5),
  'floor-terrazzo': look('#d0d0cf', 'specks', 0.012, 0.4), 'floor-carpet': look('#bbbdc2', 'carpet', 0.5, 1), 'floor-epoxy': look('#c3c9ca', 'clouds', 5, 0.28),
  'floor-seamless': look('#eef1f1', 'plain', 1, 0.3), 'floor-concrete': look('#b3b0a8', 'clouds', 2.2, 0.85), 'floor-dark-epoxy': look('#8d959a', 'clouds', 4, 0.35),
  'floor-small-tile': look('#e9ebea', 'tile', 0.2, 0.35), 'floor-vinyl': look('#cbc7be', 'clouds', 3, 0.6), 'floor-highlight': look('#93cade', 'plain', 1, 0.7), 'floor-bare': look('#a39687', 'plain', 1, 1),
  wall: look('#f6f4ef'), skirting: look('#8d8f90'), 'wall-top': look('#1b1c1e', 'plain', 1, 0.95), column: look('#efede8'), door: look('#c49a68', 'brushed', 0.3, 0.6), handle: look('#6d7275', 'plain', 1, 0.3),
  'wall-panel': look('#dfe4e6', 'boards', 1, 0.45), 'wall-concrete': look('#b9b7b0', 'clouds', 1.6, 0.9), 'wall-wood': look('#c9a273', 'planks', 0.14, 0.6), 'wall-tile': look('#eceeed', 'tile', 0.3, 0.3),
  frame: look('#4a5054', 'plain', 1, 0.5), glass: look('#4a5054', 'plain', 1, 0.1), sill: look('#e8e8e6', 'plain', 1, 0.5), shutter: look('#a9b0b4', 'slats', 0.1, 0.4), safety: look('#e8b923', 'plain', 1, 0.7), ground: look('#131a22', 'plain', 1, 1),
  seat: look('#4b5157'), 'seat-seam': look('#2b2f33'), 'seat-light': look('#f3efe6'), 'seat-light-seam': look('#b9b1a2'), sofa: look('#7f93a0', 'carpet', 0.05), 'sofa-seam': look('#566670'),
  wood: look('#d6ae7c', 'brushed', 0.35, 0.55), 'wood-seam': look('#9a7b55'), leg: look('#5a5f63', 'plain', 1, 0.5), device: look('#2c3034', 'plain', 1, 0.4),
  cabinet: look('#e4e2dc', 'plain', 1, 0.7), 'cabinet-seam': look('#8f8d87'), pot: look('#d9d4ca'), leaf: look('#4f7f3a', 'leaf', 0.1), 'leaf-light': look('#7fa84f', 'leaf', 0.1),
  ceramic: look('#fbfbf9', 'plain', 1, 0.25), 'ceramic-seam': look('#c3c8ca', 'plain', 1, 0.5), bowl: look('#c9d6da', 'plain', 1, 0.2),
  metal: look('#d3d9dc', 'panels', 0.8, 0.4), 'metal-mid': look('#a9b6be', 'plain', 1, 0.35), carton: look('#c39a66', 'clouds', 0.3, 0.9), linen: look('#f4f1ea', 'carpet', 0.05), blanket: look('#8fa3b0', 'carpet', 0.05), glow: look('#fff6de', 'glow'), 'metal-dark': look('#7d888f', 'panels', 0.8, 0.5), belt: look('#343a3f', 'plain', 1, 0.8),
};
export const SURFACES = Object.keys(LOOKS) as readonly Surface[];
