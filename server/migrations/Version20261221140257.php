<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Auto-generated Migration: Please modify to your needs!
 */
final class Version20261221140257 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Initial schema: users, agents, pairing codes, jobs, rows, audit trail, messenger queue';
    }

    public function up(Schema $schema): void
    {
        // this up() migration is auto-generated, please modify it to your needs
        $this->addSql(<<<'SQL'
            CREATE TABLE agent_device (
              id UUID NOT NULL,
              name VARCHAR(120) NOT NULL,
              token_hash VARCHAR(64) NOT NULL,
              paired_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL,
              last_seen_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL,
              last_version VARCHAR(32) DEFAULT NULL,
              revoked_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL,
              owner_id UUID NOT NULL,
              PRIMARY KEY (id)
            )
        SQL);
        $this->addSql('CREATE UNIQUE INDEX UNIQ_57C8E1A8B3BC57DA ON agent_device (token_hash)');
        $this->addSql('CREATE INDEX idx_agent_token ON agent_device (token_hash)');
        $this->addSql('CREATE INDEX IDX_57C8E1A87E3C61F9 ON agent_device (owner_id)');
        $this->addSql(<<<'SQL'
            CREATE TABLE app_user (
              id UUID NOT NULL,
              email VARCHAR(180) NOT NULL,
              full_name VARCHAR(255) NOT NULL,
              role VARCHAR(255) NOT NULL,
              password VARCHAR(255) DEFAULT NULL,
              totp_secret VARCHAR(255) DEFAULT NULL,
              enabled BOOLEAN NOT NULL,
              activation_token_hash VARCHAR(128) DEFAULT NULL,
              activation_expires_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL,
              created_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL,
              last_login_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL,
              agent_delay_ms INT NOT NULL,
              PRIMARY KEY (id)
            )
        SQL);
        $this->addSql('CREATE UNIQUE INDEX UNIQ_88BDF3E9E7927C74 ON app_user (email)');
        $this->addSql(<<<'SQL'
            CREATE TABLE audit_event (
              id UUID NOT NULL,
              occurred_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL,
              action VARCHAR(255) NOT NULL,
              actor_id UUID DEFAULT NULL,
              actor_email VARCHAR(180) DEFAULT NULL,
              agent_id UUID DEFAULT NULL,
              job_id UUID DEFAULT NULL,
              ip VARCHAR(45) DEFAULT NULL,
              context JSON NOT NULL,
              PRIMARY KEY (id)
            )
        SQL);
        $this->addSql('CREATE INDEX idx_audit_occurred ON audit_event (occurred_at)');
        $this->addSql('CREATE INDEX idx_audit_actor ON audit_event (actor_id)');
        $this->addSql(<<<'SQL'
            CREATE TABLE job (
              id UUID NOT NULL,
              original_file_name VARCHAR(255) NOT NULL,
              input_storage_key VARCHAR(255) NOT NULL,
              result_storage_key VARCHAR(255) DEFAULT NULL,
              file_size INT NOT NULL,
              file_sha256 VARCHAR(64) NOT NULL,
              start_row INT NOT NULL,
              status VARCHAR(255) NOT NULL,
              status_message VARCHAR(500) DEFAULT NULL,
              total_rows INT NOT NULL,
              done_rows INT NOT NULL,
              failed_rows INT NOT NULL,
              elapsed_seconds INT NOT NULL,
              created_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL,
              started_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL,
              finished_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL,
              expires_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL,
              owner_id UUID NOT NULL,
              PRIMARY KEY (id)
            )
        SQL);
        $this->addSql('CREATE INDEX idx_job_owner_status ON job (owner_id, status)');
        $this->addSql('CREATE INDEX IDX_FBD8E0F87E3C61F9 ON job (owner_id)');
        $this->addSql(<<<'SQL'
            CREATE TABLE job_row (
              id UUID NOT NULL,
              row_number INT NOT NULL,
              input JSON NOT NULL,
              input_notes JSON NOT NULL,
              status VARCHAR(255) NOT NULL,
              attempts INT NOT NULL,
              lease_until TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL,
              facts JSON DEFAULT NULL,
              output JSON DEFAULT NULL,
              last_error VARCHAR(500) DEFAULT NULL,
              processed_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL,
              job_id UUID NOT NULL,
              leased_by_id UUID DEFAULT NULL,
              PRIMARY KEY (id)
            )
        SQL);
        $this->addSql('CREATE INDEX idx_job_row_status ON job_row (job_id, status)');
        $this->addSql('CREATE UNIQUE INDEX uniq_job_row_number ON job_row (job_id, row_number)');
        $this->addSql('CREATE INDEX IDX_40E5654ABE04EA9 ON job_row (job_id)');
        $this->addSql('CREATE INDEX IDX_40E5654AF6EAE6D0 ON job_row (leased_by_id)');
        $this->addSql(<<<'SQL'
            CREATE TABLE pairing_code (
              id UUID NOT NULL,
              code_hash VARCHAR(64) NOT NULL,
              expires_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL,
              used_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL,
              owner_id UUID NOT NULL,
              PRIMARY KEY (id)
            )
        SQL);
        $this->addSql('CREATE UNIQUE INDEX UNIQ_D0ACCEDEE7530879 ON pairing_code (code_hash)');
        $this->addSql('CREATE INDEX IDX_D0ACCEDE7E3C61F9 ON pairing_code (owner_id)');
        $this->addSql(<<<'SQL'
            CREATE TABLE messenger_messages (
              id BIGINT GENERATED BY DEFAULT AS IDENTITY NOT NULL,
              body TEXT NOT NULL,
              headers TEXT NOT NULL,
              queue_name VARCHAR(190) NOT NULL,
              created_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL,
              available_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL,
              delivered_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL,
              PRIMARY KEY (id)
            )
        SQL);
        $this->addSql(<<<'SQL'
            CREATE INDEX IDX_75EA56E0FB7336F0E3BD61CE16BA31DBBF396750 ON messenger_messages (
              queue_name, available_at, delivered_at,
              id
            )
        SQL);
        $this->addSql(<<<'SQL'
            ALTER TABLE
              agent_device
            ADD
              CONSTRAINT FK_57C8E1A87E3C61F9 FOREIGN KEY (owner_id) REFERENCES app_user (id) ON DELETE CASCADE NOT DEFERRABLE
        SQL);
        $this->addSql(<<<'SQL'
            ALTER TABLE
              job
            ADD
              CONSTRAINT FK_FBD8E0F87E3C61F9 FOREIGN KEY (owner_id) REFERENCES app_user (id) NOT DEFERRABLE
        SQL);
        $this->addSql(<<<'SQL'
            ALTER TABLE
              job_row
            ADD
              CONSTRAINT FK_40E5654ABE04EA9 FOREIGN KEY (job_id) REFERENCES job (id) ON DELETE CASCADE NOT DEFERRABLE
        SQL);
        $this->addSql(<<<'SQL'
            ALTER TABLE
              job_row
            ADD
              CONSTRAINT FK_40E5654AF6EAE6D0 FOREIGN KEY (leased_by_id) REFERENCES agent_device (id) ON DELETE
            SET
              NULL NOT DEFERRABLE
        SQL);
        $this->addSql(<<<'SQL'
            ALTER TABLE
              pairing_code
            ADD
              CONSTRAINT FK_D0ACCEDE7E3C61F9 FOREIGN KEY (owner_id) REFERENCES app_user (id) ON DELETE CASCADE NOT DEFERRABLE
        SQL);
    }

    public function down(Schema $schema): void
    {
        // this down() migration is auto-generated, please modify it to your needs
        $this->addSql('ALTER TABLE agent_device DROP CONSTRAINT FK_57C8E1A87E3C61F9');
        $this->addSql('ALTER TABLE job DROP CONSTRAINT FK_FBD8E0F87E3C61F9');
        $this->addSql('ALTER TABLE job_row DROP CONSTRAINT FK_40E5654ABE04EA9');
        $this->addSql('ALTER TABLE job_row DROP CONSTRAINT FK_40E5654AF6EAE6D0');
        $this->addSql('ALTER TABLE pairing_code DROP CONSTRAINT FK_D0ACCEDE7E3C61F9');
        $this->addSql('DROP TABLE agent_device');
        $this->addSql('DROP TABLE app_user');
        $this->addSql('DROP TABLE audit_event');
        $this->addSql('DROP TABLE job');
        $this->addSql('DROP TABLE job_row');
        $this->addSql('DROP TABLE pairing_code');
        $this->addSql('DROP TABLE messenger_messages');
    }
}
