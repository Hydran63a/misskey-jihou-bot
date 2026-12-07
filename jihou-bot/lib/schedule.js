// その日の予定（character.json の dayPlans）
//
// 休日や長期休みなど、条件に合う日には予定の候補から1つを選ぶ。
// 選び方は日付から決まる乱数なので、同じ日なら何度呼んでも（再起動しても）同じ予定になる。
//
// 例：
// "dayPlans": [
//   {
//     "label": "休日",
//     "when": { "days": ["土", "日"] },
//     "plans": [
//       { "name": "友達とゲームセンター", "weight": 2, "from": 11, "to": 17,
//         "rule": "友達とゲームセンターに来ている", "topics": ["クレーンゲーム"],
//         "mealStyle": "ファストフード", "avoidWords": ["授業"] },
//       { "name": "家でのんびり", "weight": 3, "rule": "家でのんびり過ごしている" }
//     ]
//   }
// ]

const { character } = require("../character");

// "MM-DD" が期間に入るか（"12-24"〜"01-07" のように年をまたぐ期間にも対応）
function inDateRange(mmdd, [from, to]) {
  return from <= to
    ? mmdd >= from && mmdd <= to
    : mmdd >= from || mmdd <= to;
}

// when（days：曜日 / dates：期間）のどれかに当てはまるか
function matchesWhen(when = {}, now) {
  const byDay = (when.days || []).includes(now.weekday);
  const byDate = (when.dates || []).some(range => inDateRange(now.mmdd, range));
  return byDay || byDate;
}

// 文字列から決まった数を作る（同じ日付なら同じ数になる）
function hashString(text) {
  let hash = 2166136261;

  for (const char of text) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }

  return hash;
}

// 重みつきで予定を1つ選ぶ
function choosePlan(plans, seed) {
  const total = plans.reduce((sum, plan) => sum + (plan.weight || 1), 0);
  let point = hashString(seed) % total;

  for (const plan of plans) {
    point -= plan.weight || 1;
    if (point < 0) return plan;
  }

  return plans[0];
}

// 今日の予定と、今がその前・最中・後のどれかを返す（予定のない日は null）
//   phase: "before"（出かける前）/ "during"（最中）/ "after"（帰ったあと）
function getDayPlan(now) {
  const entry = character.dayPlans.find(item => matchesWhen(item.when, now));
  if (!entry || !entry.plans?.length) return null;

  const plan = choosePlan(entry.plans, `${character.name}:${now.dateKey}`);

  let phase = "during";
  if (plan.from !== undefined && now.hour < plan.from) phase = "before";
  if (plan.to !== undefined && now.hour > plan.to) phase = "after";

  return { label: entry.label, plan, phase };
}

// プロンプトに渡す文章（行の配列）
function formatDayPlan(dayPlan, now) {
  if (!dayPlan) return [];

  const { label, plan, phase } = dayPlan;
  const lines = [`・今日は${now.weekday}曜日で、${label}`];

  if (phase === "before") {
    lines.push(`・今日は${plan.from}時ごろから「${plan.name}」の予定。今はまだ家にいて、出かける前`);
  } else if (phase === "after") {
    lines.push(`・今日は「${plan.name}」に行ってきて、もう家に帰っている（出かけた先の思い出は話してよい）`);
  } else {
    lines.push(`・今は「${plan.name}」の最中：${plan.rule}`);
  }

  if (plan.avoidWords?.length) {
    lines.push(`・次の話題には触れない：${plan.avoidWords.join("、")}`);
  }

  return lines;
}

module.exports = {
  getDayPlan,
  formatDayPlan
};
