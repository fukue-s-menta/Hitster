# 音年表 / Year Line

曲を聴いて発売年の正しい位置に置いていくパーティゲームの Web 実装です。
GitHub Pages だけで動く静的 SPA で、サーバーもアカウントも要りません。

> **非公式のファンメイド実装です。**
> ボードゲーム「Hitster」（Koninklijke Jumbo B.V.）とは一切関係がありません。商標を避けるため
> アプリ名は「音年表 / Year Line」としています。ルールの説明文は公式テキストの引用ではなく、
> この実装に合わせて書き下ろしたものです。

設計の元になった調査・仕様は [docs/SPEC.md](docs/SPEC.md) にあります。

---

## クイックスタート

```bash
npm install
npm run dev          # http://localhost:5173/Hitster/
```

同梱の問題プールは `seeds/jpop-showa-reiwa.csv` から生成した 168 曲（1972–2024）です。
このプールには**音源URLが入っていない**ため、初期状態では「手動再生」モード
（DJが自分の音楽アプリで曲を流し、アプリは秒数だけ数える）で遊べます。
30秒プレビュー音源を付けるには、ネットワークのある環境で下記のパック生成を実行してください。

```bash
npm test             # ルールのユニットテスト（98件）
npm run typecheck
npm run build        # dist/ に静的出力
npm run smoke        # ブラウザで1ゲーム通し実行（要 vite preview）
```

---

## 実装状況

| フェーズ | 内容 | 状態 |
|---|---|---|
| M1 | パック生成スクリプト | ✅ 完了 |
| M2 | ゲームエンジン（純粋関数＋テスト） | ✅ 完了 |
| M3 | UI（パス&プレイ、手動／プレビュー音源） | ✅ 完了 |
| M4 | Pages デプロイ | ✅ 完了（PWA化は未着手） |
| M5 | YouTube / Spotify / Apple Music アダプタ | ⬜ 未実装（枠だけ用意） |
| M6 | WebRTC マルチデバイス | ⬜ 未実装 |

再生プロバイダは抽象化されており、`src/playback/providers.ts` に登録簿があります。
v1 で実際に動くのは `preview`（30秒プレビュー）と `manual`（DJが自分で流す）の2つです。
残りは選択肢として表示され、なぜ使えないかを画面上で説明します。

**Amazon Music は対象外です。** 公開された Web 再生 API / SDK が存在せず、実装しようがありません。

---

## ルールの実装範囲

公式 V3 の4モードを再現しています。

| モード | 初期トークン | カード獲得の条件 | ゲーム中のトークン獲得 |
|---|---|---|---|
| オリジナル | 2 | 正しい位置に置く | あり（上限5） |
| プロ | 5 | 位置＋曲名＋アーティスト名 | なし |
| エキスパート | 3 | 位置＋曲名＋アーティスト名＋発売年 | なし |
| 協力 | 5（チーム共有） | 正しい位置に置く | なし |

実装上、特に注意した点:

- **同年はどの順番でもよい。** 判定は `Y[i-1] <= y <= Y[i]` と等号を含みます。同年カードが
  既にある場合は複数のスロットが同時に正解になり、UI もそれを ◯ で示します。
- **スティール（HITSTER!宣言）の解決順。** 同一スロットには先着1人だけ。置けなかった後着は
  トークンを消費しません。手番プレイヤーが正解なら賭けられたトークンは全て没収、外れたら
  正解スロットに賭けた最先着がカードを奪います。
- **曲名・アーティスト名の判定は自己申告制。** 表記ゆれ（カタカナ／英語、括弧書き、feat.）の
  機械照合は実用にならないため、答え合わせ画面で正解を出し、テーブルの合意で決めます。
- **協力モードは共有タイムライン＋共有トークン。** 誤配置のたびに1枚減り、失うトークンが
  無い状態で誤配置すると負けです。

### ネタバレ防止（設計上の最重要要件）

- 曲名・アーティスト名・年・アートワークは `phase === 'revealing'` 以降でしか DOM に載りません。
  CSS で隠すのではなく、そもそもレンダリングしません。この境界は
  `useRevealedTrack()`（`src/store.tsx`）の一箇所に集約してあります。
- `navigator.mediaSession.metadata` には固定文字列を入れ、ロック画面や通知に曲名が出ないようにしています。
- `tools/smoke.mjs` は localStorage から「今出題中の曲」を読み、その曲名・アーティスト名・年が
  答え合わせ前の DOM に現れないことを実際のブラウザで検証します。

---

## アーキテクチャ

```
[ビルド時 / GitHub Actions]
  MusicBrainz API ──┐
   (原曲の初出年)    ├─→ public/packs/*.json （問題プール、リポジトリにコミット）
  iTunes Search API ─┘
   (30秒プレビューURL, アートワーク)

[実行時 / GitHub Pages 静的SPA]
  public/packs/*.json → GameEngine（純粋関数） → usePlayback
                                                  ├─ preview (<audio>)
                                                  └─ manual  (タイマーのみ)
```

| パス | 役割 |
|---|---|
| `src/game/types.ts` | データモデル。状態には**曲IDしか持たせない** |
| `src/game/rules.ts` | ルールの純粋関数（配置判定・スティール解決・モード定義） |
| `src/game/engine.ts` | `(state, action, index) => state` の reducer |
| `src/game/persist.ts` | localStorage 永続化（`schemaVersion` 付き） |
| `src/store.tsx` | React コンテキスト、undo 履歴、パック読み込み |
| `src/playback/` | 再生アダプタとプロバイダ登録簿 |
| `src/ui/` | 画面 |
| `tools/build-packs/` | 問題プール生成（Node、依存なし） |
| `seeds/` | シードCSV と `overrides.json` |

ゲーム状態が曲IDしか持たないのは意図的です。状態をそのまま UI に渡しても曲情報は漏れません。

---

## 問題プールの作り方

`seeds/*.csv` に「曲名, アーティスト名, 年（任意）, タグ（任意）」を並べ、生成スクリプトを回します。

```bash
# ネットワークあり: MusicBrainz と iTunes を引く（1曲あたり約4秒かかります）
npm run build:packs -- --country JP --contact "https://github.com/<you>/<repo>"

# ネットワークなし: シードCSVの year をそのまま使う（音源URLは付きません）
npm run build:packs:offline
```

出力は `public/packs/<id>.json` と `public/packs/<id>.report.md`（年代分布と要確認リスト）です。

### 年の正確さについて

配信サイトの `releaseDate` は**その音源が収録された盤**の日付なので、リマスター盤だと原曲の年と
大きくずれます（1975年の曲が「2011年」になるなど）。そのため採用順を次のようにしています。

1. `seeds/overrides.json`（手動指定）
2. MusicBrainz recording の `first-release-date`（原曲の初出年）
3. シードCSV の `year` 列
4. iTunes の `releaseDate` — このときだけ `yearConfidence: "low"` を付け、答え合わせ画面に注記が出ます

食い違いが出たら `public/packs/*.report.md` に警告として記録されるので、目視して
`seeds/overrides.json` で直してください。

### レート制限

- MusicBrainz: 1 req/秒、User-Agent に連絡先を入れること（匿名UAは強くスロットリングされます）
- iTunes Search API: 約20 req/分、超過で 403。指数バックオフを実装済み
- どちらも CORS 非対応なので、**実行時には叩けません**。ビルド時に取得してコミットします
- プレビューURL自体は `<audio src>` で直接再生でき CORS の影響を受けません（`crossorigin` を付けないこと）

### プレビューURLの寿命

プレビューURLは恒久的ではありません。`.github/workflows/build-packs.yml` が月次でパックを
作り直し、HEAD リクエストで生存確認したうえで差分があれば PR を作ります。

---

## デプロイ

`main` への push で `.github/workflows/deploy.yml` が GitHub Pages に配信します。

- Vite の `base` は `BASE_PATH` 環境変数で上書きでき、ワークフローがリポジトリ名を渡します
- ルーティングは `HashRouter`。Pages には SPA フォールバックが無いため、404.html のリダイレクト
  ハックを避けています

初回のみ、リポジトリ設定で次の2つが必要です。

1. **Settings → Pages → Source を "GitHub Actions"** にする
2. **Settings → General → Default branch を `main`** にする

`build` は成功するのに `deploy` ジョブだけが**ステップを1つも実行せず**（ランナーすら
割り当てられず）1秒で失敗する場合、原因は環境の保護ルールです。

Pages を有効にすると GitHub が `github-pages` 環境を自動で作り、「その時点のデフォルト
ブランチ名」を許可ブランチとして登録します。この登録は**ブランチ名で固定されるため、
あとからデフォルトブランチを変更しても書き換わりません**。デフォルトブランチを途中で
変えた場合は、次のどちらかが必要です。

- **Settings → Environments → `github-pages` → Deployment branches and tags** で `main` を追加する
- 一度 Pages を無効化してから、デフォルトブランチが `main` の状態で有効化し直す

なお `build-packs.yml` の `schedule` は、環境とは無関係に「デフォルトブランチ上の
ワークフロー定義」でしか起動しません。こちらは `main` をデフォルトにしておけば足ります。

---

## 法務・規約上の注意

法的助言ではありません。公開前にご自身で各サービスの規約を確認してください。

1. **商標**: 「Hitster」は Koninklijke Jumbo B.V. の製品名です。公開時は別名を使い、非公式である
   ことを明記してください（このリポジトリでは「音年表 / Year Line」を使っています）。
2. **ルールテキスト**: 公式ルールの逐語コピーは避け、自分の言葉で書き直してあります。
3. **iTunes Search API**: プレビュー音源はストア誘導の文脈での利用が想定されています。結果画面から
   Apple Music へのリンクを置いています。**音源そのものをリポジトリに再配布してはいけません**
   （URLの参照に留めること）。
4. **YouTube**: プレイヤーは200×200px以上で表示する必要があり、上に何かを重ねて曲名を隠すのは
   規約違反です。実装する場合は「DJが画面を見せない」運用に寄せてください。
5. **Spotify**: 他ソースのメディアと混在させることが禁止されています。アダプタを足す場合、
   同一画面に他プロバイダの音源を混ぜない設計にしてください。
6. **自前の音源**: 手持ちの mp3 をリポジトリにコミットするのは著作権侵害です。ローカル読み込みに
   限定してください。

### なぜ Spotify を土台にしないのか

2024年11月以降に登録された新規アプリでは `preview_url` が null になり、2026年2月以降の新規アプリは
開発モードで**利用者5人まで**、かつアプリ所有者に Premium が必要です。Extended Quota は法人向けで
個人には現実的ではありません。個人が公開する Web ゲームの基盤としては成立しないため、
30秒プレビュー音源を第一候補にしています。

（この状況は変わり得ます。Spotify アダプタを実装する前に Developer Dashboard の現状を確認してください。）

---

## 今後の課題

- 曲数を増やす（10人で最後まで遊ぶには最低300曲、理想は1000曲以上。現在168曲）
- 年代分布の設計（参加者の世代に合わせたパックの用意）
- PWA 化（オフラインでも既取得パックで遊べるように）
- YouTube / Spotify / Apple Music アダプタ（M5）
- WebRTC によるマルチデバイス対応（M6）
- 日本語楽曲の MusicBrainz カバレッジと iTunes プレビュー保有率の実測
