// 環境変数（.env）の読み込みと検証

const path = require("node:path");

require("dotenv").config({ path: path.join(__dirname, ".env") });

function required(name) {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`環境変数 ${name} が設定されていません（.env を確認してください）`);
  }

  return value;
}

function optional(name, defaultValue = "") {
  const value = process.env[name]?.trim();
  return value ? value : defaultValue;
}

function bool(name, defaultValue) {
  const value = process.env[name]?.trim().toLowerCase();

  if (!value) return defaultValue;

  return ["1", "true", "yes", "on"].includes(value);
}

function timezone(name, defaultValue) {
  const value = optional(name, defaultValue);

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
  } catch {
    throw new Error(`環境変数 ${name} のタイムゾーン「${value}」が不正です（例：Asia/Tokyo）`);
  }

  return value;
}

// 時刻の範囲を時刻の配列にする
// 例："7-23" → [7, 8, …, 23] / "0-23" → 24時間 / "22-2" → [0, 1, 2, 22, 23] / "7-12,18-23"
function hourList(name, defaultValue) {
  const value = optional(name, defaultValue);
  const hours = new Set();

  for (const part of value.split(",")) {
    const match = part.trim().match(/^(\d{1,2})(?:-(\d{1,2}))?$/);
    const from = match && Number(match[1]);
    const to = match && Number(match[2] ?? match[1]);

    if (!match || from > 23 || to > 23) {
      throw new Error(`環境変数 ${name} の「${value}」が不正です（例：7-23、0-23、7-12,18-23）`);
    }

    // 22-2 のように日付をまたぐ範囲にも対応する
    for (let hour = from; ; hour = (hour + 1) % 24) {
      hours.add(hour);
      if (hour === to) break;
    }
  }

  return [...hours].sort((a, b) => a - b);
}

// 相対パスはこのbotのフォルダを基準に解決する
function resolvePath(value) {
  return path.isAbsolute(value) ? value : path.resolve(__dirname, value);
}

// サーバーのアドレスを "https://example.com" の形に揃える
// "example.com" のように https:// が抜けていたら補って、ログで知らせる
function serverUrl(name) {
  let value = required(name).replace(/\/+$/, "");

  if (/^https?:?$/i.test(value)) {
    throw new Error(`環境変数 ${name} にサーバーのアドレスがありません（例：https://misskey.example.com）`);
  }

  if (!/^https?:\/\//i.test(value)) {
    console.warn(`環境変数 ${name} に https:// がないので補いました（${value} → https://${value}）。.env の書き方を確認してください`);
    value = `https://${value}`;
  }

  try {
    new URL(value);
  } catch {
    throw new Error(`環境変数 ${name} の「${value}」はアドレスとして正しくありません（例：https://misskey.example.com）`);
  }

  return value;
}

module.exports = {
  // Misskey
  MISSKEY_URL: serverUrl("MISSKEY_URL"),
  MISSKEY_TOKEN: required("MISSKEY_TOKEN"),
  NOTE_VISIBILITY: optional("NOTE_VISIBILITY", "public"),
  LOCAL_ONLY: bool("LOCAL_ONLY", true),

  // 夜のリマインダーでメンションする相手（空ならメンションなし）
  REMINDER_TARGET: optional("REMINDER_TARGET"),

  // botが話しかける相手の呼び名（空なら名前を呼ばない）
  OWNER_NAME: optional("OWNER_NAME"),

  // 「おはよう」「おやすみ」のメンションに返事をして、起床・就寝時刻を記録する
  GREETING_REPLY: bool("GREETING_REPLY", false),

  // 使用するキャラクター（characters/ 内のフォルダ名、またはフォルダへのパス）
  CHARACTER: optional("CHARACTER", "koyomi"),

  // 時報を投稿する時刻（既定は 7〜23時。24時間なら "0-23"）
  HOURLY_HOURS: hourList("HOURLY_HOURS", "7-23"),

  // 時報のタイムゾーン（IANA形式）
  TIMEZONE: timezone("TIMEZONE", "Asia/Tokyo"),

  // Gemini
  GEMINI_API_KEY: optional("GEMINI_API_KEY"),
  GEMINI_MODEL: optional("GEMINI_MODEL", "gemini-3.5-flash-lite"),

  // 投稿履歴・最近の献立を保存するフォルダ
  DATA_DIR: resolvePath(optional("DATA_DIR", "./data")),

  // 監視bot（error-kanshi-bot）を使うときは true（稼働状態ファイルを書き込む）
  STATUS_MONITOR: bool("STATUS_MONITOR", false),

  // 監視botと共有するGemini稼働状態ファイル
  GEMINI_STATUS_FILE: resolvePath(
    optional("GEMINI_STATUS_FILE", "../data/gemini-status.json")
  )
};
