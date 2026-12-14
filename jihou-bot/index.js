// 時報bot：投稿スケジュールの登録

const cron = require("node-cron");

const {
  TIMEZONE,
  HOURLY_HOURS,
  GEMINI_MODEL,
  REMINDER_TARGET,
  GREETING_REPLY
} = require("./config");
const { character } = require("./character");
const { postHourly } = require("./posts/hourly");
const { ANNIVERSARY_HOUR } = require("./posts/anniversary");
const { REMINDER_HOURS, postReminder } = require("./posts/reminder");

// 時報を投稿する時刻（cron形式。.env の HOURLY_HOURS で決める。例："0 7,8,…,23 * * *"）
const HOURLY_SCHEDULE = `0 ${HOURLY_HOURS.join(",")} * * *`;

// 予期しないエラーでbotが止まらないようにする
function schedule(expression, name, task) {
  cron.schedule(
    expression,
    async () => {
      try {
        await task();
      } catch (error) {
        console.error(`${name}で予期しないエラー:`, error);
      }
    },
    { timezone: TIMEZONE }
  );
}

schedule(HOURLY_SCHEDULE, "時報", postHourly);

for (const hour of REMINDER_HOURS) {
  schedule(`0 ${hour} * * *`, `${hour}時リマインダー`, () => postReminder(hour));
}

// 「おはよう」「おやすみ」への返事（GREETING_REPLY=true のときだけ）
if (GREETING_REPLY) {
  const { connectMainStream } = require("./lib/stream");
  const { handleMention, loadMyUserId } = require("./posts/greeting");

  loadMyUserId().then(() => connectMainStream(handleMention));
}

process.on("unhandledRejection", error => {
  console.error("未処理のエラー:", error);
});

const pad = hour => `${String(hour).padStart(2, "0")}:00`;

// [7, 8, 9, 18, 19] → "07:00～09:00, 18:00～19:00"
function formatHours(hours) {
  if (hours.length === 24) return "24時間（毎時）";

  const ranges = [];
  for (const hour of hours) {
    const last = ranges[ranges.length - 1];
    if (last && last[1] === hour - 1) last[1] = hour;
    else ranges.push([hour, hour]);
  }

  return ranges
    .map(([from, to]) => (from === to ? pad(from) : `${pad(from)}～${pad(to)}`))
    .join(", ");
}

console.log(`${character.name}のbotを起動しました！`);
console.log(`キャラクター設定：${character.dir}`);
console.log(`時報：${formatHours(HOURLY_HOURS)}（${GEMINI_MODEL}）`);
console.log(`今日は何の日：${pad(ANNIVERSARY_HOUR)}${HOURLY_HOURS.includes(ANNIVERSARY_HOUR) ? "" : "（時報の時刻に含まれないため投稿されません）"}`);
console.log(`夜のリマインダー：${REMINDER_HOURS.map(pad).join(" / ")}`);
console.log(`リマインダー宛先：${REMINDER_TARGET || "（メンションなし）"}`);
console.log(`タイムゾーン：${TIMEZONE}`);
console.log(`おはよう・おやすみへの返事：${GREETING_REPLY ? "有効" : "無効"}`);
