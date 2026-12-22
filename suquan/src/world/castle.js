// Overlay of src/world/castle.js: the reserve-army spearman is a posed, baked soldier (crowd/view.js bakeFigure) instead of
// seven boxes. Same name, same frame (feet at the origin, facing +Z). It starts as a slim stand-in and takes its real shape
// when the body model is in.
import { figureGeometry as base } from 'engine/world/castle.js';
import { bakeInto } from '../crowd/view.js';

export * from 'engine/world/castle.js';

export function figureGeometry(band = 0xa82a1c, coat = 0x2a2226) {
  const g = base(band, coat);
  if (typeof document !== 'undefined') bakeInto(g, 'wrap', coat === 0x3a3428 ? band : 0x3a2a24);
  return g;
}
