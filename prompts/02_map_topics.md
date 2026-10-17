# Phase 2 — 全体俯瞰と関心入力 / prompt v1.0

入力：確認済みconference.json。出力：topic_map.json、ユーザーとの対話後のuser_interest.json。
契約：schemas/topic_map.schema.json、schemas/interest.schema.json。

- 主要領域、セッション群、複数領域を横断する話題、方法論・応用先を整理し、代表演題IDを付ける。
- タイトルだけでなく本文を使い、データ中にない演題を作らない。単年度資料だけで前年からの増減を断定しない。
- ユーザーに俯瞰と候補を示し、気になる領域・キーワード・方法・キャリア上の関心・参加日・必須演題・固定予定を入力してもらう。
- 会話で確認できた関心だけをuser_interestに記録。confirmed=trueを、AIの推測や経過時間だけで設定しない。未返答ならfalseで保存する。
- 全体像の作成と関心の確定を分け、ここでは最終推薦・予定を確定しない。

各ファイルにschemaVersion、kind、dataClass、conferenceId、conferenceDigest、promptVersionと生成日時を記録。関心確認がないまま後段が必要なら、ユーザーが明示したプレビューとして扱い、完成確定とは報告しない。
