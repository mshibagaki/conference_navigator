# Conference Navigator

要旨集PDFから、個人用・オフラインの学会ナビと聴講ノートを作るためのテンプレートです。

**リポジトリには共通コード、架空サンプル、作成手順だけを置きます。** 実際のPDF・要旨・著者一覧・研究関心・個人メモ・生成HTMLは、リポジトリ外の個人作業フォルダに保存します。非公開リポジトリでも、この分離を保ちます。

## 次の学会で使う

Codex等の作業環境に、このリポジトリと要旨集PDFを渡し、次のように依頼してください。

> CODEX_START_HERE.md と AGENTS.md に従い、このPDFから個人用アプリを完成させてください。PDF・抽出情報・個人設定・生成物はリポジトリ外に保存してください。不明な内容は推測で埋めず、確認箇所と出典を残してください。関心分野をまだ伝えていなければ、まず全体像と候補を示してください。

推奨の操作は [CODEX_START_HERE.md](CODEX_START_HERE.md)、詳細な工程は [docs/WORKFLOW.md](docs/WORKFLOW.md) にあります。APIキーやサーバーは不要です。PDFの意味の読み取り・正規化・おすすめの作成は、リポジトリを参照するAIが行います。CLIだけで任意レイアウトのPDFを完全自動で解析する仕組みではありません。

## ローカルでの最短実行

Python 3.11以上、Node.js 20以上。PDFの抽出・画像化にはPopplerの `pdfinfo`、`pdftotext`、`pdftoppm` が必要です。アプリ自体には外部ライブラリ・通信・インストール作業はありません。

```sh
# リポジトリのルートで実行。作業先は必ずリポジトリ外にします。
python -m conference_navigator prepare --pdf /path/to/abstracts.pdf --workspace /path/to/private-conference

# AIが作業先に normalized.json を作成した後
python -m conference_navigator validate --data /path/to/private-conference/normalized.json
python -m conference_navigator build --data /path/to/private-conference/normalized.json --pdf /path/to/private-conference/sources/abstracts.pdf --output /path/to/private-conference/app/index.html --render-assets
```

Windowsでは `/path/to/...` を実際のパスに置き換え、空白があれば引用符で囲みます。`python` が使えなければ `py -3` を使えます。ビルド時の保存先もリポジトリ内は拒否します。生成された `index.html` を開き、隣のPDFをそのまま残してください。

## サンプルを見る

```sh
python -m conference_navigator build --data examples/synthetic/conference.json --output /tmp/conference-demo/index.html
```

サンプルは全件架空で、実在の学会・人物・研究結果を含みません。サンプルPDFは同梱していません。生成したHTMLでメモやフィルター等を試せます。

## アプリの機能

- 全演題・全著者検索、開始／終了時刻、セッション／枠フィルター、要旨の折りたたみ、PDF該当ページへのリンク。
- 「注目」「聴講予定」「聴講済み」「見送り」と優先度。聴講予定では会場移動と時間の重複を表示。
- タグなし／タグ付きメモ、目的・手法・結果・議論・Q&A、編集時のタグ変更、削除確認、長文表示、自由メモ。
- 注目ポイント・質問案・開始終了時刻の編集。編集後の時間順表示。
- 現在時刻・現在の発表一覧、会場と分類の絞り込み、同じセッションの一覧、会場図・日程表。
- AI文面の編集、ユーザー定義デフォルト、3分予習・発表後整理のコピー、ラフメモの差し込み。
- 常設バーからMarkdown出力。JSONによる受け渡し、PCの任意フォルダへの保存・読み込み。
- 同期時のラベル解除履歴、別学会のJSONの誤取り込み防止、同時編集メモの保持。

PCのフォルダ連携は対応するChrome／Edgeで権限の許可が必要です。iPhone／iPadはOneDriveを「ファイル」アプリで有効にしてJSONを手動で受け渡します。OneDriveのログインだけでHTMLに自動保存権限は付与されません。ローカルHTMLの表示・ファイル共有・PDFページ移動はOS／ブラウザ依存です。

## 公開前の確認

```sh
npm test
python scripts/privacy_check.py
# 内容を確認してから必要なファイルだけステージ
python scripts/privacy_check.py --staged --denylist /path/outside/repo/private-phrases.txt
```

`.gitignore`、公開ファイル許可リスト、事前検査、コミットフック、CIで誤投入を減らします。検査は機密性や著作権の完全な保証ではありません。アップロードする**実際の差分**を読み、未公開情報・第三者の資料・個人情報を確認してください。[docs/PRIVACY.md](docs/PRIVACY.md)

フックを使う場合は `git config core.hooksPath .githooks` を実行します。GitHub API経由のコミットにも、同じ事前検査をローカルで実行してください。

## 文書

- [AI向け起点](CODEX_START_HERE.md) / [作業ルール](AGENTS.md)
- [作成工程と完成条件](docs/WORKFLOW.md)
- [データ形式](docs/DATA_FORMAT.md)
- [初回開発で得た知見](docs/CASE_STUDY.md)
- [プライバシーと公開範囲](docs/PRIVACY.md)
- [保存と端末間受け渡し](docs/SYNC.md)
- [検証方法・残る制約](docs/VALIDATION.md)

この段階ではリポジトリの利用ライセンスを設定していません。外部へ再配布する場合はコードのライセンスと、学会資料の利用条件を別々に確認してください。
