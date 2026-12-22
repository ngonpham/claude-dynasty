// Overlay of src/post/post.js: the same renderer and post chain, graded for a clear natural picture instead of the
// engine's retro one: no palette quantisation, scan-row noise or colour fringe, a gentler contrast curve so shade keeps
// its detail, true-to-material saturation, a near blur that only softens what touches the lens, and native-resolution
// rendering (devicePixelRatio up to 2) that steps down when frames run long. A map's own post keys apply on top, except
// the ones that carry the retro look (KEEP).
import { createPost as base } from 'engine/post/post.js';

export * from 'engine/post/post.js';

const NATURAL = { levels: 255, dither: 1, ca: 0, rowNoise: 0, streak: 0, grain: 0.006, vignette: 0.16, bottom: 0.06, sharpen: 0.2,
  tmContrast: 2.0, tmMidOut: 0.15, sat: 1.06, lift: 0.004, shadowTint: [0.9, 0.98, 1.12], highTint: [1.06, 1.0, 0.9],
  nearBlur: 5, farBlur: 0.25, bloom: 0.45, rays: 0.55 };
const KEEP = ['levels', 'dither', 'ca', 'rowNoise', 'streak', 'grain', 'tmContrast', 'tmMidOut', 'sat', 'nearBlur', 'farBlur', 'bottom', 'vignette', 'shadowTint', 'highTint'];

export function createPost(o) {
  const post = base(o), { setSize, setLook, render } = post, q = new URLSearchParams(location.search);
  const pinned = q.has('hq') || q.has('dpr'), MIN = 0.75;
  let w = o.width, h = o.height, scale = Math.min(2, +(q.get('dpr') || globalThis.devicePixelRatio || 1));
  const apply = () => setSize(Math.round(w * scale), Math.round(h * scale));
  post.setSize = (W, H) => { w = W; h = H; apply(); };
  post.setLook = (def = {}) => { const m = { ...NATURAL, ...def }; for (const k of KEEP) m[k] = NATURAL[k]; setLook(m); };
  // sustained frames over budget (mean > 22 ms for ≈ 1.5 s) lower the render scale a notch; never back up (no pumping)
  let last = 0, ema = 16.7, slow = 0;
  post.render = (...a) => {
    const now = performance.now(), dt = last ? now - last : 16.7; last = now;
    if (!pinned && dt < 250 && scale > MIN) {
      ema += (dt - ema) * 0.06; slow = ema > 22 ? slow + 1 : 0;
      if (slow > 70) { scale = Math.max(MIN, scale * 0.82); slow = 0; ema = 16.7; apply(); }
    }
    render(...a);
  };
  post.setLook(); apply();
  return post;
}
