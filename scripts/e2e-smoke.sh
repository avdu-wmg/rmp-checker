#!/usr/bin/env bash
# End-to-end smoke test against the local Compose stack (never production).
#
# Creates a throwaway admin with a fixed TOTP secret, logs in through the
# real login + 2FA forms, uploads a generated spreadsheet, pairs a fake agent,
# submits facts for every row and checks the result workbook and the live
# Mercure stream.
#
#   HTTP_PORT=18080 docker compose up -d --wait
#   B=http://localhost:18080 scripts/e2e-smoke.sh
#
# Against a cluster, point the helpers at the pods instead of Compose:
#   RUN_PHP="kubectl exec -i deploy/rmp-checker --" \
#   RUN_PSQL="kubectl exec -i deploy/postgres -- psql -U app -d app" \
#   B=http://localhost:18081 scripts/e2e-smoke.sh
#
# Requires: curl, php with server/vendor installed (composer install).
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
B=${B:-http://localhost:8080}
EMAIL=${E2E_EMAIL:-e2e-admin@example.test}
PASS=${E2E_PASSWORD:-e2e-only-password-123}
SECRET=JBSWY3DPEHPK3PXP
C="docker compose -f $ROOT/compose.yaml"
RUN_PHP=${RUN_PHP:-$C exec -T php}
RUN_PSQL=${RUN_PSQL:-$C exec -T database psql -U app -d app}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"

fail() { echo "FAIL: $*" >&2; exit 1; }
totp() { $RUN_PHP php -r "require 'vendor/autoload.php'; echo OTPHP\\TOTP::createFromSecret('$SECRET')->now();"; }
H="Origin: $B"

echo "== account"
printf '%s\n' "$PASS" | $RUN_PHP bin/console app:user:create-admin "$EMAIL" "E2E" >/dev/null 2>&1 || true
$RUN_PSQL -q -c "UPDATE app_user SET totp_secret='$SECRET' WHERE email='$EMAIL'" >/dev/null

echo "== login"
curl -s -c jar -b jar -o /dev/null "$B/login"
curl -s -c jar -b jar -H "$H" -o /dev/null -d "_username=$EMAIL&_password=$PASS&_csrf_token=csrf-token" "$B/login"
t2=$(curl -s -c jar -b jar "$B/2fa" | grep -o 'name="_csrf_token" value="[^"]*"' | sed 's/.*value="//;s/"//')
curl -s -c jar -b jar -H "$H" -o /dev/null -d "_auth_code=$(totp)&_csrf_token=$t2" "$B/2fa_check"
[ "$(curl -s -b jar -o /dev/null -w '%{http_code}' "$B/")" = 200 ] || fail "dashboard not reachable after login"

echo "== upload"
php -r "require '$ROOT/server/vendor/autoload.php'; copy(App\\Tests\\Support\\XlsxFactory::typical(), 'input.xlsx');"
loc=$(curl -s -c jar -b jar -H "$H" -o /dev/null -w '%{redirect_url}' \
  -F "upload_job[file]=@input.xlsx" -F "upload_job[startRow]=3" -F "upload_job[_token]=csrf-token" "$B/jobs/new")
J=${loc##*/}
[ -n "$J" ] || fail "upload did not redirect to a job"
wait_for() { for _ in $(seq 90); do curl -s -b jar "$B/jobs/$J" | grep -q "status-$1" && return 0; sleep 1; done; fail "job never reached '$1'"; }
wait_for queued

echo "== live stream"
src=$(curl -s -c jar -b jar "$B/jobs/$J" | grep -o '<turbo-mercure-stream-source src="[^"]*"' | sed 's/.*src="//;s/"$//;s/&amp;/\&/g')
[ -n "$src" ] || fail "job page has no stream source"
(curl -s -N -m 20 -b jar "$src" -o sse.txt &)
sleep 1

echo "== agent"
pt=$(curl -s -b jar "$B/agents" | grep -o 'name="_token" value="[^"]*"' | head -1 | sed 's/.*value="//;s/"//')
code=$(curl -s -c jar -b jar -H "$H" -d "_token=$pt" "$B/agents/pair" | grep -o 'class="pair-code">[^<]*' | sed 's/.*>//')
A=(-s -H "Content-Type: application/json" -H "X-Agent-Version: 5.0.0")
T=$(curl "${A[@]}" -d "{\"code\":\"$code\",\"deviceName\":\"e2e\"}" "$B/api/agent/pair" | php -r 'echo json_decode(stream_get_contents(STDIN), true)["token"] ?? "";')
[ -n "$T" ] || fail "pairing failed"
A+=(-H "Authorization: Bearer $T")
facts='{"facts":{"evg":{"status":"ok","exactMatchFound":false},"missingRegister":{"status":"ok","recordFound":true,"questionnaireFound":true},"dndekc":{"status":"ok","candidates":[{"cardNumber":"АЦК-7","erdr":"12024000000000001","hasMatch":true,"iconCard":true}]}}}'
rows=0
while task=$(curl "${A[@]}" -X POST "$B/api/agent/claim"); [ -n "$task" ]; do
  id=$(echo "$task" | php -r 'echo json_decode(stream_get_contents(STDIN), true)["taskId"];')
  [ "$(curl "${A[@]}" -o /dev/null -w '%{http_code}' -X POST "$B/api/agent/tasks/$id/heartbeat")" = 200 ] || fail "heartbeat"
  [ "$(curl "${A[@]}" -o /dev/null -w '%{http_code}' -d "$facts" "$B/api/agent/tasks/$id/result")" = 200 ] || fail "result"
  rows=$((rows + 1))
done
echo "processed rows: $rows"

echo "== result"
[ "$rows" -gt 0 ] || fail "agent received no rows"
wait_for completed
[ "$(curl -s -b jar -o result.xlsx -w '%{http_code}' "$B/jobs/$J/download")" = 200 ] || fail "download"
php -r "require '$ROOT/server/vendor/autoload.php'; \$b = App\\Spreadsheet\\Workbook::open('result.xlsx');
  foreach (['Q1' => 'Анкета ЄВГ', 'Q3' => 'Так', 'R3' => 'АЦК-7', 'T3' => 'Так', 'N3' => 'Анкета знайдена в РЗ'] as \$c => \$v) {
    if (\$b->getText(\$c) !== \$v) { fwrite(STDERR, \"FAIL: \$c = '\".\$b->getText(\$c).\"', expected '\$v'\n\"); exit(1); }
  }"

sleep 1
events=$(grep -c 'turbo-stream' sse.txt || true)
[ "$events" -gt 0 ] || fail "no live updates received"
echo "live updates received: $events"
echo "OK"
