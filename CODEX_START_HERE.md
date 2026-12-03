# 次の学会のアプリを完成させる

この文書は、要旨集PDFを受け取ったAIが作業を再現するための起点です。先に `AGENTS.md` を読みます。

初めて操作する利用者には、同梱の架空デモで検索・メモ、シンポジウム比較、ポスター選定を試す[チュートリアル](docs/TUTORIAL.md)を案内できます。利用者はAIに言葉で依頼し、HTMLを試してから変更を伝える想定です。完成したファイルの場所、最初の操作、未確認箇所を平易な言葉で示し、次に希望する機能を選べるようにしてください。

## 入力

必須：ローカルで参照できる要旨集PDF。別冊プログラム、会場図、タイムテーブルがあれば併用します。任意：研究関心、参加日、確定予定、学会での目標。提供されていない個人情報を過去の個人用アプリから勝手に転用しないでください。

作業先はリポジトリ外です。例として `/path/to/private-conference`、Windowsなら `C:\Users\...\Documents\private-conference`。OneDriveを使う場合も、共通コードのGitフォルダと個人用アプリのフォルダは分けます。

## 最初に試す範囲を選ぶ

新しい学会では、最初に「演題を検索してメモを取れるプレビューから試しますか？」と提案します。演題検索、分類、メモは共通アプリに備わっています。初回の作業は公式情報の準備と照合から始めます。推薦や予定まで依頼されている場合は下の確認手順へ進みます。

- **演題を探す**。公式情報を準備した後、プレビューの明示依頼があれば [公式情報だけで試す手順](docs/WORKFLOW.md#公式情報だけで試す) で作成します。「使い方ガイド」から検索、注目、メモ保存を1件ずつ試してもらいます。
- **関心に合う演題を選ぶ**。推薦を希望したら、トピックの全体像を示し、本人の関心を聞きます。手順3・4で候補と理由を一緒に確認します。
- **当日の予定を組む**。希望したら手順5以降で必須枠と移動を確認し、確定版を作ります。同じ学会ID・演題IDを引き継ぎます。

全ポスターの要旨を読み、全件採点や詳細な巡回ガイドを作る作業は初回の対象外です。利用者が明示的に希望した場合は [任意の全ポスター評価](docs/WORKFLOW.md#任意の全ポスター評価) へ進みます。

## 実行手順

1. `python -m conference_navigator prepare --pdf INPUT.pdf --workspace PRIVATE_DIR`
2. `prompts/01_parse_pdf.md` と `schemas/conference.schema.json` を使い `PRIVATE_DIR/conference.json` に公式情報だけを作る。dataClassはprivate、PDFページ数とsourceSha256はmanifestからコピー。ここでHTMLを作らない。
3. `prompts/02_map_topics.md` に従って `topic_map.json` と `user_interest.json` を準備。全体像を提示し、ユーザーの関心の入力・確認を待つ。
4. `prompts/03_select_presentations.md` に従い `recommendations.json` を作成・提示し、ユーザーに候補を調整・確認してもらう。
5. `prompts/04_build_schedule.md` に従い `schedule.json` を作成。必須演題、固定予定、移動時間と代替案を示し、ユーザーの確定を待つ。確認はAIが代行しない。
6. 依存する入力のdigestを `fingerprint --data FILE`（公式入力は `--official` も指定）で記録。次のコマンドで束ねる。

```sh
python -m conference_navigator compose --conference PRIVATE_DIR/conference.json --topic-map PRIVATE_DIR/topic_map.json --interest PRIVATE_DIR/user_interest.json --recommendations PRIVATE_DIR/recommendations.json --schedule PRIVATE_DIR/schedule.json --output PRIVATE_DIR/bundle.json
python -m conference_navigator build --data PRIVATE_DIR/bundle.json --pdf PRIVATE_DIR/sources/abstracts.pdf --output PRIVATE_DIR/app/index.html --render-assets --versioned-copy
```

7. 原本の先頭・途中・末尾の演題、枠境界、ランチョン、複数日・会場図を照合。共通コードは `npm test`、生成HTMLはメモ・分類・コピー・PDF・JSONを検証する。
8. 個人用HTML・原本PDF・未確定事項・保存方法を案内。共通コードを変更した場合だけ安全な差分をGitへ反映する。

確認が完了していない状態でHTMLが必要なら、ユーザーの明示的なプレビュー依頼に基づいて `compose --preview` を使う。返答がないことを許可・同意としない。低レベルの旧 `build --data` 単一入力は互換用で、5段階の確認を代替しない。

使う機能とデータ項目の対応は [READMEの機能表](README.md#学会に合わせて使う機能) を参照してください。更新時は、使用した対訳、公式枠の追補、任意のポスター評価JSONのパスと実際のビルドコマンドを学会の個人作業先に記録すると、次の更新でも同じ内容を再現できます。

## 完成条件

- 全演題（ランチョン、休憩・中止を区別）と全著者、日程・会場・セッション・要旨ページが揃っている。
- 文字や時刻を推測で確定していない。不明は明示し、厳密版では未確認がない。未確認を残す暫定版は `--allow-unverified` と報告を使う。
- 関心が得られた場合は注目理由と聴講案が反映され、予定の重複・会場移動を確認できる。
- 個人用HTMLは単独でもノート・内蔵要旨・図を利用でき、PDFリンクを利用する場合は原本PDFが隣にある。
- Markdown出力ボタンが常設バーにあり、別のバーに隠れていない。
- 実データ・個人データはアップロード候補に一切含まれていない。

## 再実行時

既存の作業フォルダに `prepare` し直さないでください。PDFが変わったら別の作業フォルダを作成し、source SHAを更新し、時刻とページを再照合します。同一学会のメモを継続する場合は `conference.id` と演題IDを維持。別学会では新しい `conference.id` を使います。
