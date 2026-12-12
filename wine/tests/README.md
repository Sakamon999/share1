# 画面テスト

Playwright でアプリを実際のブラウザで開いて、主な機能が動くかを確かめます。日付は `?now=` で切り替え、天気の取得は止めて、毎回同じ結果になるようにしています。

## はじめて動かすとき

```
cd wine/tests
npm install
npx playwright install chromium
```

## 実行

```
npm test              # すべて
node run.js hunt      # 1つだけ(schedule / hunt / stores / shelf / game / mascot / layout)
```

最後に「OK の件数 / 全件数」が出ます。NG があると終了コードが 1 になります。確認に使った画面は `tests/out/` に保存されます(Git には入りません)。

## 中身

| ファイル | 確かめること |
| --- | --- |
| schedule.test.js | 木曜の公開、ネット注文の締切、カレンダー、金曜公開時代の記録の引き継ぎ |
| hunt.test.js | 手がかり、宝箱、レア度、発見と称号、コレクション、図鑑 |
| stores.test.js | いつものお店の登録、あった/なかった、削除 |
| shelf.test.js | 棚の写真から代わりを探す(claude.ai 版は Claude の応答をまねる)、棚で見つけたワインの記録 |
| game.test.js | 推理、金の宝箱、ポイント、ランクアップ、演出オフ |
| mascot.test.js | ヴィノのひとこと、成長、ランクアップ画面 |
| layout.test.js | 幅 320 / 390 / 1100px とダークモードで全タブがはみ出さないか |

棚の写真のテストには、リポジトリにある `hero.jpg` を使います。
