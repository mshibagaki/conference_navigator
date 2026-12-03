# Conference Navigator

要旨集PDFから、個人用・オフラインの学会ナビと聴講ノートを作るためのテンプレートです。利用者がCodexなどのAIに言葉で依頼し、できた画面を試しながら一緒に直していく使い方を想定しています（バイブコーディング）。プログラムを書けなくても、まず検索とメモから試せます。

**リポジトリには共通コード、架空サンプル、作成手順だけを置きます。** 実際のPDF・要旨・著者一覧・研究関心・個人メモ・生成HTMLは、リポジトリ外の個人作業フォルダに保存します。非公開リポジトリでも、この分離を保ちます。

## はじめて使う

[架空のデモ要旨集を開く（PDF・9ページ）](examples/synthetic/learning-forum/forum-demo.pdf) · [初めてのチュートリアル](docs/TUTORIAL.md)

このリポジトリをAIに開いてもらい、次のように頼んでください。AIが準備・生成を進め、利用者は完成したHTMLを開いて、使い心地や誤りを言葉で伝えます。

> このリポジトリのチュートリアルに沿って、同梱の架空デモを作ってください。演題検索とメモ、シンポジウム比較、ポスター巡回・評価を試したいです。保存先はリポジトリの外にして、開くHTMLと最初に試す操作を教えてください。

自分の学会で使うときは、要旨集PDFをAIに渡し、[自分の学会用の依頼文](docs/TUTORIAL.md#4-自分の学会で使う)から始めます。画面や機能の変更も、試した結果をそのままAIに伝えて依頼できます。公式情報の誤り、研究関心、推薦候補、予定の確定は利用者が確認します。

| やりたいこと | 最初の操作 |
|---|---|
| サンプルで使い心地を試す | [デモを作って開く](docs/TUTORIAL.md#1-デモを作って開く)。一般口頭4件、シンポジウム2枠4件、ポスター8件を収録しています。 |
| すでにHTMLを受け取った | ブラウザで開き、[演題を探してメモを残す](docs/TUTORIAL.md#2-演題を探してメモを残す)へ進みます。 |
| 自分の学会の要旨集から作る | [依頼文の例](docs/TUTORIAL.md#4-自分の学会で使う)をコピーし、自分のPDFを添えます。 |

完成したアプリはブラウザで動きます。閲覧・検索・メモにサーバーやAPIキーは不要です。

## コマンドで作る場合（5段階の確認後）

アプリの生成には Python 3.11以上と IANA タイムゾーンデータが必要です。Windowsなど、Pythonからタイムゾーンデータを参照できない環境では、生成に使うPythonで `python -m pip install tzdata` を実行してください。`py -3` を使う場合は `py -3 -m pip install tzdata` です。[Pythonのタイムゾーンデータの説明](https://docs.python.org/ja/3.11/library/zoneinfo.html#data-sources)

PDFの抽出・画像化には Poppler の `pdfinfo`、`pdftotext`、`pdftoppm` が必要です。リポジトリのテストには Node.js 20以上を使います。生成したHTMLはそのままブラウザで開け、オフラインで利用できます。

```sh
# リポジトリのルートで実行。作業先は必ずリポジトリ外にします。
python -m conference_navigator prepare --pdf /path/to/abstracts.pdf --workspace /path/to/private-conference

# prompts/01〜04で各JSONを作り、関心・候補・予定をユーザーが確認した後
python -m conference_navigator compose --conference /path/to/private-conference/conference.json --topic-map /path/to/private-conference/topic_map.json --interest /path/to/private-conference/user_interest.json --recommendations /path/to/private-conference/recommendations.json --schedule /path/to/private-conference/schedule.json --output /path/to/private-conference/bundle.json
python -m conference_navigator build --data /path/to/private-conference/bundle.json --pdf /path/to/private-conference/sources/abstracts.pdf --output /path/to/private-conference/app/index.html --render-assets --versioned-copy
```

Windowsでは `/path/to/...` を実際のパスに置き換え、空白があれば引用符で囲みます。`python` が使えなければ `py -3` を使えます。ビルド時の保存先もリポジトリ内は拒否します。生成された `index.html` を開き、隣のPDFをそのまま残してください。`--versioned-copy` は同じ内容の `index-YYYYMMDD-HHMM.html` も出力します。スマホのファイル受け渡しアプリが古いコピーを開き続ける場合に、日時の新しいファイルを開けば最新版になります（古い別名ファイルは自動削除しません）。画面の見出し下に生成時刻が表示されます。

## 学会に合わせて使う機能

| 作りたいもの | 用意する入力 | アプリでできること |
|---|---|---|
| 最初の検索・メモ用プレビュー | 照合済みの公式情報で `compose --preview` → `build` | 日英タイトル・著者などのAND検索、注目、演題メモの保存とコピー |
| シンポジウムの比較 | 公式枠に `format: "symposium"`。推薦理由を表示する場合は確認した推薦も渡す | 同時刻の候補を比較し、枠の確保と全演題の一括登録を個別に操作 |
| ポスターの巡回 | 公式のポスター枠または演題種別。本人が訪問スタイルや優先度を設定 | 枠内の優先順・掲示番号順の切り替え、演題に紐づくメモ |
| 詳細なポスター評価 | 希望があるときに外部の評価JSONを `build --poster-review FILE` で指定 | 評価点・推薦理由・ランキングを表示し、訪問計画があれば巡回順も表示 |

初回は公式情報だけで始められます。対訳や評価を加えて再生成するときは、同じ学会ID・演題IDと、その学会の外部入力を使います。[作成手順](docs/WORKFLOW.md)・[入力仕様](docs/DATA_FORMAT.md)

## アプリの機能

- 完成版のダッシュボードには、参加目的の記入欄、目標の進捗、予習・聴講予定・聴講済み・注目・メモの集計（本人の状態のみ）、次の聴講予定、メモ内の【要フォロー】【疑問】【Q&A】【アイデア】の一覧、この端末の最終JSON書き出し時刻。
- 全演題・全著者検索、開始／終了時刻、セッション／枠フィルター、要旨の折りたたみ（一覧・予習カードからも開ける）、PDF該当ページへのリンク。
- 日付は各日または「全日程」。口頭／ポスターの種別、並び順（時間順・演題番号の自然順・優先度順）。再読み込みで直前の画面・絞り込み・開いていた演題に戻る。
- AIおすすめを独立表示・フィルター。AIの予定案は明示採用し、手動解除済みの予定は復活させない。
- 「注目」「聴講予定」「聴講済み」「見送り」と優先度。聴講予定では会場移動と時間の重複を表示（同じポスター枠のポスター同士は重複扱いしない）。`schedule.flexibleBlocks` のAIポスター優先順位案から聴講予定へ追加できる。
- 1つのメモ内を【目的】【結果・議論】などの見出しでタグ分け（`#目的` などの略記は保存時に変換、空の見出しは省略）。タグ挿入ボタン、編集できるテンプレートとタグ一覧（設定タブ）、Ctrl/⌘+Enterで保存、削除確認、長文表示、日付なしも選べる自由メモ。
- 交流の準備：AIの交流候補に加え、本人が候補を追加・編集・削除（AI候補は上書き表示・非表示にでき、元に戻せる）。
- 注目ポイント・質問案・開始終了時刻の編集。編集後の時間順表示。
- 現在時刻・現在の発表一覧、会場と分類の絞り込み、同じセッションの一覧、会場図・日程表。
- AI文面の編集、ユーザー定義デフォルト、3分予習・発表後整理のコピー、ラフメモの差し込み。
- 常設バーからMarkdown出力。JSONによる受け渡し、PCの任意フォルダへの保存・読み込み。手動JSONのファイル名はミリ秒付きUTC時刻で、ファイル内の exportedAt と一致します。
- 選択（注目・聴講予定・聴講済み・見送り・予習状況・優先度）だけを `CN2:` で始まる短いコードとQRコード（英数字モード）にして別の端末へ移せる。取り込む前に変わる内容を一覧し、新しい操作を優先してマージする。メモ本文などはJSONで受け渡す。
- 聴講予定で、自分の予定（懇親会・待ち合わせ等）と到着・出発を登録でき、聴講予定との重複や参加期間外に印が付く。ポスターは枠ごとに掲示番号順の巡回リスト（「見た」で聴講済み）。印刷用の予定表。
- 演題を開くと、同じ著者の発表と、題名・要旨の語の重なりから推定した内容の近い演題を表示（ブラウザ内で計算、AI・通信なし）。
- トピックマップがあれば「トピック」画面で、トピックごとの演題数と自分の注目・聴講予定・聴講済み・メモの数を一覧し、トピックで絞り込める。
- AIにあとから選んでもらった追加候補（JSON）を、作り直さずに取り込んで「追加の候補」として一覧できる（自分の注目・聴講予定とは別）。
- ブラウザ内に保存できない、再読み込みで保存が消えた、アプリ経由（`content://`）で開いた、のいずれかを検知すると警告する。最初の変更時に消去されにくい保存をブラウザへ依頼する。
- 原本照合が未完了の演題は各カードに小さな「原本未照合」の印（時刻照合済みなら併記、照合メモはツールチップ）。
- コピーは安全なコンテキストでは Clipboard API、使えない環境（スマホの受け渡しコピー等）では選択コピー、それも失敗したら手動コピー用の欄を表示。
- 同期時のラベル解除履歴、別学会のJSONの誤取り込み防止、同時編集メモの保持。

PCのフォルダ連携は対応するChrome／Edgeで権限の許可が必要です。ページを開き直すたびに再接続が必要で、未接続のときは下の帯とダッシュボードに「再接続」が出ます。iPhone／iPadはOneDriveを「ファイル」アプリで有効にしてJSONを手動で受け渡します。OneDriveのログインだけでHTMLに自動保存権限は付与されません。ローカルHTMLの表示・ファイル共有・PDFページ移動はOS／ブラウザ依存です。

## 公開前の確認

```sh
npm test
npm run test:e2e   # 任意：実ブラウザのスマホ幅で確認（Playwrightとブラウザが必要。無ければスキップ）
python scripts/privacy_check.py
# 内容を確認してから必要なファイルだけステージ
python scripts/privacy_check.py --staged --denylist /path/outside/repo/private-phrases.txt
```

`.gitignore`、公開ファイル許可リスト、事前検査、コミットフック、CIで誤投入を減らします。検査は機密性や著作権の完全な保証ではありません。アップロードする**実際の差分**を読み、未公開情報・第三者の資料・個人情報を確認してください。[docs/PRIVACY.md](docs/PRIVACY.md)

フックを使う場合は `git config core.hooksPath .githooks` を実行します。GitHub API経由のコミットにも、同じ事前検査をローカルで実行してください。

## 文書

- [AI向け起点](CODEX_START_HERE.md) / [作業ルール](AGENTS.md)
- [運用方針の精査・衝突点と採用判断](docs/PROTOCOL_REVIEW.md)
- [標準プロンプト](prompts/01_parse_pdf.md) / [JSON契約](schemas/conference.schema.json)
- [作成工程と完成条件](docs/WORKFLOW.md)
- [データ形式](docs/DATA_FORMAT.md)
- [初回開発で得た知見](docs/CASE_STUDY.md)
- [プライバシーと公開範囲](docs/PRIVACY.md)
- [保存と端末間受け渡し](docs/SYNC.md)
- [検証方法・残る制約](docs/VALIDATION.md)

## ライセンス

共通コード・文書・架空サンプルの自作部分（デモ要旨集PDFの本文と図表を含む）は [MIT License](LICENSE) です。

デモ要旨集PDFには Windows 版 BIZ UDGothic（© 2017 Morisawa Inc.）を閲覧・印刷用に埋め込んでいます。埋め込みフォントにはフォント提供元の利用条件が適用されます。[BIZ UDGothic の情報](https://learn.microsoft.com/ja-jp/typography/font-list/biz-udgothic) · [Windowsフォントの埋め込みと再配布](https://learn.microsoft.com/en-us/typography/fonts/font-faq#document-embedding)

実際の学会資料や個人用に生成したHTML・メモ・JSONは、このリポジトリの配布対象外です。実際の学会資料の利用・再配布は、各学会の規定に従ってください。

## 自動化と対話の境界

標準手順は、公式情報の抽出→全体の俯瞰→関心確認→推薦と候補確認→予定案と確定→HTMLです。Phase 1でHTMLを作りません。ユーザーの確認なしにAIが予定を確定しません。確認前に必要ならユーザーの明示したプレビューとして `compose --preview` を使います。HTMLへの内蔵は配布の都合で、公式・AIの作成元JSONは独立したまま残します。

旧 `build --data normalized.json` は互換用で5段階の確認を保証しません。同期の単位は引き続き設定フィールドとメモ操作です。演題ごとの単一updated_atへの簡略化はしません。
