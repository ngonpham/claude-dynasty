// 十二使君 officer registry (overlay of src/chars/index.js: same exports, same CHARS entry / kit contract — read that
// header). Each officer lives in his own folder, suquan/src/chars/<id>/index.js → export const CHAR (metadata + kit);
// this file only assembles them, so officers are added / reworked without touching each other.
// Text convention of this game: name / title / weapon / bio / lines .zh carry VIETNAMESE (the headline text), .en
// English; seal and lines.copy stay Hán (red seal, vertical calligraphy); courtesy = { zh: the Hán name, en: home }.
import { CHAR as DINHBOLINH } from './dinhbolinh/index.js';
import { CHAR as NGUYENBAC } from './nguyenbac/index.js';
import { CHAR as LEHOAN } from './lehoan/index.js';
import { CHAR as DINHLIEN } from './dinhlien/index.js';
import { CHAR as PHAMBACHHO } from './phambachho/index.js';
import { CHAR as KHUONGVIET } from './khuongviet/index.js';
import { CHAR as DOCANHTHAC } from './docanhthac/index.js';

export const CHARS = { dinhbolinh: DINHBOLINH, nguyenbac: NGUYENBAC, lehoan: LEHOAN, dinhlien: DINHLIEN, phambachho: PHAMBACHHO, khuongviet: KHUONGVIET, docanhthac: DOCANHTHAC };
/** The officer a battle falls back to when none (or an unknown id) is given. */
export const DEFAULT_CHAR = 'dinhbolinh';
export const CHAR_ORDER = ['dinhbolinh', 'nguyenbac', 'lehoan', 'dinhlien', 'phambachho', 'khuongviet', 'docanhthac'].filter((id) => CHARS[id]);

const faces = new Map();
/** Rendered head shot of `id` (chars/skin/<id>.face.jpg, tools/faces.mjs); rejects for officers without a model. */
function faceOf(id) {
  if (!faces.has(id)) faces.set(id, new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = new URL(`./skin/${id}.face.jpg`, import.meta.url).href; }));
  return faces.get(id);
}
const FACED = new Set([...CHAR_ORDER, 'kieuconghan', 'nguyensieu', 'ngoxuongvan']);

/** Paint a char's portrait into a canvas: his rendered head shot, or the 20×20 pixel face of one who has none. */
export function paintPortrait(cv, char) {
  const g = cv.getContext('2d'), { face, pal } = char.portrait;
  cv.dataset.who = char.id;                                                   // the dialogue canvas changes speakers while faces load
  const pixels = () => { cv.width = cv.height = 20; face.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) { g.fillStyle = pal[ch]; g.fillRect(x, y, 1, 1); } })); };
  if (!FACED.has(char.id)) return pixels();
  cv.width = cv.height = 192;
  faceOf(char.id).then((im) => { if (cv.dataset.who === char.id) g.drawImage(im, 0, 0, 192, 192); }, pixels);
}
