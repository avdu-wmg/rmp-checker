#!/usr/bin/env bash
# Deploys the chart into a throwaway minikube profile and runs the
# end-to-end smoke test against it.
#
#   docker compose build php          # builds rmp-checker-php:latest
#   deploy/test/minikube-smoke.sh     # PROFILE=rmp-checker by default
#   minikube delete -p rmp-checker    # clean up
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PROFILE=${PROFILE:-rmp-checker}
NS=${NS:-rmp-checker}
K="kubectl --context $PROFILE -n $NS"

minikube -p "$PROFILE" status >/dev/null 2>&1 || minikube start -p "$PROFILE" --driver=docker --cpus=4 --memory=6g
for image in rmp-checker-php:latest chrislusf/seaweedfs:4.59 postgres:17-alpine; do
  docker image inspect "$image" >/dev/null 2>&1 || docker pull -q "$image"
  minikube -p "$PROFILE" image load "$image"
done

kubectl --context "$PROFILE" create namespace "$NS" --dry-run=client -o yaml | kubectl --context "$PROFILE" apply -f -
$K apply -f "$ROOT/deploy/test/dependencies.yaml"
$K rollout status deploy/postgres deploy/s3 --timeout=180s
$K wait --for=condition=complete job/s3-create-bucket --timeout=180s

helm --kube-context "$PROFILE" -n "$NS" upgrade --install rmp-checker "$ROOT/deploy/helm/rmp-checker" \
  -f "$ROOT/deploy/test/values-minikube.yaml" --wait --timeout 10m

$K port-forward svc/rmp-checker 18081:80 >/dev/null 2>&1 &
PF=$!
trap 'kill $PF 2>/dev/null || true' EXIT
for _ in $(seq 30); do curl -sf http://localhost:18081/healthz >/dev/null && break; sleep 1; done

RUN_PHP="$K exec -i deploy/rmp-checker --" \
RUN_PSQL="$K exec -i deploy/postgres -- psql -U app -d app" \
B=http://localhost:18081 "$ROOT/scripts/e2e-smoke.sh"
