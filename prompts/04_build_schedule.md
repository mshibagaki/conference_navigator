# Phase 4 — 実行可能性を確認した予定案 / prompt v1.0

入力：conference.json、user_interest.json、recommendations.json、ユーザーの固定予定、移動時間の根拠。
出力：schedule.json。schemas/schedule.schema.jsonに準拠。

1. mustAttendと固定予定を優先。重複する必須条件があれば、黙って一方を落とさずユーザーへ示す。
2. 開始終了、会場移動、休憩・昼食・展示・交流、途中入退室の可否を考慮し、理由を添えて案を作る。
3. 移動時間には方向別のminutesとbasisを残す。原本から分からない場合、実測・ユーザー推定などの根拠を確認する。根拠なしにゼロ分と置かない。
4. 同等候補が重なる場合はalternativesへ保存。最適解が保証されない場合は「条件に基づく案」と説明する。
5. ユーザーが案を承認した場合のみconfirmed=trueとし、確認内容を記録する。AIが自分で同意を作らない。
6. conferenceDigest、interestDigest、recommendationsDigestを各入力のfingerprintから記録する。
7. composeで参照・重複・必須条件・移動時間を検査。検査が失敗したら入力を見直す。--previewはユーザーが明示した場合だけ。

Phase 5で検査済みbundleをHTMLへ生成。予定案はAIデータとして表示し、ユーザー状態へはアプリの明示採用操作で追加する。既存の解除やメモを上書きしない。
