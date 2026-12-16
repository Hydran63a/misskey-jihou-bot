// キャラクター設定の読み込み
//
// characters/<フォルダ名>/ に以下のファイルを置く:
//   character.json  名前・時報の書き出しなど
//   personality.txt 文章生成用の人格プロンプト
//   fallbacks.json  AI生成に失敗したときの予備文章

const fs = require("node:fs");
const path = require("node:path");

const { CHARACTER } = require("./config");

const FALLBACK_CATEGORIES = ["hourly", "reminder21", "reminder22", "reminder23"];
const TIME_BANDS = ["morning", "daytime", "evening", "night"];

function resolveCharacterDir(value) {
  // 区切り文字を含まなければ characters/ 内のフォルダ名とみなす
  if (!/[\\/]/.test(value)) {
    return path.join(__dirname, "characters", value);
  }

  return path.resolve(__dirname, value);
}

function readText(dir, file) {
  const filePath = path.join(dir, file);

  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (error) {
    throw new Error(`キャラクター設定 ${filePath} を読み込めません: ${error.message}`);
  }
}

function readJson(dir, file) {
  const text = readText(dir, file);

  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`キャラクター設定 ${path.join(dir, file)} のJSONが不正です: ${error.message}`);
  }
}

const SEASONS = ["春", "夏", "秋", "冬"];

// 話題の候補を { text, seasons, hours } の形に揃え、書き間違いがあれば止める
// 例："夕焼けの色" または { "text": "夕焼けの色", "seasons": ["秋", "冬"], "hours": [16, 17] }
function normalizeTopics(topics, dir) {
  const file = path.join(dir, "character.json");
  const result = {};

  for (const [band, list] of Object.entries(topics)) {
    result[band] = (list || []).map(item => {
      const topic = typeof item === "string" ? { text: item } : item;

      if (!topic?.text) {
        throw new Error(`${file} の topics.${band} に text のない話題があります`);
      }

      const wrongSeason = (topic.seasons || []).find(season => !SEASONS.includes(season));
      if (wrongSeason) {
        throw new Error(`${file} の話題「${topic.text}」の季節「${wrongSeason}」が不正です（${SEASONS.join("・")}のどれか）`);
      }

      return topic;
    });
  }

  return result;
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const MMDD_PATTERN = /^\d{2}-\d{2}$/;

// dayPlans の書き間違いがあれば止める
function validateDayPlans(dayPlans, dir) {
  const file = path.join(dir, "character.json");

  for (const entry of dayPlans) {
    const label = entry.label || "（labelなし）";

    for (const day of entry.when?.days || []) {
      if (!WEEKDAYS.includes(day)) {
        throw new Error(`${file} の dayPlans「${label}」の曜日「${day}」が不正です（${WEEKDAYS.join("・")}のどれか）`);
      }
    }

    for (const range of entry.when?.dates || []) {
      if (!Array.isArray(range) || range.length !== 2 || !range.every(d => MMDD_PATTERN.test(d))) {
        throw new Error(`${file} の dayPlans「${label}」の期間 ${JSON.stringify(range)} が不正です（例：["07-20", "08-31"]）`);
      }
    }

    for (const plan of entry.plans || []) {
      if (!plan.name || !plan.rule) {
        throw new Error(`${file} の dayPlans「${label}」に name か rule のない予定があります`);
      }
    }
  }

  return dayPlans;
}

// when（days / dates / nth）の書き間違いがあれば止める
function validateWhen(when, file, label) {
  if (!when || typeof when !== "object") {
    throw new Error(`${file} の「${label}」に when がありません（例：{ "dates": [["12-31", "12-31"]] }）`);
  }

  for (const day of when.days || []) {
    if (!WEEKDAYS.includes(day)) {
      throw new Error(`${file} の「${label}」の曜日「${day}」が不正です（${WEEKDAYS.join("・")}のどれか）`);
    }
  }

  for (const range of when.dates || []) {
    if (!Array.isArray(range) || range.length !== 2 || !range.every(d => MMDD_PATTERN.test(d))) {
      throw new Error(`${file} の「${label}」の期間 ${JSON.stringify(range)} が不正です（例：["12-31", "12-31"]）`);
    }
  }

  for (const nth of when.nth || []) {
    const ok = Number.isInteger(nth.month) && nth.month >= 1 && nth.month <= 12
      && WEEKDAYS.includes(nth.weekday)
      && Number.isInteger(nth.n) && nth.n >= 1 && nth.n <= 5;

    if (!ok) {
      throw new Error(`${file} の「${label}」の nth ${JSON.stringify(nth)} が不正です（例：{ "month": 10, "weekday": "月", "n": 2 }）`);
    }
  }
}

const MEAL_NAMES = ["朝食", "昼食", "夕食"];

// mealPlans の書き間違いがあれば止める
function validateMealPlans(mealPlans, dir) {
  const file = path.join(dir, "character.json");

  for (const plan of mealPlans) {
    if (!MEAL_NAMES.includes(plan.slot)) {
      throw new Error(`${file} の mealPlans の slot「${plan.slot}」が不正です（${MEAL_NAMES.join("・")}のどれか）`);
    }

    validateWhen(plan.when, file, `mealPlans：${plan.slot}`);

    if (!plan.styles?.length || !plan.styles.every(style => style.name && style.menu)) {
      throw new Error(`${file} の mealPlans「${plan.slot}」の styles には name と menu が必要です（例：{ "name": "学校の食堂", "menu": "カレーや麺類など1〜2品" }）`);
    }
  }

  return mealPlans;
}

// events の書き間違いがあれば止める
function validateEvents(events, dir) {
  const file = path.join(dir, "character.json");

  for (const event of events) {
    const label = event.name || "（nameなし）";

    if (!event.name) throw new Error(`${file} の events に name のない行事があります`);
    validateWhen(event.when, file, label);

    if (!event.rule && !event.moments?.length) {
      throw new Error(`${file} の行事「${label}」には rule か moments が必要です`);
    }

    for (const moment of event.moments || []) {
      if (!Number.isInteger(moment.hour) || moment.hour < 0 || moment.hour > 23 || !moment.task) {
        throw new Error(`${file} の行事「${label}」の moments ${JSON.stringify(moment)} が不正です（例：{ "hour": 23, "task": "除夜の鐘が聞こえる夜" }）`);
      }
    }
  }

  return events;
}

function loadCharacter() {
  const dir = resolveCharacterDir(CHARACTER);
  const profile = readJson(dir, "character.json");
  const fallbacks = readJson(dir, "fallbacks.json");

  if (!profile.name) {
    throw new Error(`${path.join(dir, "character.json")} に name がありません`);
  }

  // 予備の文章は「配列」か「時間帯ごとの配列（morning / daytime / evening / night）」
  const isFilledList = value => Array.isArray(value) && value.length > 0;

  for (const category of FALLBACK_CATEGORIES) {
    const entry = fallbacks[category];
    const ok = Array.isArray(entry)
      ? isFilledList(entry)
      : TIME_BANDS.every(band => isFilledList(entry?.[band]));

    if (!ok) {
      throw new Error(`${path.join(dir, "fallbacks.json")} の ${category} が空か、時間帯（${TIME_BANDS.join(" / ")}）が足りません`);
    }
  }

  return {
    dir,
    name: profile.name,
    hourlyHeader: profile.hourlyHeader || "🕐 {time}",
    hourlyMotif: profile.hourlyMotif || "",
    anniversaryTone: profile.anniversaryTone || "キャラクターらしい口調",
    // 献立のジャンルの候補（毎回ここからランダムに1つ選ぶ。同じジャンルを並べれば出やすくなる）
    mealStyles: Array.isArray(profile.mealStyles) && profile.mealStyles.length
      ? profile.mealStyles
      : ["和食", "洋食", "中華"],
    // 時間帯ごとの話題の候補（morning / daytime / evening / night）
    // 文字列は { text } に揃える。seasons・hours があれば、その季節・時刻だけ選ばれる
    topics: normalizeTopics(profile.topics || {}, dir),
    // 時刻ごとの過ごし方のルール（例：19時以降は家にいるので学校の話をしない）
    timeRules: Array.isArray(profile.timeRules) ? profile.timeRules : [],
    // 休日や長期休みの予定（lib/schedule.js）
    dayPlans: validateDayPlans(profile.dayPlans || [], dir),
    // 曜日などで決まっている食事（例：平日の昼食は学校の食堂かお弁当）
    mealPlans: validateMealPlans(profile.mealPlans || [], dir),
    // 季節の行事（lib/schedule.js）。行事の日は休日の予定より優先される
    events: validateEvents(profile.events || [], dir),
    fallbacks,
    // 人格プロンプトは編集をすぐ反映できるよう毎回読み込む
    getPersonality: () => readText(dir, "personality.txt")
  };
}

const character = loadCharacter();

// 時報の書き出し（{time} を時刻に置き換える）
function formatHourlyHeader(time) {
  return character.hourlyHeader.replaceAll("{time}", time);
}

// hour（0〜23）が from〜to 時の範囲に入るか（23時〜4時のように日付をまたぐ範囲にも対応）
function inHourRange(hour, from, to) {
  return from <= to
    ? hour >= from && hour <= to
    : hour >= from || hour <= to;
}

// その時刻に当てはまる timeRules
// 例：{ "from": 19, "to": 4, "rule": "家で過ごしている", "avoidWords": ["学校", "部室"] }
function getActiveTimeRules(hour) {
  return character.timeRules.filter(rule => inHourRange(hour, rule.from, rule.to));
}

module.exports = {
  character,
  formatHourlyHeader,
  getActiveTimeRules
};
