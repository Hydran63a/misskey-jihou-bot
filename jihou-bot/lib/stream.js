// Misskeyのストリーミング（WebSocket）で、bot宛てのメンション・リプライを受け取る
// Node.js 22 以上に組み込みの WebSocket を使う

const { MISSKEY_URL, MISSKEY_TOKEN } = require("../config");

// 切れたときに再接続するまでの待ち時間（失敗が続くほど長くする）
const RECONNECT_MIN = 5 * 1000;
const RECONNECT_MAX = 5 * 60 * 1000;

// ステータスコードごとの、よくある原因
const STATUS_HINTS = {
  400: "リクエストが受け付けられませんでした（MISSKEY_URL が Misskey のアドレスか確認してください）",
  401: "トークンに「アカウントの情報を見る」権限がないか、トークンが正しくありません（ストリーミングには read:account 権限が必要です）",
  403: "トークンの権限が足りないか、アクセスが拒否されました",
  404: "/streaming が見つかりません（MISSKEY_URL が Misskey のアドレスか確認してください）",
  502: "リバースプロキシ（nginx など）が Misskey につながっていません",
  503: "Misskey が一時的に応答していません"
};

let diagnosed = false;

// WebSocket の接続要求を送って、サーバーが返したステータスコードを調べる
function probeHandshake(url) {
  const target = new URL(url.replace(/^ws/, "http"));
  const client = target.protocol === "https:" ? require("node:https") : require("node:http");

  return new Promise(resolve => {
    const request = client.request(target, {
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": Buffer.from(String(Math.random())).toString("base64")
      },
      timeout: 10000
    });

    request.on("upgrade", (response, socket) => {
      socket.destroy();
      resolve({ status: 101 });
    });
    request.on("response", response => {
      response.resume();
      resolve({ status: response.statusCode });
    });
    request.on("timeout", () => request.destroy(new Error("タイムアウト")));
    request.on("error", error => resolve({ error: error.code || error.message }));
    request.end();
  });
}

// 接続できない原因を調べてログに出す（トークンはログに出さない）
async function diagnose(url) {
  console.error("--- ストリーミング接続の診断 ---");

  const handshake = await probeHandshake(url);

  if (handshake.error) {
    console.error(`・サーバーにつながりません：${handshake.error}（MISSKEY_URL のアドレスを確認してください）`);
  } else if (handshake.status === 101) {
    console.error("・接続要求は受け付けられました（一時的な切断の可能性があります）");
  } else {
    const hint = STATUS_HINTS[handshake.status] || "予期しない応答です";
    console.error(`・サーバーの応答：HTTP ${handshake.status} … ${hint}`);
  }

  try {
    const response = await fetch(`${MISSKEY_URL}/api/i`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ i: MISSKEY_TOKEN }),
      signal: AbortSignal.timeout(10000)
    });
    const me = await response.json().catch(() => ({}));

    console.error(response.ok && me.username
      ? `・トークンは有効です（@${me.username}）`
      : `・トークンの確認に失敗しました：HTTP ${response.status} ${me.error?.message || ""}`);
  } catch (error) {
    console.error(`・API にもつながりません：${error.message}`);
  }

  console.error("-------------------------------");
}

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

    ws.addEventListener("close", event => {
      const reason = event.reason ? ` ${event.reason}` : "";
      console.log(`ストリーミング切断（コード ${event.code}${reason}）：${Math.round(delay / 1000)}秒後に再接続します`);
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, RECONNECT_MAX);
    });

    // エラーのあとは必ず close が呼ばれるので、ここではログを出すだけ
    // Node.js の WebSocket はエラーの理由を教えてくれないので、最初の1回だけ原因を調べる
    ws.addEventListener("error", () => {
      console.error(`ストリーミングでエラーが発生しました（接続先：${url.split("?")[0]}）`);

      if (!diagnosed) {
        diagnosed = true;
        diagnose(url).catch(() => {});
      }
    });
  }

  connect();
}

module.exports = {
  connectMainStream
};
