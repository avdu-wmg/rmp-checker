# rmp-checker Helm chart

Deploys the rmp-checker server:

| Component | Kind | Notes |
|-----------|------|-------|
| app | Deployment `<release>-rmp-checker` | Symfony on FrankenPHP (worker mode), port 8080 |
| worker | Deployment `<release>-rmp-checker-worker` | `messenger:consume async scheduler_retention` |
| mercure | Deployment `<release>-rmp-checker-mercure` | Single-instance Mercure hub (`mercure.mode=separate`) |
| migrate | Job (pre-install / pre-upgrade hook) | `doctrine:migrations:migrate` |
| retention | CronJob (optional) | Alternative to the scheduler transport |

PostgreSQL and S3 storage are **not** part of the chart; see [External services](#external-services).

## Security defaults

The application handles personal data, so the defaults are strict:

- containers run as UID/GID 10001, `runAsNonRoot`, `seccompProfile: RuntimeDefault`;
- read-only root filesystem, all capabilities dropped, no privilege escalation;
  writable paths (`/tmp`, `/app/var`, Caddy `/data` and `/config`) are size-limited `emptyDir`s;
- no service account token is mounted (the app never calls the Kubernetes API);
- NetworkPolicies: all ingress denied except from the ingress controller, egress limited
  to DNS, pods of the release and the ports listed in `networkPolicy.egress`;
- **no secret values in values files.** The chart only references an existing Secret
  (`secrets.existingSecret`); `values.schema.json` rejects secret keys placed under `config`;
- the access log drops `Authorization`/`Cookie`/`Set-Cookie` headers and redacts the
  Mercure `authorization` query parameter.

## Quick start

```sh
kubectl create namespace rmp-checker

kubectl -n rmp-checker create secret generic rmp-checker \
  --from-literal=app-secret="$(openssl rand -hex 32)" \
  --from-literal=database-url='postgresql://rmp:...@rmp-checker-db-rw:5432/rmp?serverVersion=17&charset=utf8&sslmode=require' \
  --from-literal=mercure-jwt-secret="$(openssl rand -base64 48)" \
  --from-literal=s3-access-key='...' \
  --from-literal=s3-secret-key='...'

helm upgrade --install rmp-checker deploy/helm/rmp-checker \
  -n rmp-checker \
  -f my-values.yaml \
  --set secrets.existingSecret=rmp-checker
```

In real environments prefer sealed-secrets / external-secrets / SOPS over `kubectl create secret`.
See `templates/secret-example.yaml` for the expected keys.

## Values

### Image and pods

| Key | Default | Description |
|-----|---------|-------------|
| `image.repository` | `ghcr.io/avdu-wmg/rmp-checker/server` | Server image (built from `docker/frankenphp/Dockerfile`, target `prod`) |
| `image.tag` | `""` | Defaults to `appVersion` |
| `image.digest` | `""` | Pin by digest (`sha256:...`); recommended in production |
| `image.pullPolicy` | `IfNotPresent` | |
| `imagePullSecrets` | `[]` | |
| `serviceAccount.create` | `true` | |
| `serviceAccount.automountServiceAccountToken` | `false` | |
| `podSecurityContext` | non-root 10001, RuntimeDefault seccomp | `runAsNonRoot` must stay `true` (schema) |
| `containerSecurityContext` | read-only rootfs, drop ALL | |
| `scratch.tmpSizeLimit` / `scratch.varSizeLimit` | `256Mi` / `512Mi` | Size of `/tmp` and `/app/var` emptyDirs |
| `commonLabels`, `podAnnotations`, `podLabels` | `{}` | |

### Configuration

| Key | Default | Description |
|-----|---------|-------------|
| `config.*` | see `values.yaml` | Plain env vars, rendered into a ConfigMap (pods restart on change) |
| `config.TRUSTED_PROXIES` | RFC 1918 ranges | Set to your pod / ingress network |
| `config.TRUSTED_HOSTS` | example host | Regex of allowed `Host` headers |
| `config.MERCURE_JWT_ISSUER` | example URL | `iss` of tokens minted by Symfony; also the hub's trusted issuer |
| `config.S3_ENDPOINT` | `""` | Empty for AWS, URL for other S3-compatible storage (Ceph RGW, SeaweedFS, ...) |
| `config.S3_USE_PATH_STYLE_ENDPOINT` | `"0"` | `"1"` for most self-hosted S3 implementations |
| `config.MERCURE_URL` / `config.MERCURE_PUBLIC_URL` | computed | Internal URL of the hub / URL used by browsers and the extension |
| `secrets.existingSecret` | `""` | **Required.** Secret with the keys below |
| `secrets.keys` | `APP_SECRET: app-secret`, `DATABASE_URL: database-url`, `MERCURE_JWT_SECRET: mercure-jwt-secret`, `S3_ACCESS_KEY: s3-access-key`, `S3_SECRET_KEY: s3-secret-key` | Map of env var -> key in the Secret |
| `secrets.optionalKeys` | `MAILER_DSN: mailer-dsn` | Same, marked `optional: true` |
| `extraEnv` / `extraEnvFrom` | `[]` | Added to app, worker and jobs |

### App

| Key | Default | Description |
|-----|---------|-------------|
| `app.replicaCount` | `2` | Ignored when `autoscaling.enabled` |
| `app.containerPort` | `8080` | |
| `app.frankenphpWorkers` | `""` | Number of PHP worker threads; empty = FrankenPHP default |
| `app.resources` | 100m / 256Mi, limit 512Mi | |
| `app.startupProbe` / `livenessProbe` / `readinessProbe` | `GET /healthz` | |
| `app.terminationGracePeriodSeconds` | `30` | |
| `app.nodeSelector`, `tolerations`, `affinity`, `priorityClassName` | | |
| `app.topologySpreadConstraints` | `[]` | Empty = spread across nodes (soft) |

### Worker

| Key | Default | Description |
|-----|---------|-------------|
| `worker.enabled` | `true` | |
| `worker.replicaCount` | `1` | XLSX processing scales by adding replicas. Note: with `scheduler_retention` in the transport list every replica runs the scheduler; Symfony Scheduler needs a lock store to deduplicate, otherwise keep 1 replica or move retention to the CronJob |
| `worker.transports` | `[async, scheduler_retention]` | |
| `worker.timeLimit` | `3600` | Seconds before the worker exits and is restarted (limits leaks) |
| `worker.memoryLimit` | `256M` | |
| `worker.extraArgs` | `[]` | e.g. `["-vv"]` |
| `worker.resources` | 100m / 256Mi, limit 512Mi | |
| `worker.terminationGracePeriodSeconds` | `60` | Time to finish the current message |

### Mercure

The free (open-source) Mercure hub keeps state in-process and **cannot run as more than one
instance**. Updates published to one instance never reach subscribers of another.

- `mercure.mode: separate` (default): one `dunglas/mercure` pod, `Recreate` strategy, the
  ingress routes `/.well-known/mercure` to it. The app can be scaled independently.
- `mercure.mode: embedded`: the hub built into FrankenPHP is used. Rendering fails unless
  `app.replicaCount=1` and `autoscaling.enabled=false`.
- For HA, use the commercial hub (Redis/PostgreSQL transports) and set `config.MERCURE_URL`.

| Key | Default | Description |
|-----|---------|-------------|
| `mercure.mode` | `separate` | `separate` or `embedded` |
| `mercure.replicas` | `1` | Must be 1 (schema `const`) |
| `mercure.image.repository` / `tag` | `dunglas/mercure` / `v1.1.9` | |
| `mercure.containerPort` | `3000` | |
| `mercure.publicUrl` | `""` | Default `https://<first ingress host>/.well-known/mercure` |
| `mercure.corsOrigins` | `[https://rmp-checker.example.org]` | Add `chrome-extension://<id>` of the published agent |
| `mercure.persistence.enabled` | `false` | PVC for the bolt history instead of an emptyDir |
| `mercure.resources` | 50m / 64Mi, limit 256Mi | |
| `mercure.containerSecurityContext` | drop ALL, add NET_BIND_SERVICE | The upstream binary carries a file capability and won't exec without it in the bounding set |

Mercure 1.x health endpoints live on the Caddy admin API (localhost only), so its probes are `exec` probes.

### Migrations and retention

| Key | Default | Description |
|-----|---------|-------------|
| `migrations.enabled` | `true` | Hook Job before install/upgrade; a failed migration aborts the upgrade |
| `migrations.dbWaitTimeout` | `120` | Seconds to wait for the database |
| `migrations.backoffLimit` / `activeDeadlineSeconds` | `1` / `600` | |
| `retention.cronJob.enabled` | `false` | Use **either** this **or** `scheduler_retention` in `worker.transports` (rendering fails if both) |
| `retention.cronJob.schedule` / `timeZone` | `17 3 * * *` / `Europe/Kyiv` | |
| `retention.cronJob.command` | `php bin/console app:retention:purge --no-interaction` | |

### Networking and availability

| Key | Default | Description |
|-----|---------|-------------|
| `service.type` / `service.port` | `ClusterIP` / `80` | |
| `ingress.enabled` | `true` | Two Ingress objects: `/` and `/.well-known/mercure` |
| `ingress.className` | `nginx` | |
| `ingress.annotations` | body size 25m | Applied to both objects |
| `ingress.mercureAnnotations` | buffering off, 1h timeouts | Only on the Mercure path (SSE) |
| `ingress.hosts[].host` | `rmp-checker.example.org` | |
| `ingress.tls` | `rmp-checker-tls` | Use cert-manager or provide the TLS Secret |
| `autoscaling.enabled` | `false` | HPA for the app (CPU 70% by default) |
| `pdb.enabled` / `pdb.minAvailable` | `true` / `1` | Rendered only with more than one replica |
| `networkPolicy.enabled` | `true` | |
| `networkPolicy.ingressFrom` | ingress-nginx namespace/pods | Peers allowed to reach app and hub |
| `networkPolicy.dns` | kube-system / `k8s-app: kube-dns` | |
| `networkPolicy.egress` | postgres 5432, s3 443/9000, smtp 587/465 (any destination) | Narrow `to` for your cluster |

## External services

### PostgreSQL: CloudNativePG (recommended)

Install the [CloudNativePG](https://cloudnative-pg.io/) operator once per cluster and create a cluster
**before** installing this chart (the migration hook needs a reachable database):

```yaml
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata:
  name: rmp-checker-db
spec:
  instances: 3
  imageName: ghcr.io/cloudnative-pg/postgresql:17
  storage:
    size: 20Gi
  bootstrap:
    initdb:
      database: rmp
      owner: rmp
  # backups: configure barmanObjectStore / the Barman Cloud plugin; the data is personal.
```

The operator creates `rmp-checker-db-app` with a `uri` key. Symfony wants `serverVersion` in the URL,
so build `database-url` from it (e.g. external-secrets template) and connect to `rmp-checker-db-rw`.
Narrow the postgres egress rule with `podSelector: {cnpg.io/cluster: rmp-checker-db}`.

### S3 storage

Any S3-compatible storage works: a cloud bucket, Ceph RGW (e.g. via Rook),
SeaweedFS, Garage. MinIO no longer publishes community container images, so
prefer one of the others for new in-cluster installs. Example for Ceph RGW:

```yaml
config:
  S3_ENDPOINT: http://rook-ceph-rgw-store.rook-ceph.svc:80
  S3_USE_PATH_STYLE_ENDPOINT: "1"
  S3_BUCKET: rmp-checker
```

Keep the bucket private, enable server-side encryption and a lifecycle rule matching the retention
policy as a safety net.

These are intentionally not declared as chart dependencies: databases and object storage have a
different lifecycle from the app and should not be removed by `helm uninstall`.

## Upgrading

`helm upgrade` runs the migration Job first. The app uses `maxUnavailable: 0`, so write
migrations that are backward compatible with the previous release.

## Testing the chart locally

`deploy/test/minikube-smoke.sh` deploys the chart into a throwaway minikube
profile together with PostgreSQL and SeaweedFS (`deploy/test/dependencies.yaml`)
and runs the end-to-end smoke test against it. Values for that setup are in
`deploy/test/values-minikube.yaml` (embedded hub, no ingress). For the
production topology add
`--set mercure.mode=separate --set app.replicaCount=2 --set mercure.publicUrl=http://localhost:18082/.well-known/mercure`
and port-forward the hub service to 18082.
