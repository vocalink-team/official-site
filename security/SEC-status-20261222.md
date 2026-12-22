# SEC-01〜SEC-06 再確認（2026-12-22 JST）

2026-11-11監査の指摘について、2026-12-22時点の本番の状態を**読み取りのみ**で確認した記録。
設定・関数・データは変更していない。判定は「確認できた事実」と「確認できなかったこと」を分けて書く。
CLAUDE.mdに従い、本番での再検証の証拠がそろうまで、各項目を「解決」とはしない。

確認方法：Supabase管理API（Edge Functionの稼働版ソース・設定、DBの権限とポリシー、Security Advisor）、
リポジトリと [Draft PR #9](https://github.com/vocalink-team/official-site/pull/9)（ブランチ `security/sec-20261111-super-admin-protection`、最終 c983768）の記録。
この作業環境からは `www.vocalink-team.com` に接続できないため、HTTPの応答は確認していない。

## 一覧

| 項目 | 内容 | 本番の状態（今回確認） | 残っている確認 |
|---|---|---|---|
| SEC-01 | 招待APIのSuper Admin保護 | `team-member-invite` v8、JWT検証有効。SEC-01のガード（既存Super Adminを変更できるのはSuper Adminのみ）が稼働版ソースにある | 本番での認証付きの拒否確認（記録は隔離環境の6件のみ） |
| SEC-02 | 監査イベントAPIの権限確認 | `admin-security-test-v4` v8、JWT検証有効。現在の有効メンバーの権限で判定するガードが稼働版ソースにある | 同上 |
| SEC-03 | Discord通知APIの権限確認 | `security-alert-discord` / `-v2` とも v5、JWT検証有効。共通の権限判定（`_shared/security-admin.ts`）が稼働版ソースにある。呼び出し元のDB関数2件に接続されたトリガーは0件 | 本番Discordへの通知到達（未実施） |
| SEC-04 | 制作依頼受付 | `service_requests` へのanon・authenticatedのINSERT権限なし。旧INSERTポリシーなし（残るのは管理者のSELECT・UPDATE・DELETE）。受付RPC `submit_service_request` と `submit-service-request` v1が稼働し、稼働版ソースはリポジトリと一致 | なし（2026-11-12に本番でHTTP 201・直接POSTのHTTP 401を確認した記録あり） |
| SEC-05 | HTTPレスポンスヘッダー | **未確認**。2026-11-12時点の記録では、Cloudflareゾーンは Pending、ヘッダールールは無効、ネームサーバーはムームードメインのまま | ネームサーバー切り替えの有無、公開HTTPSの5ヘッダー、iframe拒否 |
| SEC-06 | 漏えい済みパスワード保護 | 2026-11-11の決定で対象外。Security Advisorは引き続き `auth_leaked_password_protection` WARN（Freeプランでは利用不可） | プラン変更時に再開 |

## 今回新たに分かったこと

1. **旧版の管理用APIが残っている**
   - 対象：`admin-security-test`、`admin-security-test-v2`、`admin-security-test-v3`、`security-simulation` が ACTIVE のまま。
   - 問題：SEC-02で直した古い判定方法（Authのメタデータ `app_metadata.role`）を使っている。
   - 影響が小さい理由：書き込みは呼び出したユーザーの権限で行われ、DB側のポリシー（`security_events_admin_insert`）が現在の管理者判定 `private.is_vocalink_admin()` と `simulation=true` を要求する。そのため、権限のない人が書き込むことはできない。サイトのページからも呼ばれていない。
   - 提案：不要なら削除する（削除は承認事項のため未実施）。
   - **対応済み（2026-12-22）**：代表者がダッシュボードから削除。事前確認：直近24時間の呼び出し0件、DB関数・リポジトリ（official-site）からの参照なし。削除後のEdge Function一覧に存在しないことを確認した（下記2の `notify-team-application` も同時に削除）。
2. **`notify-team-application`（v9）も同じ古い判定を使っている**
   - 状況：サイトからは呼ばれておらず、通知先のSecretが未設定なら何も送らない。
   - 提案：削除するか、現在の判定に置き換えるかを判断する。
   - **対応済み（2026-12-22）**：削除済み。応募の通知は `submit-team-application-secure` 自身が行う（個人情報なし）。
3. **Security Advisorに今回追加したプレビュー用の関数が表示される**
   - 内容：`check_maintenance_preview` が「匿名で実行できるSECURITY DEFINER関数」としてWARNになっている。
   - 評価：意図した設計で、受け取ったハッシュが有効かどうかを true / false で返すだけ。テーブルの中身は返さない。
4. **INFO（RLS有効・ポリシーなし）が3件ある**
   - `recruit_submission_limits` と `service_request_submission_limits`：送信回数の制限用で、SECURITY DEFINERのRPCからのみ使う想定。
   - `private.vl0006_auth_recreation_20261112`：APIで公開されない `private` スキーマにある。
   - いずれもポリシーがないため、直接アクセスは拒否される。
5. **Draft PR #9が未マージのまま残っている**
   - 内容：SEC-01〜05の検証ワークフロー・テスト・記録を含む。本番の関数はPR #9のブランチと同じガードで個別に反映済み。
   - 提案：PR #9のテストと記録を取り込むか、閉じるかを判断する。

## SEC-05を確認する方法

この環境からは確認できないため、PCのターミナルで次を実行する。

```bash
curl -sI https://www.vocalink-team.com/ | grep -iE 'content-security-policy|x-frame-options|x-content-type-options|strict-transport-security|referrer-policy|server'
```

5種類のヘッダーが出れば、Cloudflare経由の配信とヘッダールールが有効。何も出なければ、まだGitHub Pagesから直接配信されている（SEC-05は未対応）。

## 判定

- SEC-04：本番での受付と拒否の確認記録があり、今回の権限確認とも一致する。
- SEC-01〜03：修正が本番で稼働していることは確認した。本番での認証付き再検証と、Discordへの通知到達が残っている。
- SEC-05：未確認。
- SEC-06：対象外。

どの項目を「解決」とするかは代表者が判断する。

## 追記（2026-12-22）

- 旧版の申込API `submit-team-application` と `submit-team-application-v2` も残っているが、どちらも認証なしで呼べる代わりに、常に `410 endpoint_retired` を返すだけの停止済みの実装で、DBに触れない。リスクはないため残している（不要なら削除してよい）。
- 別システム（社員ポータル、Discordチケットbot）から削除した関数を呼んでいないかは、この作業では確認していない。
