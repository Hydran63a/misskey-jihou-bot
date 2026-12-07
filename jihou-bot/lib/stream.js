// Misskeyのストリーミング（WebSocket）で、bot宛てのメンション・リプライを受け取る
// Node.js 22 以上に組み込みの WebSocket を使う

const { MISSKEY_URL, MISSKEY_TOKEN } = require("../config");

// 切れたときに再接続するまでの待ち時間（失敗が続くほど長くする）
const RECONNECT_MIN = 5 * 1000;
const RECONNECT_MAX = 5 * 60 * 1000;

// onNote(note): bot宛てのメンション・リプライのノートを受け取る関数
function connectMainStream(onNote) {
  const url = MISSKEY_URL.replace(/^http/, "ws") + `/streaming?i=${encodeURIComponent(MISSKEY_TOKEN)}`;

  let delay = RECONNECT_MIN;

  // 同じノートが「メンション」と「リプライ」の両方で届くことがあるので、処理済みを覚えておく
  const seen = new Set();

  function connect() {
    const ws = new WebSocket(url);

    ws.addEventListener("open", () => {
      console.log("ストリーミング接続：メンションの待ち受けを開始しました");
      delay = RECONNECT_MIN;
      ws.send(JSON.stringify({
        type: "connect",
        body: { channel: "main", id: "main" }
      }));
    });

    ws.addEventListener("message", event => {
      let data;

      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }

      const { type, body } = data.body || {};

      if (data.type !== "channel" || (type !== "mention" && type !== "reply")) return;
      if (!body?.id || seen.has(body.id)) return;

      seen.add(body.id);
      if (seen.size > 1000) seen.delete(seen.values().next().value);

      Promise.resolve(onNote(body)).catch(error => {
        console.error("メンションの処理でエラー:", error.message);
      });
    });

    ws.addEventListener("close", () => {
      console.log(`ストリーミング切断：${Math.round(delay / 1000)}秒後に再接続します`);
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, RECONNECT_MAX);
    });

    // エラーのあとは必ず close が呼ばれるので、ここではログだけ出す
    ws.addEventListener("error", () => {
      console.error("ストリーミングでエラーが発生しました");
    });
  }

  connect();
}

module.exports = {
  connectMainStream
};
