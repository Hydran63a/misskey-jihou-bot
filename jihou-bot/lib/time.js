// 設定タイムゾーン（TIMEZONE）での現在日時

const { TIMEZONE } = require("../config");

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  weekday: "short",
  hourCycle: "h23"
});

const WEEKDAY_NAMES = { Sun: "日", Mon: "月", Tue: "火", Wed: "水", Thu: "木", Fri: "金", Sat: "土" };

function getNow(date = new Date()) {
  const parts = formatter.formatToParts(date);
  const get = type => parts.find(part => part.type === type).value;

  const year = get("year");
  const month = get("month");
  const day = get("day");
  const hour = get("hour");
  const minute = get("minute");

  return {
    hour: Number(hour),
    minute: Number(minute),
    // 例：07:00
    time: `${hour}:${minute}`,
    // 例：2026-11-20（保存データのキー）
    dateKey: `${year}-${month}-${day}`,
    // 例：1120（記念日APIのパラメータ）
    monthDay: `${month}${day}`,
    // 例：2026年11月20日（プロンプト用）
    dateLabel: `${year}年${Number(month)}月${Number(day)}日`,
    // 例：秋（月で決める体感の季節。話題選びに使う）
    season: getSeason(Number(month)),
    // 例：土（曜日）
    weekday: WEEKDAY_NAMES[get("weekday")],
    // 例：12-07（休みの期間の判定に使う）
    mmdd: `${month}-${day}`
  };
}

// 月（1〜12）から季節を決める（3〜5月：春 / 6〜8月：夏 / 9〜11月：秋 / 12〜2月：冬）
// 暦の上の季節（立冬など）は lib/calendar.js を使う
function getSeason(month) {
  if (month >= 3 && month <= 5) return "春";
  if (month >= 6 && month <= 8) return "夏";
  if (month >= 9 && month <= 11) return "秋";
  return "冬";
}

// 時刻（0〜23）から時間帯を決める
function getTimeBand(hour) {
  if (hour >= 5 && hour <= 10) return "morning";
  if (hour >= 11 && hour <= 15) return "daytime";
  if (hour >= 16 && hour <= 19) return "evening";
  return "night";
}

module.exports = {
  getNow,
  getTimeBand
};
