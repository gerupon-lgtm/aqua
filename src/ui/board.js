import { DRAIN_STEP_NAMES } from '../logic/play.js';
import { exactDecimal } from '../logic/fraction.js';
import { materialDefs, materialWater, drawGardenSoil, drawSocket, drawGardenPedestal, drawDrainPan, drawNozzleLip, drawGardenFeed } from './board-materials.js';
import { createOutletLabelLayout } from './outlet-label-layout.js';
import { outletAnnotations, quantityBadge, heightBadge, HEIGHT_BADGE, annotationRect } from './board-annotations.js';
import { feedPath } from './board-part-geometry.js';
import { equipmentAnnotations, captionRect, rectsOverlap } from './board-label-geometry.js';
import { drawFountain, drawRainbow } from './board-water-effects.js';
// 断面の盤面（SVG）。真横から見た図で、画面の上下がそのまま高さ（screens.md 2章）。
// 計算は分数で済ませてあり、ここでは描画の直前に小数へ直すだけ。
import { RAINBOW_AFTER_MS, RAINBOW_FADE_MS, guideGlowOpacity } from './visual-timing.js';

export const VIEW_W = 360;
export const VIEW_H = 470;
const GROUND = 370;
const TOWER_W = 34;
const SPRING_W = 46;
// 54面は左の盤が隣のグラス、中央の盤が右の給水塔を覆っていた。
// 表示上だけ間隔を広げる。高さ・接続・出題データはそのまま使う。
const DISPLAY_OFFSETS = { T54: { A: -12, T: 10 }, FREE: { A: -5, C: 5 } };
const displayX = (stage, x, id) => 18 + x * 32.4 + (DISPLAY_OFFSETS[stage.id]?.[id] ?? 0);

export function layoutFor(stage) {
  // 盤面の高さは、高い方の給水塔に合わせる（泉が2つの面、43〜48面）
  const H = Math.max(...[stage.spring, stage.spring2].filter(Boolean).map(sp => Number(sp.height)));
  // 壁とサイフォンの山も入る高さにする
  // 自由作成（T-07）は、つまみで山を動かしても倍率が変わらないよう、上端を stage.boardTop に固定する
  const top = Math.max(H, stage.boardTop ?? 0, ...(stage.walls ?? []).map(w => Number(w.height)), ...stage.candidates.filter(c => c.siphon).map(c => Number(c.siphon.crest)));
  const unit = Math.min(40, 300 / (top + 1));
  const xOf = (x, id) => displayX(stage, x, id);
  const nodes = new Map();
  for (const sp of [stage.spring, stage.spring2].filter(Boolean)) nodes.set(sp.id, { id: sp.id, kind: 'spring', cx: xOf(sp.x, sp.id), w: SPRING_W });
  for (const t of stage.towers) nodes.set(t.id, { id: t.id, kind: 'tower', cx: xOf(t.x, t.id), w: TOWER_W });
  const towerTop = GROUND - (H + 1) * unit;
  // 地面の下の段の間隔。4段ある面は少し詰めて、盤面の下に収める
  const maxDepth = Math.max(0, ...stage.candidates.map(c => c.depth ?? 0));
  const depthGap = Math.min(22, (VIEW_H - GROUND - 22) / Math.max(maxDepth, 1));
  // 同じグラスの左右・深さの違う管にも専用の取り付け位置を割り当てる。
  // 旧式の (depth−2)*7 は、8面などで別の管の縦部分を同じ位置にしていた。
  const ports = new Map();
  for (const n of nodes.values()) {
    const attached = stage.candidates.filter(c => !c.siphon && (c.a === n.id || c.b === n.id));
    attached.sort((a, b) => {
      const ax = nodes.get(a.a === n.id ? a.b : a.a).cx;
      const bx = nodes.get(b.a === n.id ? b.b : b.a).cx;
      return (ax < n.cx ? 0 : 1) - (bx < n.cx ? 0 : 1)
        || (ax < n.cx ? a.depth - b.depth : b.depth - a.depth) || a.id.localeCompare(b.id);
    });
    attached.forEach((c, i) => {
      if (!ports.has(c.id)) ports.set(c.id, {});
      ports.get(c.id)[n.id] = n.cx + (i - (attached.length - 1) / 2) * 14;
    });
  }
  return { H, unit, nodes, ports, towerTop, depthGap, stage, yOf: level => GROUND - level * unit };
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 画面の線幅はそろえる。計算上の3段階は丸い太・中・細で伝える（発案者）。
const WIDTH = { 1: 5.5, 2: 5.5, 3: 5.5 };

// 管の通り道：グラスの底から地面の下へ下り、横へ進んで、相手の底へ上がる。
// サイフォンはグラスの中の入口から上がり、壁の上の山を越えて、相手の入口へ下りる（logic-design 3章）
function basePipePath(layout, c) {
  const a = layout.nodes.get(c.a);
  const b = layout.nodes.get(c.b);
  const [left, right] = a.cx <= b.cx ? [a, b] : [b, a];
  const reversed = left.id !== c.a;
  const r = 9;
  if (c.siphon) {
    const x1 = left.cx + 7;
    const x2 = right.cx - 7;
    const yIn = layout.yOf(Number(c.siphon.inlet));
    const yTop = layout.yOf(Number(c.siphon.crest));
    const d = `M${x1} ${yIn} L${x1} ${yTop + r} Q${x1} ${yTop} ${x1 + r} ${yTop} L${x2 - r} ${yTop} Q${x2} ${yTop} ${x2} ${yTop + r} L${x2} ${yIn}`;
    return { d, reversed, mx: (x1 + x2) / 2, my: yTop, pts: [[x1, yIn], [x1, yTop], [x2, yTop], [x2, yIn]] };
  }
  const x1 = layout.ports.get(c.id)[left.id];
  const x2 = layout.ports.get(c.id)[right.id];
  const y = GROUND + 12 + c.depth * layout.depthGap;
  const d = `M${x1} ${GROUND - 2} L${x1} ${y - r} Q${x1} ${y} ${x1 + r} ${y} L${x2 - r} ${y} Q${x2} ${y} ${x2} ${y - r} L${x2} ${GROUND - 2}`;
  return { d, reversed, mx: (x1 + x2) / 2, my: y, gx: x1 + (x2 - x1) * 0.72, pts: [[x1, GROUND - 2], [x1, y], [x2, y], [x2, GROUND - 2]] };
}

function bridgePath({ left, right, y }, route) {
  const reach = Math.min(12, left - route.pts[1][0] - 9, route.pts[2][0] - right - 9);
  const bend = Math.min(6, reach * .6);
  return `M${left - reach} ${y} C${left - bend} ${y} ${left - bend} ${y - 8} ${left} ${y - 8} H${right} C${right + bend} ${y - 8} ${right + bend} ${y} ${right + reach} ${y}`;
}

export function pipePath(layout, c) {
  const route = basePipePath(layout, c);
  if (c.siphon || !layout.stage) return route;
  const crosses = pipeCrossings(layout, layout.stage).filter(cross => cross.id === c.id);
  if (!crosses.length) return route;
  // またぎを後付けの絵にせず、管本体の連続した道筋へ含める。接続点と段は維持する。
  const [[x1, y0], [, y], [x2]] = route.pts;
  const middle = crosses.map(cross => bridgePath(cross, route).replace(/^M/, 'L')).join(' ');
  return { ...route, d: `M${x1} ${y0} L${x1} ${y - 9} Q${x1} ${y} ${x1 + 9} ${y} ${middle} L${x2 - 9} ${y} Q${x2} ${y} ${x2} ${y - 9} L${x2} ${y0}` };
}

// 札は管の水平部分に置く。ほかの管の縦部分や水門を覆わない場所を優先する。
const pipeLabelCache = new WeakMap();
export function pipeLabelPositions(layout, stage) {
  if (pipeLabelCache.has(layout)) return pipeLabelCache.get(layout);
  const routes = stage.candidates.map(c => ({ c, p: pipePath(layout, c) }));
  const reserved = equipmentAnnotations(layout, stage, pipePath).all;
  const positions = new Map();
  const choicesFor = routes.map(({ c, p }) => {
    // 最下段の管は動かさず、札だけを5pxまで上げて盤内へ収める。
    const labelY = Math.min(p.my, VIEW_H - 15);
    const lo = p.pts[1][0] + 8, hi = p.pts[2][0] - 8;
    const choices = [p.mx];
    for (let x = lo; x <= hi; x += 2) choices.push(x);
    const cost = x => {
      let score = Math.abs(x - p.mx) * .01;
      for (const { c: other, p: q } of routes) {
        if (other.id === c.id) continue;
        for (const [a, b] of [[q.pts[0], q.pts[1]], [q.pts[2], q.pts[3]]]) {
          if (labelY < Math.min(a[1], b[1]) - 14 || labelY > Math.max(a[1], b[1]) + 14) continue;
          score += Math.max(0, 19 - Math.abs(x - a[0])) * 10;
        }
      }
      if (c.gate) score += Math.max(0, 28 - Math.abs(x - (p.gx ?? p.mx))) * 10;
      for (const r of reserved) {
        const gap = Math.hypot(Math.max(r.l - x, 0, x - r.r), Math.max(r.t - labelY, 0, labelY - r.b));
        score += Math.max(0, 16.5 - gap) * 400;
      }
      return score;
    };
    choices.sort((a, b) => cost(a) - cost(b));
    const options = [...new Set(choices)].map(x => ({ x, y: labelY, cost: cost(x) }));
    const clear = options.filter(p => !reserved.some(r => Math.hypot(Math.max(r.l - p.x, 0, p.x - r.r), Math.max(r.t - p.y, 0, p.y - r.b)) < 15.2)
      && !routes.some(({ c: other, p: q }) => other.id !== c.id && [[q.pts[0], q.pts[1]], [q.pts[2], q.pts[3]]].some(([a, b]) => p.y >= Math.min(a[1], b[1]) - 7 && p.y <= Math.max(a[1], b[1]) + 7 && Math.abs(p.x - a[0]) < 15.2)));
    return { id: c.id, options: clear.length ? clear : options };
  }).sort((a, b) => a.options.length - b.options.length || a.id.localeCompare(b.id));
  // 隣の段まで含めて札を置く。後から来た札を水門か別の札へ押し込まない。
  let attempts = 0;
  const place = index => {
    if (index === choicesFor.length) return true;
    if (++attempts > 12000) return false;
    const row = choicesFor[index];
    for (const p of row.options) {
      if ([...positions.values()].some(q => Math.hypot(q.x - p.x, q.y - p.y) < 29.6)) continue;
      positions.set(row.id, { x: p.x, y: p.y });
      if (place(index + 1)) return true;
      positions.delete(row.id);
    }
    return false;
  };
  if (!place(0)) {
    // 自由作成の非常に密な回路でも描画は継続する。隠れる量が最小の場所へ置く。
    positions.clear();
    for (const row of choicesFor) {
      const score = p => p.cost + [...positions.values()].reduce((n, q) => n + Math.max(0, 29.6 - Math.hypot(q.x - p.x, q.y - p.y)) * 10000, 0);
      const p = [...row.options].sort((a, b) => score(a) - score(b))[0];
      positions.set(row.id, { x: p.x, y: p.y });
    }
  }
  pipeLabelCache.set(layout, positions);
  return positions;
}

// 盤面の点から、いちばん近い管を探す（編集中のタップ）。管の通り道を折れ線として距離を計算する。
// 管は端で7ほどの間隔で並ぶので、重なったタップ領域の上下関係で選ぶと隣の管を拾ってしまう。
// 画面の要素を調べずに計算だけで決めるので、スマホでも軽い
export function pipeAt(layout, stage, x, y, reach = 14) {
  let best = null;
  let bestDist = reach;
  for (const c of stage.candidates) {
    const { pts } = pipePath(layout, c);
    for (let i = 0; i < pts.length - 1; i++) {
      const d = segmentDistance(x, y, pts[i], pts[i + 1]);
      if (d < bestDist) { bestDist = d; best = c.id; }
    }
  }
  return best;
}

function segmentDistance(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// 地中の交差は合流ではない。水平の管に小さなまたぎを置き、奥の縦管を一部隠す。
// 段や接続点は動かさず、近い交差は1つのまたぎにまとめる。
const crossingCache = new WeakMap();
export function pipeCrossings(layout, stage) {
  if (crossingCache.has(layout)) return crossingCache.get(layout);
  const routes = stage.candidates.filter(c => !c.siphon).map(c => ({ c, p: basePipePath(layout, c) }));
  const crossings = [];
  for (const { c, p } of routes) {
    const xs = new Set();
    for (const { c: other, p: q } of routes) {
      if (c.id === other.id) continue;
      for (const [a, b] of [[q.pts[0], q.pts[1]], [q.pts[3], q.pts[2]]]) {
        if (a[0] > p.pts[1][0] + 12 && a[0] < p.pts[2][0] - 12 && p.my > a[1] + 13 && p.my < b[1] - 13) xs.add(a[0]);
      }
    }
    let group;
    for (const x of [...xs].sort((a, b) => a - b)) {
      if (group && x - group.right < 22) group.right = x;
      else { group = { id: c.id, left: x, right: x, y: p.my }; crossings.push(group); }
    }
  }
  crossingCache.set(layout, crossings);
  return crossings;
}

function drawCrossings(out, layout, stage, model, svgId = '') {
  for (const [i, cross] of pipeCrossings(layout, stage).entries()) {
    const { id, left, right, y } = cross;
    const c = stage.candidates.find(c => c.id === id);
    const w = WIDTH[Number(model.thinness(c))] ?? 6.5;
    const d = bridgePath(cross, basePipePath(layout, c)), clip = `${svgId || 'board'}-bridge-${i}`;
    // 下の管を地色の四角で消さない。曲がった管そのものと細い影だけを最前面へ描く。
    out.push(`<defs><clipPath id="${clip}"><rect x="${left - 18}" y="${y - 15}" width="${right - left + 36}" height="23"/></clipPath></defs><g class="pipe-bridge" data-pipe-bridge="${id}" clip-path="url(#${clip})"><path class="bridge-shadow" d="${d}" fill="none" stroke="#51483e" stroke-width="${w + 6}" stroke-linecap="round" opacity=".25" pointer-events="none"/>`);
    // 管全体と同じ道筋・色・流れの点を使い、交差の前後で色や点の位置を変えない。
    drawPipe(out, layout, c, model, true);
    if (model.phase === 'edit') out.push(`<path d="${d}" fill="none" stroke="transparent" stroke-width="20"/>`);
    out.push('</g>');
  }
}

const THICK_LABEL = { 1: '太', 2: '中', 3: '細' };

const outletLabels = createOutletLabelLayout({ basinPlacement, pipePath, pipeCrossings, pipeLabelPositions, boardViewBox });
export function outletLabelPositions(layout, stage) {
  return new Map([...outletLabels.placements(layout, stage)].map(([id, value]) => [id, value.size]));
}

function thicknessBadge(out, x, y, thin, { on = false, round = true, adjustable = false, id = '', outlet = null } = {}) {
  const radius = outlet ? 13 : 14;
  // 噴水盤の出口の管は選べない。選べる管の白い札・青い縁と区別し、灰色の地に薄い縁で示す（2026-12-31 発案者了承）
  const ink = on ? '#ffffff' : outlet ? '#4a5c6c' : '#173f70';
  out.push(`<g class="pipe-label${outlet ? ' elbow-size' : ''}" ${outlet ? `data-outlet="${esc(outlet.id)}" ` : ''}data-pipe-label="${esc(id)}" pointer-events="${id.startsWith('outlet-') ? 'none' : 'all'}" aria-label="配管${esc(id)} ${THICK_LABEL[thin]} 数字${thin}">`);
  out.push(`<rect x="${x - radius}" y="${y - radius}" width="${radius * 2}" height="${radius * 2}" rx="${round ? radius : 5}" fill="${on ? '#1d56a0' : outlet ? '#e3e9ee' : '#fffefa'}" stroke="${outlet ? '#93a3b1' : '#1d4f88'}" stroke-width="${outlet ? 1 : 1.3}" ${adjustable ? 'stroke-dasharray="2 1.5"' : ''}/>`);
  out.push(`<text x="${x}" y="${y - 2.5}" text-anchor="middle" font-size="11" font-weight="700" fill="${ink}">${THICK_LABEL[thin] ?? thin}</text><text x="${x}" y="${y + 10}" text-anchor="middle" font-size="13" font-weight="700" fill="${ink}">${thin}</text></g>`);
}

// ---- 盤面のバッジ（デザイン表 ui-badges A を図形で再現。2026-11-01 発案者が雰囲気 A を選択） ----
// 共通の名札。必要量はboard-annotations.jsの固定した一行版を使い、
// 開始前の空欄／OKの青とチェック／NGの赤系とマイナスを切り替える。
const BADGE_TONE = {
  light: { fill: '#ffffff', edge: '#1d4f88', inner: 'rgba(29, 79, 136, .22)', ink: '#17314c', icon: '#1d4f88' },
  blue: { fill: '#1d56a0', edge: '#163f78', inner: 'rgba(255, 255, 255, .45)', ink: '#ffffff', icon: '#ffffff' },
  orange: { fill: '#dc5a2c', edge: '#b4421c', inner: 'rgba(255, 255, 255, .45)', ink: '#ffffff', icon: '#ffffff' },
  slate: { fill: '#4b5e77', edge: '#36475d', inner: 'rgba(255, 255, 255, .4)', ink: '#ffffff', icon: '#ffffff' },
  gold: { fill: '#ffe19c', edge: '#956e21', inner: '#fff6dc', ink: '#17314c', icon: '#1d4f88' },
  // 前回の水面の線と同じ色（--prev）
  prev: { fill: '#fffaf0', edge: '#9a7a3a', inner: 'rgba(154, 122, 58, .25)', ink: '#6e5320', icon: '#9a7a3a' }
};
// 印（中心 0,0、おおよそ 9×9）
const BADGE_ICON = {
  drop: c => `<path d="M0 -4.6 C2.4 -1.6 3.4 0.3 3.4 1.6 A3.4 3.4 0 0 1 -3.4 1.6 C-3.4 0.3 -2.4 -1.6 0 -4.6 Z" fill="${c}"/>`,
  target: c => `<circle r="3.6" fill="none" stroke="${c}" stroke-width="1.4"/><circle r="1.4" fill="${c}"/>`,
  gate: c => `<rect x="-4" y="-4" width="1.6" height="8" fill="${c}"/><rect x="2.4" y="-4" width="1.6" height="8" fill="${c}"/><path d="M-2.4 -1.6 H2.4 M-2.4 1.6 H2.4" stroke="${c}" stroke-width="1.1"/>`,
  mouth: c => `<rect x="-3.8" y="-3.8" width="7.6" height="7.6" rx="1" fill="none" stroke="${c}" stroke-width="1.3"/><rect x="-2.2" y="-2.2" width="4.4" height="2.6" fill="${c}"/>`,
  pipe: (c, t = 1) => { const h = { 1: 3.4, 2: 2.2, 3: 1.2 }[t] ?? 2.2; return `<rect x="-3.4" y="${-h / 2}" width="6.8" height="${h}" fill="${c}"/><rect x="-4.6" y="-2.6" width="1.6" height="5.2" rx=".4" fill="${c}"/><rect x="3" y="-2.6" width="1.6" height="5.2" rx=".4" fill="${c}"/>`; },
};
const BADGE_MARK = {
  check: '<path d="M-2.6 0.2 L-0.7 2.1 L2.8 -2.2" fill="none" stroke="#f2c14e" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  plus: '<path d="M-2.4 0 H2.4 M0 -2.4 V2.4" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>',
  minus: '<path d="M-2.4 0 H2.4" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>'
};
const textWidth = (text, size) => [...String(text)].reduce((n, ch) => n + (/[\x20-\x7e]/.test(ch) ? size * 0.6 : size * 1.02), 0);
// x：align が 'middle' なら中心、'start' なら左端。戻り値は幅
function badge(out, { x, y, text, icon, iconArg, tone = 'light', mark = null, align = 'middle', size = 9.5, dashed = false, h = 15, width = null }) {
  const t = BADGE_TONE[tone];
  const iconW = icon ? 12 : 0;
  const markW = mark ? 13 : 0;
  const w = width ?? Math.round(6 + iconW + textWidth(text, size) + 6 + markW);
  // 盤面の端で切れないよう、内側に収める
  const x0 = Math.min(VIEW_W - w - 2, Math.max(2, align === 'start' ? x : x - w / 2));
  const y0 = y - h / 2;
  out.push(`<g class="board-badge" pointer-events="none">`);
  out.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="3.5" fill="${t.fill}" stroke="${t.edge}" stroke-width="1.2" ${dashed ? 'stroke-dasharray="2.5 1.8"' : ''}/>`);
  out.push(`<rect x="${x0 + 1.6}" y="${y0 + 1.6}" width="${w - 3.2}" height="${h - 3.2}" rx="2.2" fill="none" stroke="${t.inner}" stroke-width=".8"/>`);
  if (icon) out.push(`<g transform="translate(${x0 + 9} ${y})">${BADGE_ICON[icon](t.icon, iconArg)}</g>`);
  out.push(`<text x="${x0 + 6 + iconW + textWidth(text, size) / 2}" y="${y + size * 0.36}" font-size="${size}" font-weight="700" fill="${t.ink}" text-anchor="middle" class="board-badge-text">${text}</text>`);
  if (mark) {
    const mx = x0 + w - markW;
    out.push(`<line x1="${mx}" y1="${y0 + 3}" x2="${mx}" y2="${y0 + h - 3}" stroke="${t.inner}" stroke-width=".9"/><g transform="translate(${mx + markW / 2} ${y})">${BADGE_MARK[mark]}</g>`);
  }
  out.push('</g>');
  return w;
}
const VERDICT_BADGE = { exact: ['blue', 'check'], over: ['orange', 'minus'], short: ['orange', 'minus'] };

// 採用した絵（docs/assets.md。2026-11-01 発案者が全体の雰囲気 A「白い陶器」を選択）。
// 候補から scripts/prepare-art.py で配信用の大きさに変換したもの。model.art === false のときは図形の仮の絵（テスト用）
const ART_BASE = new URL('../../public/graphics/', import.meta.url).href;
const art = file => `${ART_BASE}${file}`;
const ADOPTED = Object.freeze({ bg: true, spring: true, glass: true, basin: true, fountain: true });
// 縦に伸ばす3分割の部品：上と下は幅に合わせて縮め、中は高さいっぱいに伸ばす（中は縦にむらのない絵）
function sliced(out, dir, x, y, w, h, srcW, topH, bottomH) {
  const k = w / srcW;
  const t = topH * k, b = bottomH * k;
  out.push(`<image href="${art(`${dir}-middle.png`)}" x="${x}" y="${y + t - 0.5}" width="${w}" height="${Math.max(0, h - t - b + 1)}" preserveAspectRatio="none"/>`);
  out.push(`<image href="${art(`${dir}-top.png`)}" x="${x}" y="${y}" width="${w}" height="${t}" preserveAspectRatio="none"/>`);
  out.push(`<image href="${art(`${dir}-bottom.png`)}" x="${x}" y="${y + h - b}" width="${w}" height="${b}" preserveAspectRatio="none"/>`);
}

// 1本の配管を描く。サイフォンの未開通は山に空気（泡）がたまった様子で示す（要件5.2、screens.md 2章）
function drawPipe(out, layout, c, model, overlay = false) {
  const { connected, phase, view, primed, selected } = model;
  const { d, reversed, mx, my, gx = mx } = pipePath(layout, c);
  const on = connected.has(c.id);
  const thin = Number(model.thinness(c));
  const w = WIDTH[thin] ?? 5;
  const flowInfo = phase !== 'edit' ? view?.result.pipes[c.id] : null;
  const broken = phase !== 'edit' && view?.broken?.has(c.id);
  const isPrimed = c.siphon && primed.has(c.id);
  const filled = on && ((phase !== 'edit' && flowInfo?.wet) || (phase === 'edit' && isPrimed));
  // 土にも空にも埋もれない青と白の二重の光。管そのものと札は上に描く。
  if (!overlay && model.guide === `pipe:${c.id}`) {
    const glow = guideGlowOpacity(model.time, model.reducedMotion).toFixed(3);
    out.push(`<g class="guide-pipe" pointer-events="none"><path class="guide-bloom" d="${d}" fill="none" stroke="#2bbaff" stroke-width="${w + 24}" opacity="${glow}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#0875cb" stroke-width="${w + 12}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#ffffff" stroke-width="${w + 7}" stroke-linecap="round" stroke-linejoin="round"/></g>`);
  }
  if (!overlay) out.push(`<g class="pipe${on ? ' on' : ''}" data-pipe="${c.id}">`);
  if (on) {
    if (selected === c.id) out.push(`<path d="${d}" fill="none" stroke="var(--gold)" stroke-width="${w + 10}" stroke-linecap="round" stroke-linejoin="round" opacity=".45"/>`);
    // つないだ管は、編集中は青いふちと淡い青の中身で、候補（灰色の点線）とはっきり分ける
    const edge = phase === 'edit' ? 'var(--blue)' : 'var(--pipe-edge)';
    const core = filled && !broken ? 'var(--water-mid)' : phase === 'edit' ? 'var(--pipe-on)' : 'var(--pipe-empty)';
    out.push(`<path d="${d}" fill="none" stroke="${edge}" stroke-width="${w + 4}" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${core}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`);
    // 白い陶器の管のつや（見本 A）。中身の上に細い白い線を重ねる。水が流れているときは流れの点を見せるため重ねない
    out.push(`<path d="${d}" fill="none" stroke="#ffffff" stroke-width="${Math.max(.6, w * 0.15)}" stroke-linecap="round" stroke-linejoin="round" opacity="${filled && !broken ? .3 : .7}" transform="translate(0 ${-w * 0.18})"/>`);
    if (filled && !broken && flowInfo && !flowInfo.flow.isZero()) {
      const speed = Math.max(0.6, 3.2 / Math.min(6, Math.abs(flowInfo.flow.toNumber())));
      const forward = (flowInfo.flow.sign() > 0) !== reversed;
      // 流れの白い点。盤面は毎フレーム描き直すので、CSSのアニメーションだと毎回最初に戻って動かない（スマホで起きる）。
      // 時刻から位置を計算する。点の間隔13を speed 秒で進む
      const shift = model.reducedMotion ? 0 : ((model.time / 1000 / speed) * 26) % 26;
      out.push(`<path d="${d}" fill="none" class="current" stroke-width="${Math.max(2, w - 4)}" stroke-dashoffset="${(forward ? -shift : shift).toFixed(2)}"/>`);
    }
    if (c.siphon && (!isPrimed || broken)) {
      for (const dx of [-8, 0, 8]) out.push(`<circle cx="${mx + dx}" cy="${my}" r="${Math.max(2, w / 2 - 1)}" fill="#ffffff" stroke="var(--pipe-edge)" stroke-width="1"/>`);
    }
  } else {
    // 候補も本当の太さで描く（点線のふち＋淡い中身）。つなぐ前から太さの違いが見える
    out.push(`<path d="${d}" fill="none" stroke="var(--pipe-off)" stroke-width="${w + 3}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="6 5" opacity=".7"/>`);
    out.push(`<path d="${d}" fill="none" stroke="var(--card)" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>`);
    out.push(`<path d="${d}" fill="none" stroke="#e3ebf3" stroke-width="${Math.max(1, w * 0.3)}" stroke-linecap="round" stroke-linejoin="round" opacity=".9" transform="translate(0 ${w * 0.2})"/>`);
  }
  if (!overlay && phase === 'edit') out.push(`<path d="${d}" fill="none" stroke="transparent" stroke-width="20" class="hit" data-pipe="${c.id}"/>`);
  if (!overlay) out.push(`</g>`);
}

// 管を全部描いたあとで札を描く。後から描いた管で札が隠れることを防ぐ。
function drawPipeLabel(out, layout, c, model, position) {
  const on = model.connected.has(c.id), thin = Number(model.thinness(c));
  const { my, gx = pipePath(layout, c).mx } = pipePath(layout, c);
  const { phase } = model;
  if (on || phase === 'edit') {
    const { x, y } = position;
    if (model.guide === `pipe:${c.id}`) {
      const glow = guideGlowOpacity(model.time, model.reducedMotion).toFixed(3);
      out.push(`<g class="guide-spark" opacity="${glow}" fill="#ffffff" stroke="#1a9ddd" stroke-width=".7" pointer-events="none">`);
      for (const [dx, dy] of [[-20,-18],[20,-18],[-20,18],[20,18]]) out.push(`<path d="M${x + dx} ${y + dy - 5} l1.4 3.6 3.6 1.4 -3.6 1.4 -1.4 3.6 -1.4 -3.6 -3.6 -1.4 3.6 -1.4Z"/>`);
      out.push(`</g><circle cx="${x}" cy="${y}" r="18" fill="#ffffff" stroke="#0875cb" stroke-width="2.5" pointer-events="none"/>`);
    }
    thicknessBadge(out, x, y, thin, { on, round: model.pipeBadge !== 'pill', adjustable: !on && Boolean(c.adjustable), id: c.id });
  }
  if (c.gate) {
    const closed = model.gateClosed;
    // 印は操作を受け取らない（下の配管のタップを邪魔しない）
    out.push(`<rect class="gate-body" data-gate="${esc(c.id)}" x="${gx - 5}" y="${my - 9}" width="10" height="18" rx="2" fill="${closed ? 'var(--ink)' : 'var(--card)'}" stroke="var(--ink)" stroke-width="1.5" pointer-events="none"/>`);
    const p = equipmentAnnotations(layout, layout.stage, pipePath).gates.get(c.id);
    if (Math.abs(p.x - gx) > 1 || Math.abs(p.y - (my - 19)) > 1) out.push(`<path class="gate-caption-leader" data-gate-caption="${esc(c.id)}" d="M${gx} ${my - 9} L${p.x} ${p.y}" stroke="#243b50" stroke-width="1" fill="none" pointer-events="none"/>`);
    badge(out, { x: p.x, y: p.y, text: closed ? '閉' : '水門', tone: closed ? 'slate' : 'blue', size: 8, h: 13, width: p.w });
  }
}

// 水の色：少ないグラスは明るく、多いグラスは暗く（要件5.5）
function waterColor(level, H) {
  const t = Math.max(0, Math.min(1, level / Math.max(H, 1)));
  const light = [140, 205, 243];
  const deep = [34, 96, 166];
  const mix = light.map((v, i) => Math.round(v + (deep[i] - v) * t));
  return `rgb(${mix.join(',')})`;
}

function surfacePath(x0, x1, y, amp, phase) {
  if (amp < 0.05) return `M${x0} ${y} L${x1} ${y}`;
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const x = x0 + ((x1 - x0) * i) / 12;
    pts.push(`${i ? 'L' : 'M'}${x.toFixed(1)} ${(y + Math.sin(phase + i * 0.9) * amp).toFixed(2)}`);
  }
  return pts.join(' ');
}

function basinShape(cx) {
  const top = GROUND - 34;
  return {
    top, left: cx - 29, right: cx + 29,
    bowl: `M${cx - 31} ${top} L${cx + 31} ${top} L${cx + 22} ${GROUND - 4} Q${cx} ${GROUND + 3} ${cx - 22} ${GROUND - 4} Z`
  };
}

export function basinPlacement(layout, outlet) {
  const node = layout.nodes.get(outlet.tower);
  // 全30面共通の固定サイズ。左12px（グラス幅の約1/3）を底まで見せる。
  const cx = node.cx + 26;
  return { cx, width: 62, left: cx - 31, right: cx + 31 };
}

// スマホでは、部品のない上空だけを表示範囲から外す。座標・配管の道筋は変えない。
// 実行前から噴水・虹・札の場所も含め、途中で倍率が変わらないようにする。
const compactViewCache = new WeakMap();
export function boardViewBox(layout, stage, compact = false) {
  if (!compact) return `0 0 ${VIEW_W} ${VIEW_H}`;
  if (!compactViewCache.has(layout)) {
    // 給水塔の札（「給水塔」「高さn」）の上に余白を残す。iPhone（XR、v0.23.0）では盤面の枠が数px低いと札の上半分が切れたため、
    // 札の上端（水面−40）からさらに約16の余白をとる
    const tops = [layout.towerTop - 12, layout.yOf(layout.H) - 56];
    for (const wall of stage.walls ?? []) tops.push(layout.yOf(Number(wall.height)) - 12);
    for (const c of stage.candidates.filter(c => c.siphon)) tops.push(pipePath(layout, c).my - (stage.free ? 44 : 32));
    for (const o of stage.outlets) tops.push(layout.yOf(Number(o.height)) - 34 - 90);
    const top = Math.max(0, Math.floor(Math.min(...tops)));
    compactViewCache.set(layout, `0 ${top} ${VIEW_W} ${VIEW_H - top}`);
  }
  return compactViewCache.get(layout);
}

// model: { stage, layout, connected:Set, primed:Set, thinness(c), selected, phase, levels:Map(id→number|null),
//          settled, view:{result, outlets, broken}（今見せている状態の計算結果）, gateClosed,
//          prevLevels:Map, time, reducedMotion, highlight:{id, until} }
export function renderBoard(svg, model) {
  const { stage, layout, phase, levels, settled, prevLevels, time, reducedMotion } = model;
  const pick = model.art === false ? {} : ADOPTED;
  const evaluation = model.view;
  const { H, unit, towerTop } = layout;
  const out = [];
  const foreground = [];
  materialDefs(out);
  out.push(`<defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--sky-top)"/><stop offset="1" stop-color="var(--sky-bottom)"/></linearGradient>
    <linearGradient id="glassfill" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff" stop-opacity=".75"/><stop offset=".5" stop-color="#ffffff" stop-opacity=".35"/><stop offset="1" stop-color="#ffffff" stop-opacity=".7"/></linearGradient>
    <linearGradient id="porcelain" x1="0" y1="0" x2=".3" y2="1"><stop stop-color="#ffffff"/><stop offset=".5" stop-color="#fffefa"/><stop offset="1" stop-color="#d6dfe7"/></linearGradient>
    <linearGradient id="soil" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#d7b783"/><stop offset="1" stop-color="#ac8058"/></linearGradient>
    <pattern id="pebbles" width="73" height="47" patternUnits="userSpaceOnUse"><path d="M0 10 Q18 4 38 11 T73 9 M0 39 Q22 33 45 39 T73 36" fill="none" stroke="#916d4c" stroke-width=".6" opacity=".3"/><path d="M9 20 l3 -2 4 1 1 3 -5 1 Z M49 7 l4 -1 2 3 -4 1 Z M34 37 l3 -2 5 2 -1 3 -5 0 Z" fill="#ead3aa" stroke="#9e7b55" stroke-width=".6"/><circle cx="24" cy="8" r=".8" fill="#886447"/><circle cx="65" cy="29" r="1" fill="#886447"/><circle cx="15" cy="40" r=".6" fill="#fff0d2"/></pattern>
  </defs>`);
  out.push(`<rect x="0" y="0" width="${VIEW_W}" height="${GROUND}" fill="url(#sky)"/>`);
  if (pick.bg) {
    out.push(`<image href="${art('bg-trial.webp')}" x="0" y="0" width="${VIEW_W}" height="${GROUND}" preserveAspectRatio="xMidYMax slice"/>`);
  }
  drawGardenSoil(out);

  // 壁（サイフォンが越える）
  for (const wall of stage.walls ?? []) {
    const x = 18 + wall.x * 32.4;
    const y = layout.yOf(Number(wall.height));
    out.push(`<rect x="${x - 8}" y="${y}" width="16" height="${GROUND - y}" fill="url(#garden-ivory)" stroke="var(--stone-edge)" stroke-width=".8"/>`);
    for (let yy = y + 14; yy < GROUND; yy += 14) out.push(`<line x1="${x - 8}" y1="${yy}" x2="${x + 8}" y2="${yy}" stroke="var(--stone-edge)" stroke-width="1"/>`);
  }

  // 地面の下を通る配管（サイフォンはグラスの後に描いて、グラスの中の入口が見えるようにする）
  for (const c of stage.candidates.filter(c => !c.siphon)) drawPipe(out, layout, c, model);
  drawCrossings(out, layout, stage, model, svg.id);

  // 泉
  // 泉が2つの面（43〜48面）では、二つ目の給水塔 spring2 も同じ形で描く。札は面の定義の label（「左の給水塔」など）
  for (const sp of [stage.spring, stage.spring2].filter(Boolean)) {
    const SH = Number(sp.height);
    const spring = layout.nodes.get(sp.id);
    const sx0 = spring.cx - spring.w / 2;
    const sy = layout.yOf(SH);
    // 絵の部品は、明るい背景に溶け込まないよう、部品の周りだけに青い陰影を置き、縁を濃い青で縁取る（バインディング）。
    // 前作は暗い背景に淡い陰影と明るい縁取りで分けていた。本作は明るい背景なので、その逆（2026-11-01 発案者）。
    // 仕上がりは採用する絵に合わせて決める。それまでは目立たない控えめな値にしておく（強すぎると「あからさま」になる）
    if (pick.spring) out.push(`<rect x="${sx0 - 9}" y="${sy - 11}" width="${spring.w + 18}" height="${GROUND - sy + 11}" rx="8" fill="none" stroke="rgba(72, 108, 126, .08)" stroke-width="2"/>`);
    if (!pick.spring) out.push(`<rect x="${sx0 - 4}" y="${sy - 10}" width="${spring.w + 8}" height="${GROUND - sy + 10}" rx="5" fill="var(--stone)" stroke="var(--stone-edge)" stroke-width="1.5"/>`);
    out.push(`<rect x="${sx0}" y="${sy}" width="${spring.w}" height="${GROUND - sy}" fill="${materialWater(out,'garden-source-water',waterColor(SH,H))}"/>`);
    out.push(`<path d="${surfacePath(sx0, sx0 + spring.w, sy, reducedMotion ? 0 : 0.8, time / 420)}" stroke="var(--surface)" stroke-width="1.3" fill="none"/>`);
    if (pick.spring) {
      sliced(out, 'part-spring', sx0 - 8, sy - 12, spring.w + 16, GROUND - sy + 12, 120, 24, 20);
      out.push(`<rect x="${sx0 - 7}" y="${sy - 11}" width="${spring.w + 14}" height="${GROUND - sy + 11}" rx="6" fill="none" stroke="var(--blue-deep)" stroke-width=".7" opacity=".22"/>`);
    }
    // 給水塔：水の高さが見える縦長の設備。自然の泉という呼び名は使わない。
    drawSocket(out,spring.cx,GROUND,spring.w+14);
    foreground.push(`<g class="source-height" aria-label="給水塔の高さ${esc(sp.height)}">`);
    badge(foreground, { x: spring.cx, y: sy - 32, text: sp.label ?? '給水塔', tone: 'blue' });
    heightBadge(foreground, { x: spring.cx, y: sy - 15, text: `高さ${sp.height}` });
    foreground.push('</g>');
    // 給水塔の目盛りも、グラスと共通の高さ1ずつ。青い水の上で読める白い刻み。
    for (let k = 1; k <= SH; k++) {
      const y = layout.yOf(k);
      out.push(`<line class="spring-tick" data-height-level="${k}" x1="${sx0 + spring.w - 7}" y1="${y}" x2="${sx0 + spring.w - 1}" y2="${y}" stroke="#ffffff" stroke-width="1.5"/>`);
    }
  }

  // グラス
  // 「前回」の札が避ける、噴水盤の「高さ」の札の範囲
  const equipment = equipmentAnnotations(layout, stage, pipePath);
  const previousAvoid = [...equipment.all, ...stage.outlets.flatMap(o => Object.values(outletAnnotations(layout, o, basinPlacement(layout, o).cx)).map(p => annotationRect(p, 'outlet caption'))),
    ...stage.outlets.map(o => ({ l: basinPlacement(layout, o).left - 1, r: basinPlacement(layout, o).right + 1, t: layout.yOf(Number(o.height)) - 5, b: layout.yOf(Number(o.height)) + 11 })),
    ...[...outletLabelPositions(layout, stage).values()].map(p => captionRect(p.x, p.y, 27.3, 27.3))];
  for (const t of stage.towers) {
    const node = layout.nodes.get(t.id);
    const x0 = node.cx - TOWER_W / 2;
    const x1 = node.cx + TOWER_W / 2;
    const level = levels.get(t.id);
    const finalT = evaluation?.result.towers[t.id];
    const onTick = settled && finalT?.state === 'water' && model.onScale(finalT.level);
    // グラスの名前（解説の「グラスA」と対応させる）。給水塔と同じ青い札を口の縁に載せる。
    // 縁より上へ出すと、狭い画面で盤面の切り出し範囲が広がり盤面が縮むため（2026-11-03 発案者）。
    // サイフォンが口から入るグラスは、縦の管を隠さないよう、管の山の上へ置く
    const name = equipment.names.find(p => p.owner === t.id);
    badge(foreground, { x: name.x, y: name.y, text: `グラス${t.id}`, tone: 'blue' });
    // 手押しポンプ（31〜36面、F-007）：札はグラスと壁の間へ出し、線の先を入口の高さに保つ。
    for (const c of stage.candidates.filter(x => x.siphon && x.pump === t.id)) {
      const p = equipment.pumps.get(c.id), edge = p.x + Math.sign(p.anchor.x - p.x) * p.w / 2;
      out.push(`<path class="pump-caption-leader" data-pump="${esc(c.id)}" d="M${p.anchor.x} ${p.anchor.y} L${edge} ${p.y}" stroke="#fffefa" stroke-width="3" fill="none" pointer-events="none"/><path d="M${p.anchor.x} ${p.anchor.y} L${edge} ${p.y}" stroke="#243b50" stroke-width="1" fill="none" pointer-events="none"/>`);
      foreground.push(`<g class="pump-caption" data-pump="${esc(c.id)}" aria-label="ポンプ 入口${esc(c.siphon.inlet)}" pointer-events="none"><rect x="${p.l + .6}" y="${p.t + .6}" width="${p.w}" height="${p.h}" rx="3.5" fill="#ffffff" stroke="#1d4f88" stroke-width="1.2" stroke-dasharray="2.5 1.8"/><text x="${p.x}" y="${p.y - 3}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#17314c">ポンプ</text><text x="${p.x}" y="${p.y + 9}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#17314c">入口${esc(c.siphon.inlet)}</text></g>`);
    }
    // 排水口（37〜42面、F-009）：底の印と、ほかの札を避けた名札。編集中はタップで段を選ぶ。
    // 絵（part-drain）が届くまでの仮の表示
    for (const d of (stage.drains ?? []).filter(x => x.tower === t.id)) {
      const step = model.drains?.[d.id] ?? 'closed';
      const name = DRAIN_STEP_NAMES[step];
      const open = step !== 'closed';
      foreground.push(`<g class="drain${open ? ' open' : ''}" data-drain="${d.id}" pointer-events="${phase === 'edit' ? 'all' : 'none'}" aria-label="排水口 ${name}">`);
      const p = equipment.drains.get(d.id);
      // 名札を上へ出しても排水口そのものの高さは0。底の印へ細い線で対応を示す。
      const edge = p.x + p.side * p.w / 2, ink = open ? '#287fb5' : '#718395';
      foreground.push(`<path class="drain-caption-leader" d="M${edge} ${p.y} V${GROUND} H${p.portX}" fill="none" stroke="#fffefa" stroke-width="2.5" pointer-events="none"/><path d="M${edge} ${p.y} V${GROUND} H${p.portX}" fill="none" stroke="#243b50" stroke-width="1" pointer-events="none"/><g class="drain-marker" data-height="0" pointer-events="none"><path d="M${node.cx + p.side * 12} ${GROUND} H${p.portX} V${GROUND + 8}" fill="none" stroke="${ink}" stroke-width="2.5" stroke-linecap="round"/><path d="M${p.portX - 3} ${GROUND + 5} L${p.portX} ${GROUND + 8} L${p.portX + 3} ${GROUND + 5}" fill="none" stroke="${ink}" stroke-width="1.4"/><path d="M${p.portX - 3} ${GROUND + 2} H${p.portX + 3}" stroke="${open ? 'none' : ink}" stroke-width="2"/></g>`);
      const w = badge(foreground, { x: p.x, y: p.y, text: `排水口 ${name}`, tone: open ? 'blue' : 'light', size: 8.5, dashed: !open, width: p.w });
      foreground.push(`<rect x="${p.x - w / 2 - 4}" y="${p.y - 12}" width="${w + 8}" height="24" fill="transparent"/></g>`);
    }
    // グラスの光（ぼかしのフィルターは処理が重いので、太い半透明の線を重ねて表す）
    if (onTick) {
      out.push(`<rect x="${x0 - 5}" y="${towerTop - 5}" width="${TOWER_W + 10}" height="${GROUND - towerTop + 5}" rx="10" fill="none" stroke="var(--gold)" stroke-width="8" opacity=".22"/>`);
      out.push(`<rect x="${x0 - 2}" y="${towerTop - 2}" width="${TOWER_W + 4}" height="${GROUND - towerTop + 2}" rx="7" fill="none" stroke="var(--gold)" stroke-width="3" opacity=".75"/>`);
    }
    if (!pick.glass) out.push(`<rect x="${x0}" y="${towerTop}" width="${TOWER_W}" height="${GROUND - towerTop}" rx="6" fill="url(#glassfill)"/>`);
    else out.push(`<rect x="${x0 - 4}" y="${towerTop - 3}" width="${TOWER_W + 8}" height="${GROUND - towerTop + 3}" rx="8" fill="rgba(29, 79, 136, .04)" stroke="rgba(29, 79, 136, .1)" stroke-width="4"/>`);
    if (level !== null && level !== undefined && level * unit > 1.5) {
      const y = layout.yOf(level);
      out.push(`<rect x="${x0 + 2}" y="${y}" width="${TOWER_W - 4}" height="${(GROUND - y - 1).toFixed(2)}" rx="3" fill="${materialWater(out,`garden-water-${t.id}`,waterColor(level,H))}" opacity=".92"/>`);
      const dist = settled && finalT?.state === 'water' ? model.tickDistance(finalT.level) : 0;
      const amp = reducedMotion ? 0 : dist * 6;
      out.push(`<path d="${surfacePath(x0 + 2, x1 - 2, y, amp, time / 260 + node.cx)}" stroke="var(--surface)" stroke-width="1.4" fill="none" stroke-linecap="round"/>`);
    }
    if (pick.glass) {
      sliced(out, 'part-glass', x0 - 3, towerTop - 4, TOWER_W + 6, GROUND - towerTop + 4, 68, 24, 20);
      out.push(`<rect x="${x0 - 1.5}" y="${towerTop - 2}" width="${TOWER_W + 3}" height="${GROUND - towerTop + 2}" rx="6" fill="none" stroke="var(--blue-deep)" stroke-width="1" opacity=".4"/>`);
    }
    // 目盛り（音名は出さない）
    for (let k = 1; k <= H; k++) {
      const y = layout.yOf(k);
      out.push(`<line class="glass-tick" data-height-level="${k}" x1="${x0 - 5}" y1="${y}" x2="${x0 + 5}" y2="${y}" stroke="var(--tick)" stroke-width="1.4"/>`);
    }
    // 自由作成のお題（F-018）：目標の水位に金色の印（グラスを横切る帯）。札は噴水盤の札と重なるので付けない
    const goal = stage.free ? model.freeGoal?.[t.id] : null;
    if (goal !== null && goal !== undefined) {
      const gy = layout.yOf(Number(goal));
      out.push(`<g class="goal-mark" data-goal="${esc(t.id)}" pointer-events="none"><rect x="${x0 - 7}" y="${gy - 2.5}" width="${TOWER_W + 14}" height="5" rx="2.5" fill="#ffe19c" stroke="#956e21" stroke-width="1"/></g>`);
    }
    // 前回の水面の線（編集中だけ）
    const prev = prevLevels?.get(t.id);
    if (phase === 'edit' && prev !== null && prev !== undefined) {
      const y = layout.yOf(prev);
      out.push(`<line x1="${x0 + 3}" y1="${y}" x2="${x1 - 3}" y2="${y}" stroke="var(--prev)" stroke-width="1.6" stroke-dasharray="3 3"/>`);
      // 点線を目標の高さと読み違えないよう、グラスの中に「前回」と添える（共有資料 U-08）
      // 札の高さ15・文字9は「高さ」の札（HEIGHT_BADGE）とそろえる。
      // 噴水盤の「高さ」の札と重なるときは、点線の下へ置く
      const w = Math.round(12 + textWidth('前回', 9)), h = HEIGHT_BADGE.h;
      const clear = cy => cy - h / 2 >= towerTop + 12 && cy + h / 2 <= GROUND - 3 && !previousAvoid.some(r => rectsOverlap(captionRect(node.cx, cy, w, h), r));
      const candidates = [y - 10, y + 10];
      for (let cy = towerTop + 21; cy <= GROUND - 12; cy += 4) candidates.push(cy);
      const cy = candidates.filter(clear).sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0] ?? y - 10;
      badge(foreground, { x: node.cx, y: cy, text: '前回', tone: 'prev', size: 9, h });
    }
    const lit = model.highlight && model.highlight.id === t.id && model.highlight.until > time;
    if (!pick.glass || lit) out.push(`<rect x="${x0}" y="${towerTop}" width="${TOWER_W}" height="${GROUND - towerTop}" rx="6" fill="none" stroke="${lit ? 'var(--gold)' : 'var(--glass-edge)'}" stroke-width="${lit ? 3 : 1.8}"/>`);
    if (!pick.glass) out.push(`<rect x="${x0 + 5}" y="${towerTop + 6}" width="3" height="${GROUND - towerTop - 14}" rx="1.5" fill="#ffffff" opacity=".7"/>`);
  }

  // サイフォン（グラスの中の入口から、壁の上を越える）
  for (const c of stage.candidates.filter(c => c.siphon)) drawPipe(out, layout, c, model);

  // 自由作成（T-07）：空いている置き場所（点線のグラスと「＋」）、選んだ部品の印、持ち上げた管のつまみ
  if (stage.free && phase === 'edit') drawFreeEdit(out, foreground, layout, stage, model);

  // 出口の噴水盤
  for (const o of stage.outlets) {
    const node = layout.nodes.get(o.tower);
    // 器を接続元のグラスの前面へ重ねる。管の位置はこの器の配置から独立させる。
    const vessel = basinPlacement(layout, o);
    const cx = vessel.cx;
    const b = basinShape(cx);
    const verdict = settled ? evaluation?.outlets.find(v => v.id === o.id) : null;
    const flowing = phase !== 'edit' && evaluation?.result.outlets[o.id]?.active && !evaluation.result.outlets[o.id].flow.isZero();
    // 口の高さが0より上の出口は、口と噴水盤をその高さへ持ち上げ、台の上に置く
    const dy = layout.yOf(Number(o.height)) - GROUND;
    drawGardenPedestal(out,cx,dy);
    out.push(`<g class="basin" transform="translate(0 ${dy})">`);
    // 吹き出し口の中心が計算の高さ。グラスから短い管で回し、口を上向きにする。
    // 上下の移動dyを含め、終点の高さは必ずlayout.yOf(o.height)になる。
    const outletPipe = feedPath(node.cx,cx,GROUND);
    out.push(`<path class="outlet-pipe" data-outlet-source="${esc(o.tower)}" d="${outletPipe}" fill="none" stroke="#7b92a5" stroke-width="5" stroke-linejoin="round"/>`);
    // 出口も通常の管と同じ「太・中・細」で示す。
    drawGardenFeed(out,node.cx,cx);
    drawDrainPan(out,cx);
    // 短い出口管は細めの固定幅。実際のサイズは引き出し先の丸バッジで示す。

    // 目盛りと同じ高さに出口の印。水位が低くてもグラスの左側を隠さない短い基準線。
    out.push(`<g class="outlet-mouth" data-outlet="${esc(o.id)}" data-height="${o.height}" data-mouth-y="${layout.yOf(Number(o.height))}" aria-label="出口の高さ${o.height}" pointer-events="none"><ellipse cx="${cx}" cy="${GROUND}" rx="2.7" ry="1.1" fill="${flowing ? '#4b9ad8' : '#ffffff'}" stroke="#1d4f88" stroke-width="1"/><path d="M${node.cx - TOWER_W / 2 - 7} ${GROUND} h11" stroke="#1d4f88" stroke-width="1.4"/></g>`);
    if (flowing && settled && !(model.fountainAt != null && model.time >= model.fountainAt && model.outcome && model.outcome !== 'ng')) {
      const p = reducedMotion ? .5 : (time % 900) / 900;
      out.push(`<g class="through-flow" fill="none" stroke="#287fb5" stroke-linecap="round" pointer-events="none"><path d="M${cx} ${GROUND} q1 -8 5 -3 q2 2 3 4" stroke-width="1.4"/><circle cx="${cx}" cy="${GROUND - 7 * p}" r="1.6" fill="#dff6ff" stroke-width=".5"/></g>`);
    }
    // クリアの噴水と、100点の虹（2026-11-01 発案者）。ジングルの鳴り始めと同時に噴き上がり、
    // 100点のときは噴き上がった後に虹がかかる。NGでは噴かない。
    // 盤面は毎フレーム描き直すので、CSSのアニメーションではなく時刻から形と濃さを計算する
    // 自由作成は採点しないので、水が出ている噴水盤だけ噴かせる
    if (verdict && model.fountainAt != null && model.outcome && model.outcome !== 'ng' && (!stage.free || flowing)) {
      const since = model.time - model.fountainAt;
      if (since >= 0) {
        if (model.outcome === 'perfect') {
          const k = model.reducedMotion ? 1 : Math.max(0, Math.min(1, (since - RAINBOW_AFTER_MS) / RAINBOW_FADE_MS));
          if (model.reducedMotion ? since >= RAINBOW_AFTER_MS : k > 0) {
            const opacity = 1 - (1 - k) ** 3;
            drawRainbow(out, cx, b.top, opacity);
          }
        }
        drawFountain(out, cx, GROUND - 6, since, model.reducedMotion, pick.fountain ? art : null);

      }
    }
    drawNozzleLip(out,cx);
    // 小さな札は /秒、結果の数値は毎秒と明記する。同じ量の流れを指し、水位ではない。
    const target = typeof o.target === 'object' ? (model.gateClosed ? o.target.closed : o.target.open) : o.target;
    const [vt, vm] = verdict ? VERDICT_BADGE[verdict.verdict] ?? ['light', null] : ['light', null];
    out.push('</g>');
    const notes = outletAnnotations(layout, o, cx);
    if (stage.free) {
      // 自由作成は指定量がない。流して落ち着いたら届いた量を出す（編集中は「噴水盤」）
      const flow = settled ? evaluation?.result.outlets[o.id]?.flow : null;
      quantityBadge(foreground, { ...notes.quantity, outletId: o.id, label: flow ? `毎秒${exactDecimal(flow) ?? flow.toString()}` : '噴水盤' }, '', 'light', null, 0);
    } else quantityBadge(foreground, { ...notes.quantity, outletId: o.id }, target, model.startCue > .5 ? 'gold' : vt, vm, model.startCue);
    heightBadge(foreground, { ...notes.height, outletId: o.id, text: `高さ${o.height}` });
  }
  const labelPositions = pipeLabelPositions(layout, stage);
  for (const c of stage.candidates) drawPipeLabel(foreground, layout, c, model, labelPositions.get(c.id));
  // 左の既存の余白へ共通の物差し。グラスと給水塔に同じ yOf を使う。
  const sy = layout.yOf(H); // 物差しは高い方の給水塔の高さまで
  out.push(`<g class="height-ruler" aria-label="高さの物差し。地面が0、1目盛りは高さ1。" pointer-events="none"><rect x="1" y="${sy - 22}" width="21" height="${GROUND - sy + 30}" rx="3" fill="#ffffff" fill-opacity=".9" stroke="#b6cadb" stroke-width=".7"/><text x="11.5" y="${sy - 10}" text-anchor="middle" font-size="9" font-weight="700" fill="#173f70">高さ</text><path d="M19 ${sy} V${GROUND}" fill="none" stroke="#507c9f" stroke-width=".8"/>`);
  for (let k = 0; k <= H; k++) {
    const y = layout.yOf(k);
    out.push(`<g class="ruler-tick" data-height-level="${k}"><line x1="17" y1="${y}" x2="21" y2="${y}" stroke="#507c9f" stroke-width="1"/><text x="15" y="${y + 4}" text-anchor="end" font-size="12" font-weight="600" fill="#173f70">${k}</text></g>`);
  }
  out.push('</g>');
  drawGuide(out, stage, layout, model.guide);
  drawOutletLabels(out, foreground, layout, stage, svg.id);
  out.push(`<g class="badge-foreground">${foreground.join('')}</g>`);
  svg.innerHTML = out.join('');
}

// 練習面の案内。説明の札も含めて、背景から分かれる青と白の二重枠で囲む。
// guide：spring・tower・basin・badges・pipe:ID。枠は操作を受け取らない
function drawGuide(out, stage, layout, guide) {
  if (!guide) return;
  const ring = (x, y, w, h) => out.push(`<g class="guide-frame" pointer-events="none"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" class="guide-ring-back"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" class="guide-ring"/></g>`);
  if (guide === 'spring') {
    const s = layout.nodes.get(stage.spring.id);
    const sy = layout.yOf(layout.H);
    ring(s.cx - s.w / 2 - 10, sy - 42, s.w + 20, GROUND - sy + 48);
  } else if (guide === 'tower') {
    const n = layout.nodes.get(stage.towers[0].id);
    ring(n.cx - TOWER_W / 2 - 12, layout.towerTop - 8, TOWER_W + 24, GROUND - layout.towerTop + 14);
  } else if (guide === 'basin') {
    const o = stage.outlets[0];
    const vessel = basinPlacement(layout, o);
    const cx = vessel.cx;
    const dy = layout.yOf(Number(o.height)) - GROUND;
    // 高さ札・必要量札・盤をまとめて囲み、上側にも余白を残す。
    const top = basinShape(cx).top - 18 - 8 - 5 + dy;
    ring(cx - 43, top, 94, GROUND + 20 + dy - top);
    const label = outletLabels.placements(layout, stage).get(o.id).size;
    ring(label.x - 18, label.y - 18, 36, 36);
  } else if (guide === 'badges') {
    for (const c of stage.candidates) {
      const { x: mx, y: my } = pipeLabelPositions(layout, stage).get(c.id);
      ring(mx - 18, my - 18, 36, 36);
    }
  } // pipe:ID は管と札の下に描く。最後に重ねて管の中身を隠さない。
}

// 自由作成の編集の印（T-07）。置き場所は点線のグラスに「＋グラス」。選んだグラス・給水塔は金色の枠。
// 持ち上げた管は、山の中ほどに上下へ動かすつまみ（丸に上下の矢印）を置く（要件 F-016）
function drawFreeEdit(out, foreground, layout, stage, model) {
  for (const s of stage.freeSlots ?? []) {
    const cx = displayX(stage, s.x, s.id);
    out.push(`<g class="free-slot" data-free-slot="${s.slot}" pointer-events="all"><rect x="${cx - TOWER_W / 2}" y="${layout.towerTop}" width="${TOWER_W}" height="${GROUND - layout.towerTop}" rx="6" fill="rgba(255,255,255,.35)" stroke="#1d4f88" stroke-width="1.4" stroke-dasharray="5 4"/>`
      + `<circle cx="${cx}" cy="${(layout.towerTop + GROUND) / 2}" r="13" fill="#ffffff" stroke="#1d4f88" stroke-width="1.4"/><path d="M${cx - 6} ${(layout.towerTop + GROUND) / 2} h12 M${cx} ${(layout.towerTop + GROUND) / 2 - 6} v12" stroke="#1d4f88" stroke-width="2.2" stroke-linecap="round"/></g>`);
    badge(foreground, { x: cx, y: layout.towerTop - 10, text: `グラス${s.id}を置く`, tone: 'light', size: 8.5, dashed: true });
  }
  const sel = model.freeSelected;
  if (sel) {
    const n = layout.nodes.get(sel);
    if (n) {
      const top = n.kind === 'spring' ? layout.yOf(Number(stage.spring.height)) - 12 : layout.towerTop - 6;
      out.push(`<rect x="${n.cx - n.w / 2 - 6}" y="${top}" width="${n.w + 12}" height="${GROUND - top + 6}" rx="9" fill="none" stroke="var(--gold)" stroke-width="4" opacity=".8" pointer-events="none"/>`);
    }
  }
  for (const c of stage.candidates.filter(x => x.lifted)) {
    const { my } = pipePath(layout, c);
    const hx = equipmentAnnotations(layout, stage, pipePath).crests.get(c.id).x;
    foreground.push(`<g class="crest-handle" data-crest-handle="${esc(c.id)}" pointer-events="all" aria-label="配管${esc(c.id)}の山の高さ ${esc(c.siphon?.crest ?? '')}"><circle cx="${hx}" cy="${my}" r="15" fill="transparent"/><circle cx="${hx}" cy="${my}" r="9" fill="#fffefa" stroke="#1d4f88" stroke-width="1.4"/><path d="M${hx} ${my - 5.5} l-3 3.2 h6 Z M${hx} ${my + 5.5} l-3 -3.2 h6 Z" fill="#1d4f88"/></g>`);
  }
}

// 盤面上の点から給水塔を探す（自由作成で給水塔を選ぶ）
export function springAt(layout, stage, x, y) {
  const n = layout.nodes.get(stage.spring.id);
  const top = layout.yOf(Number(stage.spring.height)) - 40;
  return y >= top && y <= GROUND + 4 && Math.abs(x - n.cx) <= n.w / 2 + 6 ? stage.spring.id : null;
}

// 画面の y を、高さ（目盛り）に直す（自由作成のつまみ）
export const levelAtY = (layout, y) => (GROUND - y) / layout.unit;

// 盤面上の点からグラスを探す（結果表示中のなぞりに使う）
export function towerAt(layout, stage, x, y) {
  if (y < layout.towerTop - 12 || y > GROUND + 4) return null;
  for (const t of stage.towers) {
    const node = layout.nodes.get(t.id);
    if (Math.abs(x - node.cx) <= TOWER_W / 2 + 6) return t.id;
  }
  return null;
}

// 引き出し線は部品の上、すべての札の下。位置は見本と同じ探索で決める。
function drawOutletLabels(out, foreground, layout, stage, svgId = 'board') {
  const positions = outletLabels.placements(layout, stage);
  const mask = `${svgId || 'board'}-leader-cut`;
  const fields = outletLabels.obstacles(layout, stage).rects
    .filter(r => ['quantity', 'height', 'ruler'].includes(r.kind) || r.kind.endsWith('caption'))
    .map(r => `<rect x="${r.l}" y="${r.t}" width="${r.r - r.l}" height="${r.b - r.t}" fill="#000"/>`).join('');
  const cuts = [...pipeLabelPositions(layout, stage).values()]
    .map(p => `<rect x="${p.x - 15}" y="${p.y - 15}" width="30" height="30" fill="#000"/>`).join('');
  out.push(`<defs><mask id="${mask}" maskUnits="userSpaceOnUse" x="0" y="0" width="360" height="470"><rect width="360" height="470" fill="#fff"/>${fields}${cuts}</mask></defs>`);
  for (const outlet of stage.outlets) {
    const g = positions.get(outlet.id);
    const d = `M${g.anchor.x} ${g.anchor.y} L${g.elbow.x} ${g.elbow.y} L${g.end.x} ${g.end.y}`;
    out.push(`<g class="elbow-leader" data-outlet="${esc(outlet.id)}" data-route="${g.routeStyle}" pointer-events="none" mask="url(#${mask})"><path d="${d}" fill="none" stroke="#fffefa" stroke-width="2.6" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/><path class="leader-ink" d="${d}" fill="none" stroke="#243b50" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/></g><circle class="leader-anchor" cx="${g.anchor.x}" cy="${g.anchor.y}" r="1.6" fill="#243b50" pointer-events="none"/>`);
    thicknessBadge(foreground, g.size.x, g.size.y, 1 / Number(outlet.conductance ?? 1), { id: `outlet-${outlet.id}`, outlet });
  }
}
