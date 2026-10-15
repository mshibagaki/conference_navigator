# 正規化データ v1

完全なサンプルは `examples/synthetic/conference.json`、検査の正本は `conference_navigator/validate.py` です。JSON Schemaだけでは表しにくい参照整合・日付・時間枠をPythonで検査します。

|場所|必須・用途|
|---|---|
|schemaVersion|整数1|
|dataClass|実資料は `private`、公開可能な全件架空サンプルだけ `synthetic`|
|conference.id|学会ごとに異なる安定ID。ASCIIの英数字・ハイフン・ドット・アンダースコア|
|conference.name / timezone / dates|名称、IANA timezone、ISO日付の配列|
|conference.pdfFilename / pdfPages|生成HTMLの隣に置くPDFのファイル名と物理ページ数|
|conference.sourceSha256|実資料ではprepareのmanifestからコピー。別PDFを誤って使わないための照合値|
|conference.expectedTalkCount|把握した総件数。演題IDの重複除去後、休憩・中止を含めた格納レコード数|
|conference.profile / goals|個人の関心と学会での目標。実際の値は個人作業先にだけ保存|
|rooms|id、表示label、対応するassetのmapId（任意）|
|sessions|id、title、date、roomId、start、end、source.pdfPage|
|talks|id、sessionId、title、date、roomId、start、end、kind、authors、abstract、source|
|talks[].authors|全著者の配列。name、affiliation、presenting（発表者と確認できた場合だけtrue）|
|talks[].kind|talk / lunch / break / cancelled|
|talks[].source|pdfPage、printedPage（任意）、programPdfPage（任意）、status|
|source.status|verified / needs_review / inferred。verifiedは原本確認済みであること|
|talks[].focus / question / tier|注目ポイント、質問案、S/A/B/Cの優先度|
|talks[].recommendation|attention / planned、任意のscores（各整数0〜5）|
|assets|id、kind（map / timetable）、label、source.pdfPage|

時刻は `HH:MM`。同じ日付内で終了は開始より後とします。日を跨ぐ発表は現状のモデルでは非対応で、日付を跨がない枠へ分割して、その事実を記録してください。`end` が不明なら空文字で `needs_review` とし、厳密ビルドは止まります。確認付き暫定版は `--allow-unverified` を明示して生成できます。

著者・要旨・会場名にHTMLを渡さないでください。文字列は画面でエスケープします。データ内の `</script>` もビルド時に安全な文字列へ変換します。画像は外部URLではなく、ローカルPDFから `--render-assets` でPNGを内蔵します。PDFファイル名に絶対パスやURLは使えません。

## 保存JSONとの区別

正規化JSONはアプリの資料です。メモや編集履歴を保存するJSONは別形式 `conference-navigator-state` です。異なる `conference.id` の保存JSONは取り込めません。元の学会専用アプリのJSONとは形式が異なるため、そのまま移行はできません。必要になった場合は、個人作業先で形式を確認してローカル変換し、架空データのテストだけを共通コードへ追加します。
