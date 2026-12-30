// 水のノート（要件 F-027）：集めた響きの一覧。1ページ12個。まだ集めていない響きは、出る面の番号だけを見せ、水位は出さない
import { levelsOfSound } from '../logic/sounds.js';
import { phraseMarkup, textMarkup } from './text-layout.js';

export const NOTE_PAGE = 12;
const TOP_LEVEL = 12; // 絵のグラスの一番上にあたる水位

// 水が少ないグラスは明るく、多いグラスは暗く（盤面と同じ考え方）
const waterColor = level => {
  const t = Math.min(1, level / TOP_LEVEL), mix = (a, b) => Math.round(a + (b - a) * t);
  return `rgb(${mix(126, 34)},${mix(196, 96)},${mix(226, 160)})`;
};
export function glassesPicture(key) {
  const levels = levelsOfSound(key).map(l => l.toNumber());
  const w = 17, gap = 8, h = 48, left = (80 - levels.length * w - (levels.length - 1) * gap) / 2;
  const glasses = levels.map((level, i) => {
    const x = left + i * (w + gap), water = Math.max(3, (h - 3) * Math.min(1, level / TOP_LEVEL)), y = 4 + h - water;
    return `<rect x="${x}" y="4" width="${w}" height="${h}" rx="3" fill="#f3f9fd"/><path d="M${x + 1} ${y} H${x + w - 1} V${h + 1} Q${x + w - 1} ${h + 3} ${x + w - 3} ${h + 3} H${x + 3} Q${x + 1} ${h + 3} ${x + 1} ${h + 1}Z" fill="${waterColor(level)}"/><path d="M${x + 1} ${y} H${x + w - 1}" stroke="#1d4f88" stroke-width="1.4"/><rect x="${x}" y="4" width="${w}" height="${h}" rx="3" fill="none" stroke="#5d7f9c" stroke-width="1.4"/>`;
  }).join('');
  return `<svg viewBox="0 0 80 56" aria-hidden="true">${glasses}</svg>`;
}

// 出る面の番号。3つまでは全部、多いときは先頭の2つと「ほか」
export const stageText = stages => (stages.length > 3 ? `${stages.slice(0, 2).join('・')}面ほか` : `${stages.join('・')}面`);

export function notebookView(catalogue, book, page = 0, fresh = []) {
  // 出題を作り直して出なくなった響きも、集めた記録は残して後ろに並べる
  const known = new Set(catalogue.map(e => e.key));
  const entries = [...catalogue, ...[...book.found].filter(k => !known.has(k)).map(key => ({ key, stages: [] }))];
  const count = catalogue.filter(e => book.has(e.key)).length;
  const pages = Math.ceil(entries.length / NOTE_PAGE), current = Math.max(0, Math.min(pages - 1, page));
  const cells = entries.slice(current * NOTE_PAGE, (current + 1) * NOTE_PAGE).map((e, i) => {
    const no = current * NOTE_PAGE + i + 1, where = e.stages.length ? stageText(e.stages) : '今は出ない響き';
    if (!book.has(e.key)) return `<div class="note-cell empty" role="img" aria-label="まだ集めていない響き ${no}。${where}"><span class="note-unknown" aria-hidden="true">？</span><small aria-hidden="true">${where}</small></div>`;
    const isNew = fresh.includes(e.key);
    return `<button type="button" class="note-cell${isNew ? ' fresh' : ''}" data-note="${e.key}" aria-label="響き ${no}${isNew ? '（新しい）' : ''}。グラスの水位 ${e.key.split('-').join('と')}。押すと鳴る">${isNew ? '<b class="note-new">NEW</b>' : ''}${glassesPicture(e.key)}<small>${where}</small></button>`;
  }).join('');
  const lead = book.found.size ? '押すと、|そのときのグラスの音が鳴ります。|「？」は、書いてある面で|100点をとると集まります。'
    : '100点をとると、|そのときグラスが鳴らした響きが|ここに残ります。|「？」の面で|100点をめざしてみましょう。';
  return {
    count, total: catalogue.length, page: current,
    html: `<p class="note-count"><b>${count}</b> ／ ${catalogue.length}<span>${textMarkup('集めた響き')}</span></p><p class="note-lead">${phraseMarkup(lead)}</p><div class="note-grid">${cells}</div>`
      + `<nav class="pager note-pager" aria-label="水のノートのページ"><button type="button" class="ghost" data-note-page="${current - 1}" ${current > 0 ? '' : 'disabled'}>前へ</button><span>${current + 1} / ${pages}</span><button type="button" class="ghost" data-note-page="${current + 1}" ${current < pages - 1 ? '' : 'disabled'}>次へ</button></nav>`
  };
}
export function notebookPageOf(catalogue, key) {
  return Math.max(0, Math.floor(catalogue.findIndex(e => e.key === key) / NOTE_PAGE));
}
