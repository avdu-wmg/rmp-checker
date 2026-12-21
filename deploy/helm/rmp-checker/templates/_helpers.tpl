{{/* Chart name. */}}
{{- define "rmp-checker.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/* Fully qualified app name, truncated to leave room for suffixes. */}}
{{- define "rmp-checker.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 50 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 50 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 50 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "rmp-checker.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "rmp-checker.labels" -}}
helm.sh/chart: {{ include "rmp-checker.chart" . }}
{{ include "rmp-checker.selectorLabels" . }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/part-of: rmp-checker
{{- with .Values.commonLabels }}
{{ toYaml . }}
{{- end }}
{{- end }}

{{- define "rmp-checker.selectorLabels" -}}
app.kubernetes.io/name: {{ include "rmp-checker.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/* Usage: include "rmp-checker.componentLabels" (list . "app") */}}
{{- define "rmp-checker.componentLabels" -}}
{{ include "rmp-checker.labels" (index . 0) }}
app.kubernetes.io/component: {{ index . 1 }}
{{- end }}

{{- define "rmp-checker.componentSelectorLabels" -}}
{{ include "rmp-checker.selectorLabels" (index . 0) }}
app.kubernetes.io/component: {{ index . 1 }}
{{- end }}

{{- define "rmp-checker.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "rmp-checker.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{- define "rmp-checker.image" -}}
{{- $tag := default .Chart.AppVersion .Values.image.tag -}}
{{- if .Values.image.digest -}}
{{ printf "%s:%s@%s" .Values.image.repository $tag .Values.image.digest }}
{{- else -}}
{{ printf "%s:%s" .Values.image.repository $tag }}
{{- end -}}
{{- end }}

{{- define "rmp-checker.secretName" -}}
{{- required "secrets.existingSecret is required: create a Secret with APP_SECRET, DATABASE_URL, MERCURE_JWT_SECRET and S3 credentials (see secret-example.yaml)" .Values.secrets.existingSecret }}
{{- end }}

{{- define "rmp-checker.mercureInternalUrl" -}}
{{- if eq .Values.mercure.mode "separate" -}}
{{ printf "http://%s-mercure:%d/.well-known/mercure" (include "rmp-checker.fullname" .) (int .Values.mercure.containerPort) }}
{{- else -}}
{{- /* Mercure 1.x checks the JWT audience against the request URL, which has no ":80". */ -}}
{{- $port := int .Values.service.port -}}
{{- if eq $port 80 -}}
{{ printf "http://%s/.well-known/mercure" (include "rmp-checker.fullname" .) }}
{{- else -}}
{{ printf "http://%s:%d/.well-known/mercure" (include "rmp-checker.fullname" .) $port }}
{{- end -}}
{{- end -}}
{{- end }}

{{- define "rmp-checker.mercurePublicUrl" -}}
{{- if .Values.mercure.publicUrl -}}
{{ .Values.mercure.publicUrl }}
{{- else if and .Values.ingress.enabled .Values.ingress.hosts -}}
{{ printf "https://%s/.well-known/mercure" (index .Values.ingress.hosts 0).host }}
{{- else -}}
{{ include "rmp-checker.mercureInternalUrl" . }}
{{- end -}}
{{- end }}

{{/* Secret-backed env vars, shared by every PHP container. */}}
{{- define "rmp-checker.secretEnv" -}}
{{- $secret := include "rmp-checker.secretName" . -}}
{{- range $env, $key := .Values.secrets.keys }}
- name: {{ $env }}
  valueFrom:
    secretKeyRef:
      name: {{ $secret }}
      key: {{ $key }}
{{- end }}
{{- range $env, $key := .Values.secrets.optionalKeys }}
- name: {{ $env }}
  valueFrom:
    secretKeyRef:
      name: {{ $secret }}
      key: {{ $key }}
      optional: true
{{- end }}
{{- with .Values.extraEnv }}
{{ toYaml . }}
{{- end }}
{{- end }}

{{/* Plain config as env entries (used by hook jobs, which run before the ConfigMap exists). */}}
{{- define "rmp-checker.configEnv" -}}
{{- range $k, $v := .Values.config }}
- name: {{ $k }}
  value: {{ $v | toString | quote }}
{{- end }}
{{- if not (hasKey .Values.config "MERCURE_URL") }}
- name: MERCURE_URL
  value: {{ include "rmp-checker.mercureInternalUrl" . | quote }}
{{- end }}
{{- if not (hasKey .Values.config "MERCURE_PUBLIC_URL") }}
- name: MERCURE_PUBLIC_URL
  value: {{ include "rmp-checker.mercurePublicUrl" . | quote }}
{{- end }}
{{- end }}

{{/* emptyDir volumes needed because of readOnlyRootFilesystem. */}}
{{- define "rmp-checker.scratchVolumes" -}}
- name: tmp
  emptyDir:
    sizeLimit: {{ .Values.scratch.tmpSizeLimit }}
- name: var
  emptyDir:
    sizeLimit: {{ .Values.scratch.varSizeLimit }}
{{- end }}

{{- define "rmp-checker.scratchMounts" -}}
- name: tmp
  mountPath: /tmp
- name: var
  mountPath: /app/var
{{- end }}

{{/* Sanity checks that cannot be expressed in values.schema.json. */}}
{{- define "rmp-checker.validate" -}}
{{- if eq .Values.mercure.mode "embedded" }}
{{- if or (gt (int .Values.app.replicaCount) 1) .Values.autoscaling.enabled }}
{{- fail "mercure.mode=embedded runs the hub inside the app pod; the free Mercure hub is single-instance, so set app.replicaCount=1 and autoscaling.enabled=false, or use mercure.mode=separate" }}
{{- end }}
{{- end }}
{{- if and .Values.retention.cronJob.enabled .Values.worker.enabled (has "scheduler_retention" .Values.worker.transports) }}
{{- fail "retention would run twice: either drop scheduler_retention from worker.transports or disable retention.cronJob" }}
{{- end }}
{{- end }}
