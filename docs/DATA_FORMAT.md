# データ契約と互換入力 v1

公式入力のサンプルは `examples/synthetic/official.json`。JSON Schemaは `schemas/`、型の検査は `contracts.py`、参照・時刻等は `validate.py` と `pipeline.py` が担当します。contracts.pyは同梱Schemaで使用するキーワードに限定した検査器で、汎用JSON Schemaライブラリではありません。未対応キーワードはエラーにします。

|場所|必須・用途|
|---|---|
|schemaVersion|整数1|
|dataClass|実資料は `private`、公開可能な全件架空サンプルだけ `synthetic`|
|conference.id|学会ごとに異なる安定ID。ASCIIの英数字・ハイフン・ドット・アンダースコア|
|conference.name / timezone / dates|名称、IANA timezone、ISO日付の配列|
|conference.pdfFilename / pdfPages|生成HTMLの隣に置くPDFのファイル名と物理ページ数|
|conference.sourceSha256|実資料ではprepareのmanifestからコピー。別PDFを誤って使わないための照合値|
|conference.expectedTalkCount|把握した総件数。演題IDの重複除去後、休憩・中止を含めた格納レコード数|
|user_interest.profile / goals|個人の関心と学会での目標。公式JSONには入れない|
|rooms|id、表示label、対応するassetのmapId（任意）|
|sessions|id、title、date、roomId、start、end、source.pdfPage|
|talks|id、sessionId、title、date、roomId、start、end、kind、authors、abstract、source|
|talks[].authors|全著者の配列。name、affiliation、presenting（発表者と確認できた場合だけtrue）|
|talks[].kind|talk / lunch / break / cancelled|
|talks[].source|pdfPage、printedPage（任意）、programPdfPage（任意）、status|
|source.status|verified / needs_review / inferred。verifiedは原本確認済みであること|
|recommendations.items[].focus / question / tier|AIの注目ポイント、質問案、S/A/B/Cの提案。公式JSONには入れない|
|recommendations.items[]|presentationId、recommended、score（任意0〜1）、理由direct/method/career|
|assets|id、kind（map / timetable）、label、source.pdfPage|

時刻は `HH:MM`。同じ日付内で終了は開始より後とします。日を跨ぐ発表は現状のモデルでは非対応で、日付を跨がない枠へ分割して、その事実を記録してください。`end` が不明なら空文字で `needs_review` とし、厳密ビルドは止まります。確認付き暫定版は `--allow-unverified` を明示して生成できます。

著者・要旨・会場名にHTMLを渡さないでください。文字列は画面でエスケープします。データ内の `</script>` もビルド時に安全な文字列へ変換します。画像は外部URLではなく、ローカルPDFから `--render-assets` でPNGを内蔵します。PDFファイル名に絶対パスやURLは使えません。

## 保存JSONとの区別

正規化JSONはアプリの資料です。メモや編集履歴を保存するJSONは別形式 `conference-navigator-state` です。異なる `conference.id` の保存JSONは取り込めません。元の学会専用アプリのJSONとは形式が異なるため、そのまま移行はできません。必要になった場合は、個人作業先で形式を確認してローカル変換し、架空データのテストだけを共通コードへ追加します。

## 分離する入力と依存関係

|ファイル|kind / 内容|依存digest|
|---|---|---|
|conference.json|公式情報。schemaVersion=1、dataClass。関心・推薦・ユーザー状態は禁止|PDFのsourceSha256|
|topic_map.json|topicMap。topicsに分野と演題ID一覧|conferenceDigest|
|user_interest.json|interest。profile、goals、keywords、mustAttend、任意のfixedCommitmentsとallowPartialAttendance、confirmedと確認メモ|conferenceDigest|
|recommendations.json|recommendations。itemsの理由・提案、reviewedと確認メモ|conferenceDigest、interestDigest|
|schedule.json|schedule。talkまたはfixedのitems、方向別travelTimesとbasis、alternatives、confirmedと確認メモ|conferenceDigest、interestDigest、recommendationsDigest|
|user_state.json|実行時の設定レジスターとメモ操作履歴|conferenceIdで分離。composeには入力しない|

AI各入力のschemaVersionは1。kind・dataClass・conferenceId・conferenceDigestを必須とします。確認済みを示すbooleanはユーザーの返答を反映するもので、型検査だけで同意の真偽までは保証できません。入力が変われば `fingerprint` を再計算します。生成日時だけで新旧や互換性を判断しません。

提供された方針の `presentation_id` はここでは `presentationId`、公式の演題主キーは `talks[].id` と表記します。`schema_version` は `schemaVersion` に統一。学会を跨いで同じIDがあっても `conference.id` で区別します。印刷ページをPDFページとして流用しません。

`compose` は入力を変更せず、配布用bundle.jsonのanalysisにAI各層をまとめます。データのマスターは元の各JSONです。HTMLはビルドした読み取り用スナップショットを持ちます。再解析・再推薦後も `conference.id` と演題IDが同じなら、保存済みユーザー状態が優先します。

## 旧入力の互換

既存のexamples/synthetic/conference.jsonは単一入力版の回帰テスト用です。focus、question、tier、recommendation、profile等を混在させた旧形式は、直接buildする場合だけ互換として残します。新規学会の公式入力へこれらを混ぜるとcomposeが拒否します。旧AI推薦を新しいユーザースターに自動変換しませんが、保存済みのスター・解除履歴は消しません。
