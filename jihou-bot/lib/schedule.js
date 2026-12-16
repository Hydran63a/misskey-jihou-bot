// その日の予定（character.json の dayPlans）と季節の行事（events）
//
// 行事の例：
// "events": [
//   { "name": "運動会", "when": { "dates": [["10-10", "10-10"]] }, "from": 9, "to": 15,
//     "rule": "学園の運動会に参加している", "topics": ["リレー", "応援合戦"], "mealStyle": "お弁当" },
//   { "name": "大晦日", "when": { "dates": [["12-31", "12-31"]] },
//     "moments": [{ "hour": 23, "task": "遠くから除夜の鐘が聞こえてくる大晦日の夜" }] },
//   { "name": "スポーツの日", "when": { "nth": [{ "month": 10, "weekday": "月", "n": 2 }] },
//     "rule": "祝日でお休み。家族と公園に出かけている" }
// ]
//   rule    : その日（from〜to 時）の過ごし方。休日の予定より優先される
//   moments : その時刻だけの特別な時報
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

// 「10月の第2月曜」のような日か
// 例：{ "month": 10, "weekday": "月", "n": 2 }
function matchesNth({ month, weekday, n }, now) {
  const nowMonth = Number(now.mmdd.slice(0, 2));
  const nowDay = Number(now.mmdd.slice(3));

  return month === nowMonth && weekday === now.weekday && Math.ceil(nowDay / 7) === n;
}

// when（days：曜日 / dates：期間 / nth：第◯◯曜日）のどれかに当てはまるか
function matchesWhen(when = {}, now) {
  const byDay = (when.days || []).includes(now.weekday);
  const byDate = (when.dates || []).some(range => inDateRange(now.mmdd, range));
  const byNth = (when.nth || []).some(item => matchesNth(item, now));
  return byDay || byDate || byNth;
}

// 今日の行事（character.json の events）。なければ null
function findEvent(now, condition = () => true) {
  return character.events.find(event => matchesWhen(event.when, now) && condition(event)) || null;
}

// 予定（行事を含む）の時刻から、今が前・最中・後のどれかを決める
function getPhase(plan, hour) {
  if (plan.from !== undefined && hour < plan.from) return "before";
  if (plan.to !== undefined && hour > plan.to) return "after";
  return "during";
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
// rule のある行事（events）がある日は、休日の予定（dayPlans）より行事を優先する
function getDayPlan(now) {
  const event = findEvent(now, item => item.rule);

  if (event) {
    return { label: `「${event.name}」の日`, plan: event, phase: getPhase(event, now.hour) };
  }

  const entry = character.dayPlans.find(item => matchesWhen(item.when, now));
  if (!entry || !entry.plans?.length) return null;

  const plan = choosePlan(entry.plans, `${character.name}:${now.dateKey}`);

  return { label: entry.label, plan, phase: getPhase(plan, now.hour) };
}

// 今の時刻だけの特別な時報（行事の moments）。なければ null
// 例：大晦日 23時の除夜の鐘 / 元日 0時の新年のあいさつ
function getMoment(now) {
  for (const event of character.events) {
    if (!matchesWhen(event.when, now)) continue;

    const moment = (event.moments || []).find(item => item.hour === now.hour);
    if (moment) return { name: event.name, task: moment.task };
  }

  return null;
}

// 曜日などで決まっている食事（character.json の mealPlans）。なければ null
// 例：平日の昼食は、学校の食堂・お弁当・購買のパンのどれか
// 行事や休日の予定がある日は、そちらを優先するので使わない
function getMealPlan(now, slotName) {
  if (getDayPlan(now)) return null;

  return character.mealPlans.find(
    plan => plan.slot === slotName && matchesWhen(plan.when, now)
  ) || null;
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
  getMoment,
  getMealPlan,
  formatDayPlan
};
