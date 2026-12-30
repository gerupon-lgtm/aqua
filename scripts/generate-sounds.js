// 出題ごとの満点の響きを計算し、src/content/sounds.js へ書き出す（要件 F-027、`npm run generate:sounds`）。
// 出題（challenges.js）を作り直したら、これも作り直す。ずれは tests/sounds.test.js が見つける。
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STAGES } from '../src/content/stages.js';
import { CHALLENGES } from '../src/content/challenges.js';
import { PRACTICE } from '../src/content/tutorial.js';
import { applyValues } from '../src/content/challenge-draw.js';
import { analyzeStage, judge } from '../src/logic/play.js';
import { scoreKey } from '../src/logic/records.js';
import { soundsOfStates } from '../src/logic/sounds.js';

export function computeDrawSounds() {
  const out = {};
  for (const stage of [PRACTICE, ...STAGES]) {
    const bank = CHALLENGES[stage.id] ?? [null];
    for (const item of bank) {
      const s = item ? applyValues(stage, item.values) : stage;
      out[scoreKey(stage, item?.number ?? 1)] = soundsOfStates(judge(s, analyzeStage(s).perfectConfig).states);
    }
  }
  return out;
}
export const renderSounds = sounds => [
  '// 生成ファイル：scripts/generate-sounds.js が書き出す。手で書き換えない（要件 F-027）。',
  '// 出題（面ID#出題番号@内容版。成績のキーと同じ）→ 満点の回の響き（グラスの水位の組）。水門の面は開・閉の順。',
  `export const DRAW_SOUNDS = {\n${Object.entries(sounds).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n};`, ''
].join('\n');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('../src/content/sounds.js', import.meta.url), renderSounds(computeDrawSounds()));
  console.log('src/content/sounds.js を書き出しました。');
}
