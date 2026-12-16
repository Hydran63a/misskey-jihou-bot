// 毎時の時報

const { TIMEZONE } = require("../config");
const { character, formatHourlyHeader, getActiveTimeRules } = require("../character");
const { getNow, getTimeBand } = require("../lib/time");
const { checkCalendarText } = require("../lib/calendar");
const { checkMoonText, isMoonVisible } = require("../lib/moon");
const { getDayPlan, getMoment, getMealPlan } = require("../lib/schedule");
const { generateText } = require("../ai/gemini");
const { composePost, formatPreviousPosts } = require("../ai/compose");
const {
  getRecentDishes,
  splitDishes,
  saveMeal
} = require("../store/meals");
const {
  ANNIVERSARY_HOUR,
  fetchAnniversaries,
  generateAnniversaryPost
} = require("./anniversary");
const {
  getFallbackMessage,
  generateUnique,
  publish
} = require("./common");

// 献立を話題にする時刻
const MEAL_SLOTS = [
  { name: "朝食", hour: 8 },
  { name: "昼食", hour: 12 },
  { name: "夕食", hour: 18 }
];

// 毎日出てきても不自然ではない主食など（重複チェックから外す）
// 例：ご飯 / 白ごはん / 玄米ご飯 / 白米 / 雑穀米 / パン / 緑茶
const STAPLE_PATTERN = /^((白|玄米|麦|雑穀|五穀|十六穀)?(ご飯|ごはん|御飯)|(白|玄|雑穀|麦)?米|パン|食パン|(緑|麦|ほうじ)?茶)$/;
const isStaple = dish => STAPLE_PATTERN.test(dish);

// 献立の作り直し回数
const MEAL_RETRIES = 3;

// 最近の献立と重なっている料理を返す（主食は除く）
function findRepeatedDishes(meal, recentDishes) {
  return splitDishes(meal).filter(
    dish => !isStaple(dish) && recentDishes.includes(dish)
  );
}

// 前回選んだ献立のジャンル
let lastMealStyle = null;

// 献立のジャンルをランダムに選ぶ（前回と同じジャンルはなるべく避ける）
function pickMealStyle() {
  const styles = character.mealStyles;
  const others = styles.filter(style => style !== lastMealStyle);
  const candidates = others.length > 0 ? others : styles;

  lastMealStyle = candidates[Math.floor(Math.random() * candidates.length)];
  return lastMealStyle;
}

// 前回選んだ mealPlans の食べ方
let lastMealPlace = null;

// 今回の食事の決め方を選ぶ
//   style: 献立のジャンルや内容 / place: 食べる場所・食べ方（決まっていなければ null）
function chooseMeal(now, slot) {
  // 出かけている最中なら、出かけ先での食事にする（例：ファストフード）
  const dayPlan = getDayPlan(now);

  if (dayPlan?.phase === "during" && dayPlan.plan.mealStyle) {
    return { style: dayPlan.plan.mealStyle, place: dayPlan.plan.mealStyle };
  }

  // 曜日で決まっている食事（例：平日の昼は学校の食堂・お弁当・購買）
  const mealPlan = getMealPlan(now, slot.name);

  if (mealPlan) {
    const others = mealPlan.styles.filter(item => item.name !== lastMealPlace);
    const candidates = others.length > 0 ? others : mealPlan.styles;
    const picked = candidates[Math.floor(Math.random() * candidates.length)];

    lastMealPlace = picked.name;
    return { style: `${picked.name}：${picked.menu}`, place: picked.name };
  }

  return { style: pickMealStyle(), place: null };
}

// 献立を1つ生成して記録する（失敗したら null）
async function generateMeal(now, slot) {
  const { style, place } = chooseMeal(now, slot);
  const recentDishes = getRecentDishes();
  const avoid = recentDishes.filter(dish => !isStaple(dish));

  const avoidRule = avoid.length
    ? `・最近の献立に出た次の料理は使わない：${[...new Set(avoid)].join("、")}`
    : "";

  // 作り直しても重なり続けたときに使う、最後に作った献立
  let lastMeal = null;

  try {
    for (let attempt = 1; attempt <= MEAL_RETRIES; attempt++) {
      const text = await generateText(`${now.dateLabel}の${slot.name}の献立を1つ考えてください。

・具体的な料理名を使う
・献立だけを「、」区切りで1行で出力する（例：料理1、料理2、料理3）
・前置き、説明、絵文字は付けない
・季節に合った自然な献立にする
・今回は「${style}」の献立にする
${avoidRule}`);

      const meal = text.split("\n")[0].replace(/^[・\-\s「]+|[」\s]+$/g, "");

      if (!meal) continue;

      lastMeal = meal;

      const repeated = findRepeatedDishes(meal, recentDishes);

      if (repeated.length === 0) break;

      console.log(`${slot.name}: 最近の献立と重なったので作り直し（${repeated.join("、")}）`);
    }

    // 重なりが残っても、献立なしにはしない（食事の話題が消えてしまうため）
    if (!lastMeal) return null;

    saveMeal(now.dateKey, slot.name, lastMeal);
    console.log(`${slot.name}: 献立「${lastMeal}」（${style}）`);
    return { menu: lastMeal, place };

  } catch (error) {
    console.error(`${slot.name}: 献立生成失敗:`, error.message);
    return null;
  }
}

// 食事の話題に関するルール（hasMeal: 献立が決まったかどうか）
async function getMealRule(now) {
  const slot = MEAL_SLOTS.find(slot => slot.hour === now.hour);
  const meal = slot && await generateMeal(now, slot);

  if (!meal) {
    return {
      hasMeal: false,
      rule: `【食事に関する厳守ルール】
・食事や料理に関する話題を一切出さない
・料理名、食材、献立、食事の予定にも言及しない`
    };
  }

  return {
    hasMeal: true,
    rule: `【食事に関するルール】
・今は${slot.name}の時間で、今日の${slot.name}は「${meal.menu}」${meal.place ? `
・食べる場所・食べ方：${meal.place}` : ""}
・${character.name}自身がこの${slot.name}を食べている、またはこれから食べる様子として書く（眺めるだけ・香りだけの描写にしない）
・献立の料理名をすべて並べなくてよい。印象に残った1〜2品を中心にする
・この献立にない料理を追加しない`
  };
}

// 最近使った話題（同じ話題が続かないようにする）
const recentTopics = [];
const RECENT_TOPIC_LIMIT = 5;

// 今の季節・時刻に選んでよい話題か
// seasons・hours が書かれていなければ、いつでも選んでよい
function isTopicAvailable(topic, now, avoidWords) {
  if (topic.seasons && !topic.seasons.includes(now.season)) return false;
  if (topic.hours && !topic.hours.includes(now.hour)) return false;

  // 月の話題は、その時刻に月が空に出ているときだけ
  if (topic.text.includes("月") && !isMoonVisible(now.dateKey, now.hour)) return false;

  return !avoidWords.some(word => topic.text.includes(word));
}

// 時間帯の候補から、最近使っていない話題をランダムに1つ選ぶ（候補がなければ null）
function pickTopic(now) {
  const dayPlan = getDayPlan(now);

  // timeRules と今日の予定の avoidWords を含む話題は、その時刻には選ばない
  const avoidWords = [
    ...getActiveTimeRules(now.hour).flatMap(rule => rule.avoidWords || []),
    ...(dayPlan?.plan.avoidWords || [])
  ];

  // 出かけている最中は、その予定の話題から選ぶ
  const planTopics = dayPlan?.phase === "during" ? dayPlan.plan.topics : null;
  const source = planTopics?.length
    ? planTopics.map(text => ({ text }))
    : character.topics[getTimeBand(now.hour)] || [];

  const list = source
    .filter(topic => isTopicAvailable(topic, now, avoidWords))
    .map(topic => topic.text);

  if (list.length === 0) return null;

  const fresh = list.filter(topic => !recentTopics.includes(topic));
  const candidates = fresh.length > 0 ? fresh : list;
  const topic = candidates[Math.floor(Math.random() * candidates.length)];

  recentTopics.push(topic);
  if (recentTopics.length > RECENT_TOPIC_LIMIT) recentTopics.shift();

  return topic;
}

// 気遣いの一言を入れる割合（0.4 = 10回に4回くらい）
const CARE_RATE = 0.4;

// 暦の話をする割合（話題の候補が暦のとき以外）
const CALENDAR_RATE = 0.2;

// 暦の誤りがあったときに作り直す回数
const CALENDAR_CHECK_RETRIES = 3;

// 暦の話を最後にした日（同じ日に何度も暦の話をしないようにする）
let lastCalendarDay = null;

// 今回の時報で暦（二十四節気・七十二候）の話をしてよいか
function shouldTalkAboutCalendar(now, topic) {
  // 話題の候補が暦そのものなら、話してよい
  if (topic && /暦|節気|候/.test(topic)) {
    lastCalendarDay = now.dateKey;
    return true;
  }

  // それ以外は1日1回まで、確率で決める
  if (lastCalendarDay === now.dateKey) return false;

  if (Math.random() < CALENDAR_RATE) {
    lastCalendarDay = now.dateKey;
    return true;
  }

  return false;
}

// 通常の時報の文章を生成する
async function generateHourlyMessage(now, meal, previousPosts) {
  const motifRule = character.hourlyMotif
    ? `・${character.hourlyMotif}\n`
    : "";

  // 行事の特別な時報（例：除夜の鐘）なら、それを話題にする
  // 献立がある時刻は献立が話題になるので、話題の候補は使わない
  const moment = getMoment(now);
  const topic = moment || meal.hasMeal ? null : pickTopic(now);
  const topicRule = moment
    ? `・今回は「${moment.name}」の特別な時報：${moment.task}。この内容を中心にする\n`
    : topic
      ? `・今回の話題は「${topic}」。この話題を中心にする\n`
      : "";

  if (moment) console.log(`hourly: 特別な時報「${moment.name}」`);
  if (topic) console.log(`hourly: 今回の話題「${topic}」`);

  // 気遣いの一言を入れるかどうかは、AI任せにせずコードで決める
  const withCare = Math.random() < CARE_RATE;
  const careRule = withCare
    ? "・最後に、相手を気遣う軽い一言を添える（決まり文句は避け、内容に合った言葉にする）"
    : "・気遣いや呼びかけの一言は入れず、話題の内容で締める";

  if (withCare) console.log("hourly: 気遣いの一言あり");

  let allowCalendar = shouldTalkAboutCalendar(now, topic);

  if (allowCalendar) console.log("hourly: 暦の話あり");

  // 月の満ち欠けは、話題の候補が月のときだけ話してよい
  let allowMoon = Boolean(topic && topic.includes("月"));

  if (allowMoon) console.log("hourly: 月の話あり");

  const task = `通常の時報。
現在日時：${now.dateLabel} ${now.time}（${TIMEZONE}）

【時報のルール】
・日付から季節を判断し、季節に合った内容にする（空模様の描写は毎回でなくてよい）
・朝・昼・夕方・夜など、時間帯にふさわしい話題にする
・時刻そのものは本文に書かない（投稿の冒頭に時刻を表示するため）
・60〜90文字、2文までにまとめる。90文字を超えない
・記念日や「今日は何の日」の話はしない（記念日は${ANNIVERSARY_HOUR}時の記念日紹介でだけ扱う）
${topicRule}${motifRule}${careRule}
・過去の投稿と話題・比喩・構成・書き出し・締めの言葉を重複させない

${meal.rule}`;

  // 暦の誤りがあれば作り直す。2回だめなら暦の話をやめて作り直す
  for (let attempt = 1; attempt <= CALENDAR_CHECK_RETRIES; attempt++) {
    const text = await composePost(
      task,
      formatPreviousPosts("過去の時報です", previousPosts),
      { allowCalendar, allowMoon }
    );

    const problem = checkCalendarText(text, now.dateKey, allowCalendar)
      || checkMoonText(text, now.dateKey, now.hour, allowMoon);

    if (!problem) return text;

    console.log(`hourly: 暦・月の誤りで作り直し（${problem}）`);

    // 最後の1回は、暦と月の話をやめて作り直す
    if (attempt === CALENDAR_CHECK_RETRIES - 1) {
      allowCalendar = false;
      allowMoon = false;
    }
  }

  throw new Error("暦・月の誤りを直せませんでした");
}

// 記念日紹介（重複して生成できなければ null）
async function tryAnniversary(now) {
  const anniversaries = await fetchAnniversaries(now.monthDay);

  return generateUnique(
    "anniversary",
    previous => generateAnniversaryPost(now, anniversaries, previous)
  );
}

async function postHourly() {
  const now = getNow();

  let category = "hourly";
  let message = null;

  try {
    // 行事の特別な時報がある時刻は、記念日紹介より行事を優先する
    if (now.hour === ANNIVERSARY_HOUR && !getMoment(now)) {
      console.log(`${now.time}：記念日紹介を生成します`);
      message = await tryAnniversary(now);

      if (message) category = "anniversary";
    }

    if (!message) {
      const meal = await getMealRule(now);

      // 作り直すたびに generateHourlyMessage が呼ばれ、話題も選び直される
      message = await generateUnique(
        "hourly",
        previous => generateHourlyMessage(now, meal, previous)
      );
    }

  } catch (error) {
    console.error("時報生成失敗:", error.message);
  }

  // 生成できなかったときは予備の文章を使う
  if (!message) {
    category = "hourly";
    message = getFallbackMessage("hourly", now.hour);
  }

  await publish(category, `${formatHourlyHeader(now.time)}\n${message}`, message);
}

module.exports = {
  postHourly
};
