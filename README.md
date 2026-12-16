# misskey-jihou-bot

Misskey 向けの **時報bot** と、そのお供の **Gemini API 監視bot** です。

## なにこれ

Misskeyに、1時間ごとに時報をお知らせしてくれるbotです。
時報とAPI監視を同じbotから通知すると、キャラクター性が崩れてしまうため、2つのbotに分離しています。

時報botは Google の Gemini API でキャラクターの文章を生成し、毎時の時報や夜のリマインダーを投稿します。
キャラクターはフォルダを差し替えるだけで変更できます。初期キャラクターは、古い柱時計に宿る精「こよみ」です。

```
🕰️ 15:00になりました。
散歩の途中で、日なたで丸くなっている猫を見かけました。あまりに気持ちよさそうで、しばらく見入ってしまいました。🐈
```

## できること

### 時報bot（`jihou-bot/`）

| 時刻 | 投稿 |
|---|---|
| 07:00〜23:00 の毎時（`HOURLY_HOURS` で24時間にもできる） | 時報（時間帯ごとの話題をランダムに選んで生成） |
| 08:00 / 12:00 / 18:00 | 献立を話題にした時報（直近3日の料理と重ならないように生成） |
| 10:00 | 今日は何の日（[今日は何の日API](https://api.whatistoday.cyou/) から取得した記念日を紹介） |
| 21:00 / 22:00 / 23:00 | 生活リマインダー（作業終了・入浴・就寝） |
| いつでも（オプション） | bot 宛ての「おはよう」「おやすみ」に返事をして、起きた時刻・寝た時刻を記録 |

- **正しい暦**：二十四節気・七十二候を太陽の位置から計算し、AI に渡します。生成文の暦が間違っていれば作り直します。
- **重複の回避**：過去の投稿と似た文章ができたら作り直します。
- **エラー時も止まらない**：Gemini が使えないときは、キャラクターの予備文章（時間帯別）で投稿します。
- **おはよう・おやすみ**（`GREETING_REPLY=true`）：同じサーバーのユーザーからの挨拶に返事をします。睡眠時間や「いつもより早起き」などはコードで計算し、返事に取り入れます。

### 監視bot（`error-kanshi-bot/`・オプション）

時報botが記録した Gemini API の状態を30秒ごとに確認し、変化があれば Misskey に投稿します。

| 状態 | 通知 |
|---|---|
| 混雑（503） | ⚠️ Gemini APIの過負荷（503エラー）を検知しました。 |
| 利用上限（429） | ⚠️ Gemini APIの利用上限（429エラー）に達しました。… |
| 認証エラー | ❌ Gemini APIの認証に失敗しました。APIキーを確認してください。 |
| その他のエラー | ⚠️ Gemini APIでエラーが発生しました。 |
| 復旧 | ✅ Gemini APIの復旧を確認しました。 |

## 必要なもの

- Node.js 22 以上
- Misskey の bot アカウントと、アクセストークン（権限：「ノートを作成・削除する」。おはよう・おやすみへの返事を使うなら「アカウントの情報を見る」も）
- [Gemini API キー](https://aistudio.google.com/apikey)

## セットアップ

### 1. 時報bot

```bash
cd jihou-bot
npm ci
cp .env.example .env
```

`.env` を開いて、少なくとも次の3つを設定します。

```
MISSKEY_URL=https://あなたのサーバー
MISSKEY_TOKEN=アクセストークン
GEMINI_API_KEY=GeminiのAPIキー
```

起動します。

```bash
npm start
```

### 2. 監視bot（使う場合のみ）

時報bot の `.env` で `STATUS_MONITOR=true` にしてから、監視botを設定します。

```bash
cd error-kanshi-bot
npm ci
cp .env.example .env
npm start
```

### 常駐させる

サーバーで動かし続けるには、[pm2](https://pm2.keymetrics.io/) などのプロセス管理ツールが便利です。

```bash
npm install -g pm2
pm2 start jihou-bot/index.js --name jihou-bot
pm2 start error-kanshi-bot/index.js --name error-kanshi-bot
pm2 save
```

## 設定（`jihou-bot/.env`）

| 変数 | 既定値 | 説明 |
|---|---|---|
| `MISSKEY_URL` | （必須） | 投稿先の Misskey サーバー |
| `MISSKEY_TOKEN` | （必須） | bot アカウントのアクセストークン |
| `NOTE_VISIBILITY` | `public` | 公開範囲（`public` / `home` / `followers`） |
| `LOCAL_ONLY` | `true` | `true` なら連合なしで投稿 |
| `CHARACTER` | `koyomi` | `characters/` 内のフォルダ名、またはフォルダへのパス |
| `REMINDER_TARGET` | （空） | リマインダーでメンションする相手（例：`@user@example.com`） |
| `OWNER_NAME` | （空） | キャラクターが話しかける相手の呼び名 |
| `HOURLY_HOURS` | `7-23` | 時報を投稿する時刻。24時間稼働なら `0-23`。`7-12,18-23` のように複数の範囲や、`22-2` のように日付をまたぐ範囲も書ける |
| `TIMEZONE` | `Asia/Tokyo` | 時報のタイムゾーン |
| `GREETING_REPLY` | `false` | `true` なら「おはよう」「おやすみ」に返事をして、起床・就寝時刻を `DATA_DIR/sleep-log.json` に記録 |
| `GEMINI_API_KEY` | （必須） | Gemini API キー |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | 使用するモデル |
| `DATA_DIR` | `./data` | 投稿履歴と献立の保存先 |
| `STATUS_MONITOR` | `false` | 監視botを使うなら `true` |
| `GEMINI_STATUS_FILE` | `../data/gemini-status.json` | 監視botと共有する状態ファイル |

> 二十四節気・七十二候は日本の暦のため、日付の区切りは常に日本時間で計算します。

## キャラクターを作る

`jihou-bot/characters/koyomi/` をコピーして、中身を書き換えます。

```
characters/my-chara/
├── character.json   名前・時報の書き出し・話題の候補
├── personality.txt  人格と口調（文字数などのルールは書かなくてよい）
└── fallbacks.json   Gemini が使えないときの予備文章
```

`.env` で `CHARACTER=my-chara` にすれば切り替わります。
リポジトリの外に置く場合は `CHARACTER=../../my-characters/my-chara` のようにパスで指定できます（公開したくないキャラクターはこの方法がおすすめです）。

### character.json

```json
{
  "name": "こよみ",
  "hourlyHeader": "🕰️ {time}になりました。",
  "hourlyMotif": "暦や季節の移ろいなど、こよみらしい視点を自然に取り入れる。",
  "anniversaryTone": "穏やかな丁寧語",
  "mealStyles": ["和食", "洋食", "中華"],
  "topics": {
    "morning": ["朝の空気や光の感じ", "..."],
    "daytime": ["散歩の途中で見つけた景色", "..."],
    "evening": ["夕焼けや日の入りの時刻", "..."],
    "night":   ["夜の静けさ", "..."]
  }
}
```

| 項目 | 説明 |
|---|---|
| `name` | キャラクター名（必須） |
| `hourlyHeader` | 時報の1行目。`{time}` が時刻（例：`07:00`）に置き換わる |
| `hourlyMotif` | 時報に取り入れてほしいキャラクターらしさ |
| `anniversaryTone` | 記念日紹介の口調 |
| `mealStyles` | 献立のジャンルの候補（省略時は和食・洋食・中華）。毎食ここからランダムに選ばれる。`["和食", "和食", "洋食"]` のように同じジャンルを並べると出やすくなる |
| `topics` | 時間帯ごとの話題の候補。毎回ここからランダムに1つ選ばれる（朝 5〜10時 / 昼 11〜15時 / 夕方 16〜19時 / 夜 20〜4時）。季節や時刻を限定するときは下の書き方を使う |
| `timeRules` | 時刻ごとの過ごし方（省略可）。前後の投稿で居場所が矛盾しないようにする。下の例を参照 |

#### 季節や時刻を限定した話題

`topics` の中身は、文字列のほかに次の形でも書けます。`seasons` と `hours` はどちらも省略できます。

```json
"evening": [
  "帰り道で見かけた景色",
  { "text": "夕焼けの色", "seasons": ["秋", "冬"], "hours": [16, 17] },
  { "text": "夕焼けの色", "seasons": ["春", "夏"], "hours": [17, 18, 19] }
]
```

季節は月で決まります（3〜5月：春 / 6〜8月：夏 / 9〜11月：秋 / 12〜2月：冬）。
この例では、冬の夕焼けは16〜17時、夏の夕焼けは17〜19時だけ話題になります。

#### 時刻ごとの過ごし方

```json
"timeRules": [
  {
    "from": 19, "to": 4,
    "rule": "もう学校からは帰っていて、家で過ごしている",
    "avoidWords": ["学校", "教室", "部活"]
  }
]
```

`from`〜`to` 時（日付をまたいでもよい）のあいだ、`rule` を時報・リマインダー・挨拶の返事のプロンプトに加えます。
`avoidWords` を含む `topics` はその時刻には選ばれず、AI にもその話題に触れないよう伝えます。

#### 休日や長期休みの予定（`dayPlans`）

土日や夏休みなど、条件に合う日には予定の候補から1つが選ばれます（省略可）。
選び方は日付で決まるので、同じ日なら一日中（bot を再起動しても）同じ予定です。

```json
"dayPlans": [
  {
    "label": "夏休み",
    "when": { "dates": [["07-20", "08-31"]] },
    "plans": [ ... ]
  },
  {
    "label": "休日",
    "when": { "days": ["土", "日"] },
    "plans": [
      {
        "name": "友達とゲームセンター", "weight": 2, "from": 11, "to": 17,
        "rule": "友達とゲームセンターに遊びに来ている",
        "topics": ["クレーンゲームの景品", "友達の格ゲーの腕前"],
        "mealStyle": "ゲームセンター近くのファストフード",
        "avoidWords": ["学校", "授業"]
      },
      { "name": "家でのんびり", "weight": 3, "rule": "家でのんびり過ごしている", "avoidWords": ["学校", "授業"] }
    ]
  }
]
```

| 項目 | 説明 |
|---|---|
| `when.days` / `when.dates` | 曜日（`"日"`〜`"土"`）か、`"MM-DD"` の期間（年をまたいでもよい）。上にあるものが優先 |
| `weight` | 選ばれやすさ（省略時は1） |
| `from` / `to` | 出かけている時刻。前は「出かける前で家にいる」、後は「帰ってきて家にいる」としてプロンプトに伝える |
| `rule` | 出かけている間の様子 |
| `topics` | 出かけている間は、時報の話題をここから選ぶ |
| `mealStyle` | 出かけている間の食事（例：カフェ） |
| `avoidWords` | その日一日、触れない話題 |

月の話題（「月」を含む話題）は、その時刻に月が空に出ているときだけ選ばれます。

#### 曜日で決まっている食事（`mealPlans`）

平日の昼は学校の食堂かお弁当、のように決められます（省略可）。書いていない食事は `mealStyles` のジャンルから選ばれます。
休日の予定（`dayPlans`）や行事（`events`）の `rule` がある日は、そちらが優先されます。

```json
"mealPlans": [
  {
    "slot": "昼食",
    "when": { "days": ["月", "火", "水", "木", "金"] },
    "styles": [
      { "name": "学校の食堂", "menu": "カレーや麺類など、手頃なメニューを1〜2品" },
      { "name": "家から持ってきたお弁当", "menu": "家庭的なおかずを3〜4品" }
    ]
  }
]
```

| 項目 | 説明 |
|---|---|
| `slot` | `朝食` / `昼食` / `夕食` |
| `when` | `dayPlans` と同じ（`days` / `dates` / `nth`） |
| `styles` | 食べ方の候補。毎回1つ選ばれる（続けて同じものはなるべく避ける）。`name` は食べる場所や食べ方、`menu` は献立の内容や品数 |

#### 季節の行事（`events`）

運動会・大晦日・お正月など、決まった日の行事を書けます（省略可）。
`rule` のある行事の日は、休日の予定（`dayPlans`）より行事が優先されます。

```json
"events": [
  {
    "name": "運動会",
    "when": { "dates": [["10-10", "10-10"]] },
    "from": 8, "to": 16,
    "rule": "学園の運動会に参加している",
    "topics": ["クラス対抗リレー", "玉入れ", "お弁当の時間"],
    "mealStyle": "運動会のお弁当",
    "avoidWords": ["授業"]
  },
  {
    "name": "大晦日",
    "when": { "dates": [["12-31", "12-31"]] },
    "rule": "大晦日。年越しの支度をしている",
    "moments": [{ "hour": 23, "task": "遠くから除夜の鐘が聞こえてくる大晦日の夜" }]
  },
  {
    "name": "年明け",
    "when": { "dates": [["01-01", "01-01"]] },
    "moments": [{ "hour": 0, "task": "「あけましておめでとう」と新年のあいさつをする" }]
  },
  {
    "name": "スポーツの日",
    "when": { "nth": [{ "month": 10, "weekday": "月", "n": 2 }] },
    "rule": "祝日でお休み。家族と公園に出かけている"
  }
]
```

| 項目 | 説明 |
|---|---|
| `name` | 行事の名前（必須） |
| `when` | `days` / `dates` は `dayPlans` と同じ。`nth` は「◯月の第◯◯曜日」（毎年日付が変わる祝日など） |
| `rule` ・`from` / `to` ・`topics` ・`mealStyle` ・`avoidWords` | `dayPlans` の予定と同じ |
| `moments` | その時刻だけの特別な時報。`hour` の時報が `task` の内容になる（10時の記念日紹介より優先） |

`moments` の時刻が `HOURLY_HOURS` に含まれていないと、その時報は投稿されません（例：0時の年明けは `HOURLY_HOURS=0-23` などが必要）。
`moments` は、その行事の `when` に当てはまる日すべてで出ます。1日だけにしたいときは、上の「年明け」のように1日だけの行事に分けてください。

### fallbacks.json

`hourly` は時間帯ごと（`morning` / `daytime` / `evening` / `night`）でも、ひとつの配列でも書けます。
予備文章はいつ使われるかわからないので、特定の季節や事実に触れない文章にするのがおすすめです。

```json
{
  "hourly": {
    "morning": ["..."], "daytime": ["..."], "evening": ["..."], "night": ["..."]
  },
  "reminder21": ["..."],
  "reminder22": ["..."],
  "reminder23": ["..."],
  "greetingWake": ["..."],
  "greetingSleep": ["..."]
}
```

`greetingWake` / `greetingSleep` は「おはよう」「おやすみ」への返事の予備文章です（省略可）。

## フォルダ構成

```
jihou-bot/
├── index.js        スケジュールの登録
├── config.js       .env の読み込み
├── character.js    キャラクターの読み込み
├── characters/     キャラクター
├── ai/             Gemini の呼び出しとプロンプトの組み立て
├── posts/          時報・記念日・リマインダー・挨拶への返事
├── store/          投稿履歴・献立・起床と就寝の記録
└── lib/            時刻・暦・月・Misskey（投稿とストリーミング）・JSON の共通処理
error-kanshi-bot/
└── index.js        監視bot
```

## ライセンス

[Apache License 2.0](LICENSE)

## このコードについて

このコードはChatGPTで生成したものを、人間の目でチェックしてから、Claudeで修正したものです。


