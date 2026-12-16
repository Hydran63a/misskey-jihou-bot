// 夜の生活リマインダー

const { composePost } = require("../ai/compose");
const { getNow } = require("../lib/time");
const {
  getFallbackMessage,
  generateUnique,
  publish,
  withMention
} = require("./common");

// 時刻ごとのリマインダー内容
// ここに時刻を追加した場合は、キャラクターの fallbacks.json にも
// "reminder<時刻>" の予備文章を追加してください
const REMINDERS = {
  21: `21時の作業終了リマインダー。
・今日の作業を切り上げ、休息に切り替えるよう優しく提案する
・今日一日頑張ったことをさりげなく労う
・続きは明日の自分に任せよう、という前向きな表現も使える
・入浴や就寝は促さない
・作業をしていないことを責めない`,

  22: `22時の入浴リマインダー。
・お風呂で温まってリラックスするよう優しく提案する
・今日の疲れを流すような表現や、入浴後の心地よさを想像させる表現を使う
・作業終了や就寝は促さない
・入浴していないことを責めない`,

  23: `23時の就寝リマインダー。
・スマホや画面を置いて、寝る準備をするよう優しく提案する
・今日一日を優しく締めくくり、明日への期待を込める
・おやすみの挨拶を自然に入れる
・夜更かしを責めたり、脅したりしない`
};

const REMINDER_HOURS = Object.keys(REMINDERS).map(Number);

// リマインダーの切り口。毎日同じ目的でも似た文章にならないよう、日替わりで1つ選ぶ
const ANGLES = {
  21: [
    "今日できたことを1つ思い出して、区切りをつける",
    "机の上や道具を片づけて、気持ちを切り替える",
    "続きをメモに残して、明日の自分に渡す",
    "肩や首、目の疲れをゆるめる",
    "温かい飲み物でひと息つく",
    "窓の外の夜の空気に目を向けて、頭を休める",
    "音楽や本など、このあとの好きな時間を楽しみにする",
    "途中のままで終わっても大丈夫だという話"
  ],
  22: [
    "湯船で手足を伸ばしたときの、力が抜ける感覚",
    "入浴剤や石けんの香りの楽しみ",
    "湯気やお湯の音の心地よさ",
    "お風呂で考えごとがほどけていくこと",
    "湯上がりのさっぱりした気分と、一杯の飲み物",
    "面倒に感じる日の、お風呂へ向かう最初の一歩",
    "シャワーだけの日があってもよいという話",
    "お気に入りのタオルやパジャマが待っていること",
    "お風呂で鼻歌を歌ったり、ぼんやりしたりする時間"
  ],
  23: [
    "布団や枕の心地よさ",
    "スマホを手の届かない場所に置くこと",
    "部屋の明かりを少しずつ落とすこと",
    "静かな夜に聞こえる小さな音",
    "今夜見たい夢の話",
    "明日の朝の小さな楽しみ",
    "今日あった小さなよかったこと",
    "自分も眠くなってきている様子",
    "目を閉じて、ゆっくり深呼吸すること"
  ]
};

// リマインダーの重複チェック
// 毎日同じ目的で言葉が似やすいので、直近だけと比べ、通常の時報よりゆるく判定する
// それでも似ていたら、予備の文章ではなく一番似ていない案を使う
const UNIQUE_OPTIONS = { recent: 7, threshold: 0.5, keepBest: true };

// 日付から切り口を選ぶ（一巡するまで同じものは出ない。作り直すときは別の切り口にする）
function pickAngle(hour, dateKey, attempt) {
  const angles = ANGLES[hour];
  const dayNumber = Date.parse(dateKey) / (24 * 60 * 60 * 1000);

  // 作り直しには、しばらく先の日の切り口を使う（翌日と重ならないようにする）
  return angles[(dayNumber + (attempt - 1) * 3) % angles.length];
}

// 最近の投稿の書き出しと締めを「使わない言い方」として渡す
// （投稿を丸ごと渡すと、AIがお手本としてまねしてしまうため）
function formatAvoidPhrases(previousPosts) {
  if (!previousPosts.length) return "";

  const phrases = previousPosts.flatMap(post => {
    const sentences = post
      .replace(/[\p{Extended_Pictographic}\p{M}]/gu, "")
      .split(/[。！!？?\n]/)
      .map(sentence => sentence.trim())
      .filter(Boolean);

    if (!sentences.length) return [];

    const opening = sentences[0].split("、")[0];
    const ending = sentences[sentences.length - 1];

    // おやすみの挨拶は毎日使うので、避ける対象にしない
    return ending.includes("おやすみ") ? [opening] : [opening, ending];
  });

  return `最近使った書き出しや締めの言い方です。同じ言い方や、同じ文の流れを使わないでください。
${[...new Set(phrases)].map(phrase => `・${phrase}`).join("\n")}`;
}

const COMMON_REMINDER_RULES = `
・時刻や「〜時になりました」などの時報らしい書き出しは入れない
・「どんな一日でしたか」のような問いかけはしない
・指定された目的以外の生活習慣を指示しない
・相手の生活を決めつけず、提案する口調にする
・50〜100文字程度にまとめる
・毎回同じ書き出し（「そろそろ」など）や、同じ順番の文章にしない`;

async function postReminder(hour) {
  const category = `reminder${hour}`;
  const task = REMINDERS[hour];

  if (!task) {
    console.error(`${hour}時のリマインダーは定義されていません`);
    return;
  }

  let message = null;

  try {
    message = await generateUnique(
      category,
      (previous, attempt) => {
        const angle = pickAngle(hour, getNow().dateKey, attempt);
        console.log(`${category}: 今回の切り口「${angle}」`);

        return composePost(
          `${task}${COMMON_REMINDER_RULES}\n・今回の切り口は「${angle}」。これを中心に書く`,
          formatAvoidPhrases(previous)
        );
      },
      UNIQUE_OPTIONS
    );
  } catch (error) {
    console.error(`${hour}時リマインダー生成失敗:`, error.message);
  }

  // 生成できなかったときは予備の文章を使う
  if (!message) {
    message = getFallbackMessage(category, hour);
  }

  if (!message) return;

  await publish(category, withMention(message), message);
}

module.exports = {
  REMINDER_HOURS,
  postReminder
};
