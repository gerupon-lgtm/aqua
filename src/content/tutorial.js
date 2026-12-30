// チュートリアル（F-019、screens.md S-09）。お試し1〜6面の中で、面ごとに1つの理屈を水の精霊が教える。
// 初めて遊ぶときは、流す前に「届く量」を予想してもらい、流したあとに実際の数字で答え合わせをする（2026-11-01 発案者）。
// 案内は初めての1回だけ。あとは「ふりかえり」で見直せる。スキップすると以後は自動で出さない（前作と同じ）
import { frac } from '../logic/fraction.js';
import { formatAmount } from '../logic/explain.js';

export const TUTORIAL_KEY = 'aqua-tutorial-v1';

// 本文と折り返しを一緒に管理する。見出しは「いま試すこと」、本文は短い文節で区切る。
const lesson = (title, copy) => ({ title, intro: copy.replaceAll('|', ''), phrases: copy.split('|') });
const step = (target, until, title, copy) => ({ target, until, title, text: copy.replaceAll('|', ''), phrases: copy.split('|') });
export const LESSONS = {
  T1: lesson('つないで、水面に注目', '水は高い方から|低い方へ。|どの道なら毎秒2届くかな？|水面と噴水を見てみよう！'),
  T2: lesson('道を増やすと、どうなる？', '中2を2本並べて、|太1を1本と|比べてみよう！'),
  T3: lesson('二つの噴水を咲かせよう', '入った分だけ出ていくよ。|二つの噴水盤へ、|どう分かれるかな？'),
  T4: lesson('高い噴水盤にも、届けよう', '口より水面が|高い分だけ、|流れるよ。|高さ3へ毎秒3|届けてみよう！'),
  T5: lesson('少ない管で、できるかな？', '管が少ないほど高得点。|同じ量を届けるなら、|どの道を選ぼう？'),
  T6: lesson('水門が閉じると、どうなる？', '流すと水門が閉じるよ。|そのあとも届く道を|探してみよう！')
};

export const lessonFor = stage => LESSONS[stage?.id] ?? null;

// 予想の問い。今のつなぎ方で最初の噴水盤に届く量を、3つの選択肢から選ぶ。
// 届かないつなぎ方（量0）では問いを出さない（何も起きないことを予想しても理屈は学べないため）
// 水門のある面は、開いているとき（最初の状態）を聞く。
// 正解がいつも真ん中にならないよう、まちがいの選択肢は候補から2つを選び、小さい順に並べる
export function buildQuestion(stage, ev, random = Math.random) {
  if (!lessonFor(stage)) return null;
  const outlet = ev.states[0].outlets[0];
  if (!outlet || outlet.flow.sign() <= 0) return null;
  const label = stage.outlets.find(o => o.id === outlet.id).label;
  const answer = outlet.flow;
  // まちがいの選択肢は、正解より細かい端数にしない（正解が整数なら整数だけ）。半端な数で難しく見せないため
  const pool = [answer.div(frac(2)), answer.mul(frac(2)), answer.add(frac(1)), answer.sub(frac(1)), answer.add(frac(2)), answer.mul(frac('3/2')), answer.mul(frac('2/3'))]
    .filter((c, i, all) => c.sign() > 0 && !c.eq(answer) && answer.den % c.den === 0n && all.findIndex(x => x.eq(c)) === i);
  const wrong = [];
  while (wrong.length < 2 && pool.length) wrong.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  const choices = [answer, ...wrong].sort((a, b) => a.cmp(b));
  return {
    text: `${ev.states.length > 1 ? '水門が開いているとき、' : ''}${label}に毎秒届く量は？`,
    label,
    answer,
    choices: choices.map(c => ({ value: c.toString(), text: formatAmount(c) }))
  };
}

// 答え合わせの一文（結果のトーストに出す）
export function answerLine(question, picked) {
  const actual = formatAmount(question.answer);
  if (frac(picked).eq(question.answer)) return `予想どおり！ ${question.label}に 毎秒${actual} 届きました。下の解説で計算を確かめましょう。`;
  return `予想は毎秒${formatAmount(frac(picked))}、実際は毎秒${actual}でした。下の解説で、どこで差が出たか確かめましょう。`;
}

// 記録（D-08）：面ごとの完了と、全体のスキップ、パーツごとの初出説明の既読。保存できない端末でも遊べるよう、失敗は無視する。
// パーツの既読は、チュートリアルのスキップとは別に扱う（スキップしても新しいパーツの説明は出す）
export class TutorialBook {
  constructor(storage) {
    this.storage = storage;
    this.data = { done: {}, skipped: false, parts: {} };
    try {
      const saved = JSON.parse(storage?.getItem(TUTORIAL_KEY) || 'null');
      if (saved && typeof saved === 'object') this.data = { done: { ...(saved.done ?? {}) }, skipped: Boolean(saved.skipped), parts: { ...(saved.parts ?? {}) } };
    } catch { /* 読めないときは初めての扱い */ }
  }
  partSeen(part) { return Boolean(this.data.parts[part]); }
  seePart(part) { this.data.parts[part] = true; this.#save(); }
  #save() { try { this.storage?.setItem(TUTORIAL_KEY, JSON.stringify(this.data)); } catch { /* 保存できなくても続ける */ } }
  // その面で案内を出すか（ふりかえりで開き直したときは、記録にかかわらず出す）
  active(stage, review = false) { return Boolean(lessonFor(stage)) && (review || (!this.data.skipped && !this.data.done[stage.id])); }
  complete(stage) { this.data.done[stage.id] = true; this.#save(); }
  skip() { this.data.skipped = true; this.#save(); }
}

// 練習面（画面の見方と操作の案内）。お試し1面の前に置き、精霊が部品を1つずつ光らせて説明する（2026-11-01 発案者）。
// お試し面の予想の問いは、ここで読み方を覚えてから解く。出題の生成・検査の対象（STAGES）には入れない
export const PRACTICE = {
  id: 'P0',
  version: 1,
  number: 0,
  set: '練習',
  title: '画面の見方',
  hint: '配管をタップしてつなぎ、「水を流す」を押します。',
  spring: { id: 'S', x: 1.4, height: '4' },
  towers: [{ id: 'A', x: 5.6 }],
  outlets: [{ id: 'O1', tower: 'A', height: '0', conductance: '1', target: '2', label: '噴水盤' }],
  candidates: [
    { id: 'P1', a: 'S', b: 'A', thinness: '1', depth: 1 },
    { id: 'P2', a: 'S', b: 'A', thinness: '3', depth: 2 }
  ]
};

// 練習面の手順。target は光らせる場所（spring・tower・basin・badges・pipe:ID・run）。
// until は次へ進む条件：next（「次へ」を押す）、connect:ID（その配管をつなぐ）、run（「水を流す」を押す）
export const PRACTICE_STEPS = [
  step('spring', 'next', '水をつないで、音をつくろう', 'わたしは水の妖精。|高さ4の給水塔から、|いっしょに|水を届けよう！'),
  step('tower', 'next', 'グラスの水面に注目', 'ここはグラス。|水面の高さは、|左の数字と目盛りで|読めるよ。'),
  step('basin', 'next', '毎秒2ずつ、届けよう', '「必要量2/秒」は、|毎秒2。|水はたまらず、|下へ流れるよ。'),
  step('badges', 'next', '太さは、丸い札で', '太1・中2・細3。|同じ高さの差なら、|数字が小さいほど|多く流れるよ。'),
  step('pipe:P1', 'connect:P1', 'さあ、つないでみよう', '光る「太1」をタップ。|給水塔とグラスが|つながるよ！'),
  step('run', 'run', '水を流すと、どうなる？', 'つながったね！|「水を流す」を押して、|水面と噴水を|見てみよう。')
];

export const practiceResultText = outcome => (outcome === 'ng'
  ? '必要量と違ったね。「配管を見直す」で、太1の管だけつないで、もう一度試そう！'
  : '毎秒2届いたね！ グラスをなぞって音も聴いてみよう。「解説」で水の量のひみつが分かるよ。');

// 新しいパーツの初出説明（T-08、2026-11-01 発案者提供の前作の画面より）。
// パーツが初めて出る面を開いたとき、挿絵つきの窓で一度だけ説明する（前作の鏡の説明と同じ形：見出し・挿絵・説明・「やってみる」）。
// 2つの噴水盤はお試し3面が初出で、連続プレイでも7面より先に遊ぶため、7面の窓は出さない（2026-11-04 発案者）。挿絵 intro-outlets はメニューの「パーツの説明」で使う。
// 挿絵は public/graphics/intro-*.svg。説明文はパーツの説明（info-copy.js）と同じ決まりを、操作の言葉で言い直す。
// 本文の「|」は文節の区切り（phraseMarkup）
export const PART_INTROS = {
  T6: { part: 'gate', title: '水門で、流れを切り替えよう', alt: '水門が開いているときと閉じたあとで、水の通り道が変わる様子',
    lines: ['水門のある配管は、|流したあと自動で閉じます。', '開いているときと、|閉じたあとの両方で、|噴水盤に必要量を届けます。'] },
  T13: { part: 'adjustable', title: '配管の太さを選ぼう', alt: '配管をタップして3段階の太さを選ぶ様子',
    lines: ['点線の丸札の配管は、|太さを選べます。|つないだあと、|もう一度タップすると|「太・中・細」から選べます。', '太いほど数字が小さく、|同じ高さの差なら|多く流れます。'] },
  T19: { part: 'height', title: '噴水盤の高さに注目しよう', alt: '出口と水位の差に応じて、水が流れる様子',
    lines: ['噴水盤の「高さ」は、|吹き出し口の高さです。', 'グラスの水位と口の高さの差を、|出口の管の数字で割った量が|流れます。|口より低い水位では流れません。'] },
  T25: { part: 'siphon', title: '桶で、壁の向こうへ流そう', alt: '桶で壁を越える管の空気を水に置き換え、流れるようにする様子',
    lines: ['壁を越える配管は、|中に空気がたまっていて|そのままでは流れません。', 'つないだあと、|もう一度タップして|桶で呼び水をすると、|壁を越えて流れます。|桶の数には限りがあります。'] },
  T31: { part: 'pump', title: 'ポンプで、呼び水をしよう', alt: 'グラスの水面が入口より低いと汲めず、入口まで上がるとポンプで壁を越えて流れる様子',
    lines: ['グラスAのポンプで、|壁を越える管に|呼び水ができます。|何度使っても|桶は減りません。', '汲めるのは、|グラスAの水位が|入口の高さ以上のときだけです。'] },
  T37: { part: 'drain', title: '排水口で、水位を下げよう', alt: '排水口を開けると水が地面へ抜け、つながったグラスの水面も下がる様子',
    lines: ['グラスの排水口は、|札をタップすると|「閉・半分・全開」を|選べます。', '開けると水が地面へ抜け、|つながったほかのグラスの|水位も変わります。|捨てる水が少ないほど|高得点です。'] },
  T43: { part: 'sources', title: '二つの給水塔を見比べよう', alt: '高い給水塔の水がグラスを通り、低い給水塔へ流れ込む様子',
    lines: ['給水塔が|左右に二つあります。|それぞれの水位は、|流している間も変わりません。', '水は高い方から低い方へ。|低い給水塔へ|水が流れ込むこともあります。'] }
};
export const partIntroFor = stage => PART_INTROS[stage?.id] ?? null;
