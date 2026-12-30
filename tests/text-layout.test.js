import test from 'node:test';
import assert from 'node:assert/strict';
import { frac } from '../src/logic/fraction.js';
import { textMarkup, amountMarkup, deliveryMarkup } from '../src/ui/text-layout.js';
import { formatAmount } from '../src/logic/explain.js';
import { STAGES } from '../src/content/stages.js';
import { analyzeStage, evaluate } from '../src/logic/play.js';

test('割り切れない8/3は、大きな分数と小さい「約」に分かれ、数値そのものを改変しない', () => {
  const html = amountMarkup(frac('8/3'));
  assert.match(html, /class="amount-exact">8\/3<\/span>/);
  assert.match(html, /class="amount-approx">（約2\.67）<\/span>/);
  assert.equal(html.replace(/<[^>]+>/g, ''), '8/3（約2.67）');
  assert.ok(!amountMarkup(frac(3)).includes('amount-approx'));
});

test('割り切れる数は小数で示し、「約」を付けない（v0.27.0）', () => {
  for (const [value, text] of [['5/2', '2.5'], ['15/4', '3.75'], ['1/8', '0.125'], ['-1/2', '-0.5'], ['3', '3'], ['0', '0'], ['24/5', '4.8']]) {
    assert.equal(formatAmount(frac(value)), text);
    assert.equal(amountMarkup(frac(value)).replace(/<[^>]+>/g, ''), text);
  }
  assert.equal(formatAmount(frac('4/3')), '4/3（約1.33）');
  assert.equal(formatAmount(frac('1/16')), '1/16（約0.06）', '小数4けた以上になる数は分数のまま');
});

test('実際に足りない4面の結果は、判定バッジと分数を同じ行の中に混ぜない', () => {
  const stage = STAGES[3], ev = evaluate(stage, { connected: new Set(['SA']), primed: new Set(), thickness: {} }, analyzeStage(stage));
  assert.equal(ev.outlets[0].flow.toString(), '5/2');
  assert.equal(ev.outlets[0].verdict, 'short');
  const html = deliveryMarkup('高い噴水盤', ev.outlets[0]);
  assert.match(html, /class="verdict-badge short"/);
  assert.ok(html.includes('足りない'));
  assert.match(html, /class="amount-unit">毎秒<\/small>2\.5</);
});

test('毎秒の値と小さな札の /秒 を数値と離して折り返さない', () => {
  const html = textMarkup('毎秒5/2（約2.50） 必要量2/秒');
  assert.ok(html.includes('class="text-unit">毎秒5/2（約2.50）'));
  assert.ok(html.includes('class="text-unit">2/秒'));
});

test('案内と解説の分数・近似値、ゲームの語は一まとまりで、元の文を保つ', () => {
  const text = '予想どおり！ 高い噴水盤に 5/2（約2.50） 届きました。';
  const html = textMarkup(text);
  assert.equal(html.replace(/<[^>]+>/g, ''), text);
  assert.match(html, /class="text-unit">5\/2（約2\.50）/);
  assert.match(html, /class="text-unit">高い噴水盤に/);
});

test('グラスの名前、数字の範囲、空白付きの本数も途中で分けない', () => {
  const html = textMarkup('グラスA 1〜6面 2 本');
  for (const unit of ['グラスA', '1〜6面', '2 本']) assert.ok(html.includes(`class="text-unit">${unit}</span>`));
});

test('かっこの必要量と計算記号・細さを、切れ端にしない', () => {
  const text = '（必要量 4）。差 24/5（約4.80） ÷ 細さ 1 ＝ 24/5（約4.80）';
  const html = textMarkup(text);
  assert.equal(html.replace(/<[^>]+>/g, ''), text);
  for (const unit of ['（必要量 4）。', '差 24/5（約4.80）', '÷ 細さ 1', '＝ 24/5（約4.80）']) assert.ok(html.includes(`class="text-unit">${unit}</span>`), unit);
});
