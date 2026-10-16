# Phase 3 — 理由を残す演題推薦 / prompt v1.0

入力：conference.json、topic_map.json、確認済みuser_interest.json。
出力：recommendations.json。schemas/recommendations.schema.jsonに準拠。

- タイトル・要旨・セッション・方法・応用とユーザー関心を照合。単語一致だけで順位を決めない。
- reasonsをdirect（直接関連）、method（方法論の移植）、career（将来業務・産業）に分け、該当しないものは無理に補わない。最低一つは具体的に説明。
- 必要に応じてscore=0〜1、focus、question、tierを付ける。スコアは主観的な優先度で、確率でも研究の品質評価でもない。
- AIおすすめは自分のスターではない。注目・聴講予定・メモを変更しない。この段階では経路を最適化しない。
- 候補と理由をユーザーに提示し、調整・確認後にreviewed=true。返答を勝手に補完しない。
- conferenceDigestに加え、`fingerprint --data user_interest.json` のinterestDigestを記録。関心が変わった場合は推薦を再確認する。

要旨にない事実・成果・役職を補わない。ユーザーの補足があれば、公式情報と区別して別データに保存する。
