// 起きた時刻・寝た時刻の記録（ユーザーごと）

const path = require("node:path");

const { DATA_DIR } = require("../config");
const { readJson, writeJson } = require("../lib/json-file");

const SLEEP_LOG_FILE = path.join(DATA_DIR, "sleep-log.json");

// 1人あたり、起床・就寝それぞれ何件まで残すか
const KEEP_RECORDS = 30;

// 同じ挨拶をこの時間内にくり返しても、新しい記録にはしない
const DUPLICATE_WINDOW = 3 * 60 * 60 * 1000;

// 保存されるデータの形
// { "ユーザーID": { "acct": "@user", "wake": ["2026-12-07T22:30:00.000Z", ...], "sleep": [...] } }

function loadLog() {
  return readJson(SLEEP_LOG_FILE, {});
}

// ユーザーの記録を返す（なければ空の記録）
function getUserLog(userId) {
  const user = loadLog()[userId] || {};

  return {
    wake: user.wake || [],
    sleep: user.sleep || []
  };
}

// 起床（"wake"）・就寝（"sleep"）を記録する
// 直前の同じ記録から DUPLICATE_WINDOW 以内なら記録せず false を返す
function addRecord(userId, acct, type, date = new Date()) {
  const log = loadLog();
  const user = log[userId] || { acct, wake: [], sleep: [] };
  const list = user[type] || [];
  const last = list.at(-1);

  if (last && date.getTime() - Date.parse(last) < DUPLICATE_WINDOW) {
    return false;
  }

  user.acct = acct;
  user[type] = [...list, date.toISOString()].slice(-KEEP_RECORDS);
  log[userId] = user;

  writeJson(SLEEP_LOG_FILE, log);
  return true;
}

module.exports = {
  getUserLog,
  addRecord
};
