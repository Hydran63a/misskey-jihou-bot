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
