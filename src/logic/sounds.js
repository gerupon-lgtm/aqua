// 水のノート（要件 F-027、6.3）：100点の回にグラスが鳴らした響きを集める。
// 響きは、落ち着いた状態で水のあるグラスの水位の組。空のグラスは数えず、同じ水位は1つにまとめる。
import { frac } from './fraction.js';

export const SOUNDS_KEY = 'aqua-sounds-v1';
const SOUNDS_FORMAT = 1;

// 1つの状態の計算結果から響きの名前を作る。例：水位2と4 → '2-4'。水がなければ null
export function soundOf(result) {
  const levels = Object.values(result.towers).filter(t => t.state === 'water').map(t => t.level).sort((a, b) => a.cmp(b));
  const names = [...new Set(levels.map(String))];
  return names.length ? names.join('-') : null;
}
export const levelsOfSound = key => key.split('-').map(frac);

// 水門の面は、開いた状態と閉じた状態をそれぞれ1つとして数える。同じ響きは重ねない
export const soundsOfStates = states => [...new Set(states.map(s => soundOf(s.result)).filter(Boolean))];

// 出題ごとの満点の響き（src/content/sounds.js）から、集められる響きの一覧を作る。並びは初めて出る面の順。
// 練習面（P0）の響きも集まるが、出る面の番号には数えない
export function soundCatalogue(drawSounds) {
  const found = new Map();
  for (const [draw, keys] of Object.entries(drawSounds)) {
    const number = Number(/^T(\d+)#/.exec(draw)?.[1] ?? 0);
    for (const key of keys) {
      if (!found.has(key)) found.set(key, new Set());
      if (number) found.get(key).add(number);
    }
  }
  return [...found].map(([key, stages]) => ({ key, stages: [...stages].sort((a, b) => a - b) }));
}

// 集めた響き。端末の中だけに置き、消さない（C-01・C-05）。読めない保存には書き込まず、開いている間だけ覚える
export class SoundBook {
  constructor(storage) {
    this.storage = storage;
    this.found = new Set();
    this.readable = true;
    try {
      const text = storage?.getItem(SOUNDS_KEY);
      if (text) {
        const saved = JSON.parse(text);
        if (saved?.format !== SOUNDS_FORMAT || !Array.isArray(saved.found) || !saved.found.every(k => typeof k === 'string')) throw new Error('unknown format');
        this.found = new Set(saved.found);
      }
    } catch { this.readable = false; }
  }
  has(key) { return this.found.has(key); }
  // 戻り値：{ added: 新しく集まった響き, saved: 端末に残せたか }
  add(keys) {
    const added = [...new Set(keys)].filter(k => !this.found.has(k));
    if (!added.length) return { added, saved: true };
    for (const k of added) this.found.add(k);
    if (!this.readable) return { added, saved: false };
    try {
      if (!this.storage) return { added, saved: false };
      this.storage.setItem(SOUNDS_KEY, JSON.stringify({ format: SOUNDS_FORMAT, found: [...this.found] }));
      return { added, saved: true };
    } catch { return { added, saved: false }; }
  }
  // すでに100点を取っている、今の内容版の出題の響きを、集めた扱いにする
  adopt(scores, drawSounds) {
    return this.add(Object.entries(drawSounds).filter(([draw]) => scores[draw]?.best === '100').flatMap(([, keys]) => keys));
  }
}
