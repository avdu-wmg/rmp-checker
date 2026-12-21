<?php

declare(strict_types=1);

namespace App\Enum;

enum AuditAction: string
{
    case Login = 'auth.login';
    case LoginFailed = 'auth.login_failed';
    case UserCreated = 'user.created';
    case UserDisabled = 'user.disabled';
    case UserRoleChanged = 'user.role_changed';
    case JobUploaded = 'job.uploaded';
    case JobStarted = 'job.started';
    case JobStopped = 'job.stopped';
    case JobResumed = 'job.resumed';
    case JobDeleted = 'job.deleted';
    case ResultDownloaded = 'job.result_downloaded';
    case AgentPaired = 'agent.paired';
    case AgentRevoked = 'agent.revoked';
    case RowProcessed = 'agent.row_processed';
    case RowFailed = 'agent.row_failed';
    case RetentionPurged = 'system.retention_purged';
}
