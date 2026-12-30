// 水のノート（要件 F-027、AC-11〜14）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DRAW_SOUNDS } from '../src/content/sounds.js';
import { computeDrawSounds, renderSounds } from '../scripts/generate-sounds.js';
import { SoundBook, SOUNDS_KEY, soundCatalogue, soundOf, soundsOfStates } from '../src/logic/sounds.js';
import { STAGES } from '../src/content/stages.js';
import { analyzeStage, evaluate } from '../src/logic/play.js';
import { frac } from '../src/logic/fraction.js';
import { notebookView, notebookPageOf, NOTE_PAGE } from '../src/ui/notebook.js';

const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { map: m, getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const water = level => ({ state: 'water', level: frac(level) });
const LIST = soundCatalogue(DRAW_SOUNDS);

test('響きの一覧は、今の出題から計算し直したものと一致する（AC-13）', () => {
  const computed = computeDrawSounds();
  assert.deepEqual(DRAW_SOUNDS, computed);
  assert.equal(readFileSync(new URL('../src/content/sounds.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n'), renderSounds(computed));
  assert.equal(LIST.length, new Set(Object.values(computed).flat()).size);
  for (const e of LIST) assert.ok(e.stages.length, `${e.key} は面のクリアで集められる`);
});

test('響き：空のグラスは数えず、同じ水位は1つにし、低い順に並べる', () => {
  assert.equal(soundOf({ towers: { A: water('10'), B: { state: 'empty', level: null }, C: water('2'), D: water('2') } }), '2-10');
  assert.equal(soundOf({ towers: { A: { state: 'empty', level: null } } }), null);
});

test('水門の面は、開と閉の響きを別々に数える（6面の満点は水位3と2）', () => {
  const gate = STAGES[5], a = analyzeStage(gate), ev = evaluate(gate, a.perfectConfig, a);
  assert.equal(ev.outcome, 'perfect');
  assert.deepEqual(soundsOfStates(ev.states), ['3', '2']);
});

test('集めた響き：重ねて数えず、開き直しても残る（AC-11・12）', () => {
  const store = memory(), book = new SoundBook(store);
  assert.deepEqual(book.add(['2', '2-4', '2']), { added: ['2', '2-4'], saved: true });
  assert.deepEqual(book.add(['2']), { added: [], saved: true });
  const again = new SoundBook(store);
  assert.ok(again.has('2') && again.has('2-4'));
  again.add(['3']);
  assert.deepEqual(JSON.parse(store.map.get(SOUNDS_KEY)), { format: 1, found: ['2', '2-4', '3'] });
});

test('読めない保存は上書きしない。保存できなくても、開いている間は集まる', () => {
  for (const text of ['{壊れた', '{"format":9,"found":["2"]}', '{"format":1,"found":[2]}']) {
    const store = memory({ [SOUNDS_KEY]: text }), book = new SoundBook(store);
    assert.deepEqual(book.add(['3']), { added: ['3'], saved: false });
    assert.ok(book.has('3'));
    assert.equal(store.map.get(SOUNDS_KEY), text);
  }
  const full = new SoundBook({ getItem: () => null, setItem: () => { throw new Error('full'); } });
  assert.equal(full.add(['2']).saved, false);
  assert.ok(full.has('2'));
  assert.equal(new SoundBook(null).add(['2']).saved, false);
});

test('以前の100点は最初から集めた扱い。部分点と古い内容版は入れない', () => {
  const [now] = Object.keys(DRAW_SOUNDS).filter(k => k.startsWith('T54#1@'));
  const book = new SoundBook(memory());
  book.adopt({ 'T1#1@1': { best: '75', cleared: true }, 'T2#1@1': { best: '100', cleared: true }, 'T54#1@0': { best: '100' }, [now]: { best: '175/2' } }, DRAW_SOUNDS);
  assert.deepEqual([...book.found], DRAW_SOUNDS['T2#1@1']);
});

test('一覧：集めていない響きの水位を、画面にも読み上げにも出さない（AC-14）', () => {
  const book = new SoundBook(memory());
  book.add([LIST[1].key]);
  for (let p = 0; p < Math.ceil(LIST.length / NOTE_PAGE); p++) {
    const { html, count, total } = notebookView(LIST, book, p);
    assert.equal(count, 1);
    assert.equal(total, LIST.length);
    const empties = html.match(/<div class="note-cell empty".*?<\/div>/g) ?? [];
    for (const e of empties) assert.ok(!/水位|data-note|<svg/.test(e), e);
    assert.equal((html.match(/data-note="/g) ?? []).length, p === 0 ? 1 : 0);
  }
  assert.equal(notebookPageOf(LIST, LIST[NOTE_PAGE].key), 1);
});

test('今の出題では出なくなった響きも、集めた記録として見られる。数には入れない', () => {
  const book = new SoundBook(memory());
  book.add(['7-11-12']);
  const last = notebookView(LIST, book, 99);
  assert.equal(last.count, 0);
  assert.match(last.html, /data-note="7-11-12"/);
  assert.match(last.html, /今は出ない響き/);
});
