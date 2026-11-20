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

## 予習・交流の任意データ

`recommendations.preparationCards` に演題ID、短い `summary`、`listenFor`、適用範囲 `applicationLimit`、質問 `question`、キーワード `prerequisites`、重点予習の `deepDive` を渡せます。元の要旨は公式入力に残し、AI解説とは分けます。口頭・ポスターの分類は公式演題の `presentationType` を用います。`presentationType` が無い場合は、演題またはその枠（`sessions`）の `format: "poster"` もポスターとして扱い、ポスターが1件でもあれば残りを口頭とみなします。

`recommendations.networking` は `people`、任意の `introduction` と `note` を持ちます。各候補には安定した `id`、氏名・所属・根拠の演題ID、接点・話題・質問を記録します。懇親会等への出席は `attendanceStatus=unknown` を既定として扱い、発表予定から出席を推定しません。

予習の進捗はユーザー状態の `preparation:演題ID` に `unread / overview / deep` を保存します。未読への戻しも新しい操作として同期し、注目・聴講予定・聴講済みを変更しません。

個別時刻が非公表の演題には `source.timeScope=session_start_only` を指定します。予定の `fixed` 枠でそのセッション全体を持ち、任意の `presentationIds` に該当演題を列挙できます。各演題の個別時刻は推定せず、枠の時間を明示します。

`schedule.flexibleBlocks` はポスター等の自由時間、`supplementaryEvents` は終了や移動が未確認の参加予定を補足表示します。これらは `items` の時間重複・移動検証の対象外です。その制約を `note` へ記録し、予定全体を検証済みと報告しないでください。

## 端末内の表示状態と追加の保存キー

次の値はユーザー状態（`conference-navigator-state` v1）の既存レジスター種別を使って保存し、新しい種別を増やしません。旧版のHTMLでも同じJSONを取り込めます（旧版は未対応のキーを無視します）。

|キー|内容|
|---|---|
|`goal:purpose`|ダッシュボードの参加目的（文字列）|
|`prompt:noteTemplate`|メモ欄の「テンプレート」で挿入する見出し|
|`prompt:noteTags`|タグボタンの一覧（1行1タグ。空なら既定）|
|`prompt:contact.<id>`|交流候補の本人編集。JSON文字列。AI候補のIDなら上書き、`{"deleted":true}` で非表示、空文字で元のAI候補に戻す。`u-` で始まるIDは本人が追加した候補|
|`prompt:event.<id>`|自分の予定（懇親会・待ち合わせ・移動など）。JSON文字列 `{title,date,start,end,place,note,contactId}`。削除は `{"deleted":true}`|
|`prompt:trip`|到着・出発。JSON文字列 `{arriveDate,arriveTime,departDate,departTime}`（空欄は制限なし）。範囲外の聴講予定・自分の予定に印を付ける|
|`prompt:picks.<id>`|あとから取り込んだAIの追加候補。JSON文字列 `{title,items:[{id,reason,tier}],importedAt}`。空文字で削除。本人の注目・聴講予定には変換しない|

交流候補は人ごとに最後の書き込みが優先されます（メモのような両版保持はしません）。将来専用の種別を設ける場合は保存形式のバージョンを上げて扱ってください。

次の値は端末ごとの表示上の便宜で、ユーザー状態・同期・書き出しJSONには含めません：`localStorage['cn.ui.<学会ID>']`（表示中の画面・絞り込み・並び順・開いていた演題・スクロール位置。URLの `#` にも同じ内容を書く）、`localStorage['cn.lastExport.<学会ID>']`（この端末で最後にJSONを書き出した時刻）。

### 追加候補の取り込み形式

AI連携の「追加の候補を取り込む」に貼るJSONです。アプリの「依頼文をコピー」で同じ形式を指示できます。この学会の `conferenceId` 以外は拒否し、存在しない演題番号は除外します（最大500件、理由は600字まで）。

```json
{"format":"conference-navigator-picks","conferenceId":"<学会ID>","title":"追加候補（観点）","items":[{"presentationId":"<演題番号>","reason":"<要旨に基づく理由>","tier":"A"}]}
```

`build` は埋め込みデータに `build.builtAt`（分単位・タイムゾーン付きの生成時刻）を追加します。入力JSONには書き戻しません。

## 旧入力の互換

既存のexamples/synthetic/conference.jsonは単一入力版の回帰テスト用です。focus、question、tier、recommendation、profile等を混在させた旧形式は、直接buildする場合だけ互換として残します。新規学会の公式入力へこれらを混ぜるとcomposeが拒否します。旧AI推薦を新しいユーザースターに自動変換しませんが、保存済みのスター・解除履歴は消しません。
