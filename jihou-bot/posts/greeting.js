// 「おはよう」「おやすみ」への返事と、起きた時刻・寝た時刻の記録

const { NOTE_VISIBILITY, MISSKEY_URL, MISSKEY_TOKEN } = require("../config");
const { character } = require("../character");
const { getNow } = require("../lib/time");
const { postNote } = require("../lib/misskey");
const { composePost } = require("../ai/compose");
const { getUserLog, addRecord } = require("../store/sleep-log");

const HOUR = 60 * 60 * 1000;

// 同じ人の同じ挨拶には、この時間内は返事をしない（連投対策）
const REPLY_COOLDOWN = 10 * 60 * 1000;

// 「いつも」と比べる時刻の件数と、差を伝える最小の分数
const AVERAGE_COUNT = 7;
const NOTICEABLE_DIFF = 30;

// 挨拶の見分け方
const GREETINGS = {
  wake: { word: "おはよう", pattern: /おは(よう|よ)|good\s*morning/i },
  sleep: { word: "おやすみ", pattern: /おやすみ|お休み|good\s*night/i }
};

// Gemini が使えないときの返事（キャラクターの fallbacks.json に greetingWake / greetingSleep があればそちらを使う）
const DEFAULT_REPLIES = {
  wake: ["おはよう！今日もよろしくね。"],
  sleep: ["おやすみなさい。ゆっくり休んでね。"]
};

// 公開範囲は、元のノートと設定のうち狭いほうに合わせる
const VISIBILITY_ORDER = ["public", "home", "followers", "specified"];

let myUserId = null;
const lastReplied = new Map();

// ===== 判定と計算 =====

// 本文から「wake」「sleep」を判定する（どちらでもなければ null）
function detectGreeting(text) {
  const body = String(text || "").replace(/@[\w.-]+(@[\w.-]+)?/g, "");

  const found = Object.entries(GREETINGS)
    .map(([type, { pattern }]) => ({ type, index: body.search(pattern) }))
    .filter(({ index }) => index >= 0)
    .sort((a, b) => a.index - b.index);

  return found[0]?.type || null;
}

// 0時からの分数（設定タイムゾーン）
function minutesOfDay(date) {
  const { hour, minute } = getNow(date);
  return hour * 60 + minute;
}

// 「7時間30分」のような表記
function formatDuration(ms) {
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes}分`;
  return minutes ? `${hours}時間${minutes}分` : `${hours}時間`;
}

// 過去の時刻の平均（分）。就寝は日付をまたぐので、正午より前を翌日扱いにして計算する
function averageMinutes(isoList, crossesMidnight) {
  const values = isoList.map(iso => {
    const m = minutesOfDay(new Date(iso));
    return crossesMidnight && m < 12 * 60 ? m + 24 * 60 : m;
  });

  return values.reduce((sum, m) => sum + m, 0) / values.length;
}

// いつもとの差を言葉にする（記録が少なければ null）
function compareWithUsual(type, now, previous) {
  if (previous.length < 3) return null;

  const crossesMidnight = type === "sleep";
  const usual = averageMinutes(previous.slice(-AVERAGE_COUNT), crossesMidnight);

  let today = minutesOfDay(now);
  if (crossesMidnight && today < 12 * 60) today += 24 * 60;

  const diff = Math.round(today - usual);
  const label = type === "wake" ? "起きた" : "寝る";

  if (Math.abs(diff) < NOTICEABLE_DIFF) return `いつもと同じくらいの時刻に${label}`;

  return diff < 0
    ? `いつもより${formatDuration(-diff * 60000)}早く${label}`
    : `いつもより${formatDuration(diff * 60000)}遅く${label}`;
}

// 返事に使う記録の事実（コードで計算した正しい情報）
function buildFacts(type, now, log, recorded) {
  const facts = [`・今の時刻：${getNow(now).time}`];

  if (!recorded) {
    facts.push(`・少し前にも「${GREETINGS[type].word}」と言っていた（記録は前のまま）`);
    return facts;
  }

  if (type === "wake") {
    const lastSleep = log.sleep.at(-1);
    const slept = lastSleep && now - Date.parse(lastSleep);

    if (slept && slept < 16 * HOUR) {
      facts.push(`・ゆうべ寝た時刻：${getNow(new Date(lastSleep)).time}（睡眠時間：約${formatDuration(slept)}）`);
    }
  } else {
    const lastWake = log.wake.at(-1);
    const awake = lastWake && now - Date.parse(lastWake);

    if (awake && awake < 24 * HOUR) {
      facts.push(`・今日起きた時刻：${getNow(new Date(lastWake)).time}（起きていた時間：約${formatDuration(awake)}）`);
    }
  }

  const comparison = compareWithUsual(type, now, log[type]);
  if (comparison) facts.push(`・${comparison}`);

  return facts;
}

// ===== 返事 =====

function getFallbackReply(type) {
  const key = type === "wake" ? "greetingWake" : "greetingSleep";
  const list = character.fallbacks[key] || DEFAULT_REPLIES[type];
  return list[Math.floor(Math.random() * list.length)];
}

async function generateReply(type, name, facts) {
  const word = GREETINGS[type].word;

  try {
    return await composePost(
      `相手から「${word}」と話しかけられたので、${character.name}として返事をする。

【返事のルール】
・「${word}」への返事として自然な挨拶にする
・30〜70文字、1〜2文にまとめる
・【参考情報】の記録から、話題にできるものを1つだけ自然に取り入れてよい（数字をいくつも並べない）
・【参考情報】にない時刻や睡眠時間は書かない
・今の時刻に合わない挨拶なら、やさしく、さりげなく触れてもよい
・寝不足や夜更かしを責めない`,
      `【記録】\n${facts.join("\n")}`,
      { addressee: name }
    );
  } catch (error) {
    console.error(`挨拶の返事の生成失敗（予備の文章を使います）:`, error.message);
    return getFallbackReply(type);
  }
}

function replyVisibility(note) {
  const original = VISIBILITY_ORDER.indexOf(note.visibility);
  const configured = VISIBILITY_ORDER.indexOf(NOTE_VISIBILITY);
  return VISIBILITY_ORDER[Math.max(original, configured, 0)];
}

// bot宛てのノートを受け取り、挨拶なら返事をして記録する
async function handleMention(note) {
  const user = note.user || {};

  // 自分・他のbot・他のサーバーの人には返事をしない
  if (note.userId === myUserId || user.isBot || user.host) return;

  const type = detectGreeting(note.text);
  if (!type) return;

  const key = `${note.userId}:${type}`;
  if (Date.now() - (lastReplied.get(key) || 0) < REPLY_COOLDOWN) return;
  lastReplied.set(key, Date.now());

  const now = new Date(note.createdAt || Date.now());
  const acct = `@${user.username}`;
  const name = user.name || user.username;

  // 記録する前の状態で計算する（今回の記録を「いつも」に含めないため）
  const log = getUserLog(note.userId);
  const recorded = addRecord(note.userId, acct, type, now);
  const facts = buildFacts(type, now, log, recorded);

  console.log(`挨拶（${GREETINGS[type].word}）：${acct}${recorded ? "" : "（記録済み）"}`);

  const text = await generateReply(type, name, facts);
  const visibility = replyVisibility(note);

  await postNote(text, {
    replyId: note.id,
    visibility,
    ...(visibility === "specified" && { visibleUserIds: [note.userId] })
  });
}

// 自分（bot）のユーザーIDを取得する（自分の投稿に反応しないため）
async function loadMyUserId() {
  try {
    const response = await fetch(`${MISSKEY_URL}/api/i`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ i: MISSKEY_TOKEN }),
      signal: AbortSignal.timeout(15000)
    });
    const me = await response.json();
    myUserId = me.id || null;
  } catch (error) {
    console.error("botのユーザー情報の取得失敗:", error.message);
  }
}

module.exports = {
  detectGreeting,
  buildFacts,
  handleMention,
  loadMyUserId
};
