// Misskeyへのノート投稿

const {
  MISSKEY_URL,
  MISSKEY_TOKEN,
  NOTE_VISIBILITY,
  LOCAL_ONLY
} = require("../config");

const REQUEST_TIMEOUT = 15 * 1000;

// 投稿に成功したら true を返す（失敗しても例外は投げない）
// options.replyId       : 返信先のノートID（返信するとき）
// options.visibility    : 公開範囲（省略時は NOTE_VISIBILITY）
// options.visibleUserIds: visibility が "specified"（ダイレクト）のときの宛先
async function postNote(text, options = {}) {
  try {
    const response = await fetch(`${MISSKEY_URL}/api/notes/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        i: MISSKEY_TOKEN,
        text,
        visibility: options.visibility || NOTE_VISIBILITY,
        localOnly: LOCAL_ONLY,
        ...(options.replyId && { replyId: options.replyId }),
        ...(options.visibleUserIds && { visibleUserIds: options.visibleUserIds })
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT)
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || result.error) {
      console.error(
        "投稿失敗:",
        result.error?.message || `HTTP ${response.status}`
      );
      return false;
    }

    console.log("投稿成功:", result.createdNote?.id);
    return true;

  } catch (error) {
    console.error("通信エラー:", error.message);
    return false;
  }
}

module.exports = {
  postNote
};
