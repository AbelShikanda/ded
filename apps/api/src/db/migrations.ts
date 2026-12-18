import { SYNC_ENTITIES, SYNCABLE_ENTITIES } from '@ded/shared';

export interface Migration {
  id: string;
  up(db: import('better-sqlite3').Database): void;
}

const snake = (s: string) => s.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

const sqlType = (t: string) => (t === 'json' || t === 'text' ? 'TEXT' : t === 'number' ? 'REAL' : 'INTEGER');

export const migrations: Migration[] = [
  {
    id: '001_core',
    up(db) {
      db.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          email_verified INTEGER NOT NULL DEFAULT 0,
          mfa_enabled INTEGER NOT NULL DEFAULT 0,
          mfa_secret_enc TEXT,
          mfa_recovery_hashes TEXT NOT NULL DEFAULT '[]',
          pin_hash TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );
        CREATE TABLE profiles (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          data TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL
        );
        CREATE TABLE user_preferences (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          data TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL
        );
        CREATE TABLE sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          device_name TEXT NOT NULL DEFAULT 'Unknown device',
          device_type TEXT NOT NULL DEFAULT 'desktop',
          user_agent TEXT NOT NULL DEFAULT '',
          ip TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          revoked_at TEXT
        );
        CREATE INDEX idx_sessions_user ON sessions(user_id);
        CREATE TABLE email_tokens (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          purpose TEXT NOT NULL,
          token_hash TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          used_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX idx_email_tokens_user ON email_tokens(user_id, purpose);
        CREATE TABLE audit_events (
          id TEXT PRIMARY KEY,
          user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          type TEXT NOT NULL,
          detail TEXT NOT NULL DEFAULT '',
          ip TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX idx_audit_user ON audit_events(user_id, created_at);
        CREATE TABLE ai_provider_configs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          label TEXT NOT NULL DEFAULT '',
          base_url TEXT,
          model TEXT NOT NULL DEFAULT '',
          api_key_enc TEXT,
          enabled INTEGER NOT NULL DEFAULT 1,
          settings TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX idx_ai_providers_user ON ai_provider_configs(user_id);
        CREATE TABLE ai_usage (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          model TEXT NOT NULL,
          capability TEXT NOT NULL,
          input_tokens INTEGER NOT NULL DEFAULT 0,
          output_tokens INTEGER NOT NULL DEFAULT 0,
          success INTEGER NOT NULL DEFAULT 1,
          error TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX idx_ai_usage_user ON ai_usage(user_id, created_at);
        CREATE TABLE sharing_permissions (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          resource_type TEXT NOT NULL,
          resource_id TEXT NOT NULL,
          grantee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          permission TEXT NOT NULL,
          created_at TEXT NOT NULL,
          revoked_at TEXT
        );
        CREATE UNIQUE INDEX idx_share_active ON sharing_permissions(resource_type, resource_id, grantee_id) WHERE revoked_at IS NULL;
        CREATE INDEX idx_share_grantee ON sharing_permissions(grantee_id);
        CREATE TABLE sharing_history (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          resource_type TEXT NOT NULL,
          resource_id TEXT NOT NULL,
          grantee_id TEXT,
          grantee_email TEXT NOT NULL,
          action TEXT NOT NULL,
          permission TEXT,
          detail TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE TABLE entry_comments (
          id TEXT PRIMARY KEY,
          resource_type TEXT NOT NULL,
          resource_id TEXT NOT NULL,
          author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          content TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );
        CREATE INDEX idx_comments_resource ON entry_comments(resource_type, resource_id);
        CREATE TABLE files (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          filename TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size INTEGER NOT NULL,
          storage_key TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX idx_files_user ON files(user_id);
        CREATE TABLE knowledge_chunks (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          document_id TEXT NOT NULL,
          chunk_index INTEGER NOT NULL,
          content TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX idx_chunks_doc ON knowledge_chunks(user_id, document_id);
        CREATE TABLE sync_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          seq INTEGER NOT NULL
        );
        INSERT INTO sync_state (id, seq) VALUES (1, 0);
      `);
    },
  },
  {
    id: '002_sync_entities',
    up(db) {
      for (const name of SYNCABLE_ENTITIES) {
        const def = SYNC_ENTITIES[name];
        const cols = Object.entries(def.fields)
          .map(([field, type]) => `${snake(field)} ${sqlType(type)}`)
          .join(',\n          ');
        db.exec(`
          CREATE TABLE ${def.table} (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT,
            version INTEGER NOT NULL DEFAULT 1,
            seq INTEGER NOT NULL DEFAULT 0,
            ${cols}
          );
          CREATE INDEX idx_${def.table}_user_seq ON ${def.table}(user_id, seq);
        `);
      }
      db.exec(`
        CREATE INDEX idx_entries_user_date ON diary_entries(user_id, date);
        CREATE INDEX idx_entries_user_updated ON diary_entries(user_id, updated_at);
        CREATE INDEX idx_diary_dates_user_date ON diary_dates(user_id, date);
        CREATE INDEX idx_tasks_user_due ON tasks(user_id, due_date);
        CREATE INDEX idx_commitments_user_status ON commitments(user_id, status);
        CREATE INDEX idx_goals_user_status ON goals(user_id, status);
        CREATE INDEX idx_entry_versions_entry ON entry_versions(user_id, entry_id);
        CREATE INDEX idx_messages_conv ON ai_messages(user_id, conversation_id, created_at);
        CREATE INDEX idx_reports_user ON reports(user_id, updated_at);
      `);
    },
  },
];
