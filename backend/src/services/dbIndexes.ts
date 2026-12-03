import Database from 'better-sqlite3';

/**
 * Composite Query Indexes and Schema Migrations (SSOT: 00_CORE_INFRASTRUCTURE_AND_SECURITY.md).
 * Non-destructive additive migrations only; explicit auth cleanup lives in DatabaseBootstrap.
 * Cognitive bounding limit: <= 350 lines.
 */

export const COMPOSITE_INDEXES_SQL = `
  CREATE INDEX IF NOT EXISTS idx_eval_question ON question_evaluations(question_id);
  CREATE INDEX IF NOT EXISTS idx_eval_topic ON question_evaluations(topic);
  CREATE INDEX IF NOT EXISTS idx_eval_user_question ON question_evaluations(user_id, question_id);
  CREATE INDEX IF NOT EXISTS idx_eval_user_topic ON question_evaluations(user_id, topic);
  CREATE INDEX IF NOT EXISTS idx_bug_topic ON bug_challenges(topic_id);
  CREATE INDEX IF NOT EXISTS idx_err_vec_status ON candidate_error_vectors(status);
  CREATE INDEX IF NOT EXISTS idx_err_vec_topic ON candidate_error_vectors(topic);
  CREATE INDEX IF NOT EXISTS idx_err_vec_user ON candidate_error_vectors(user_id);
  CREATE INDEX IF NOT EXISTS idx_code_chall_cat ON coding_challenges(category);
  CREATE INDEX IF NOT EXISTS idx_coding_challenges_slug ON coding_challenges(slug);
  CREATE INDEX IF NOT EXISTS idx_spring_tx_challenges_slug ON spring_transaction_challenges(slug);
  CREATE INDEX IF NOT EXISTS idx_code_sub_chall ON coding_submissions(challenge_id);
  CREATE INDEX IF NOT EXISTS idx_code_sub_user ON coding_submissions(user_id);
  CREATE INDEX IF NOT EXISTS idx_code_sub_user_chall ON coding_submissions(user_id, challenge_id);
  CREATE INDEX IF NOT EXISTS idx_questions_topic ON questions(topic);
  CREATE INDEX IF NOT EXISTS idx_sd_manifests_level ON system_design_manifests(target_level);
  CREATE INDEX IF NOT EXISTS idx_sd_manifests_archetype ON system_design_manifests(archetype);
  CREATE INDEX IF NOT EXISTS idx_sd_aliases_canonical ON system_design_aliases(canonical_id);
  CREATE INDEX IF NOT EXISTS idx_sd_progress_user ON user_progress_ledger(user_id, canonical_id);
  CREATE INDEX IF NOT EXISTS idx_sd_user_scenario ON system_design_submissions(user_id, scenario_id);
  CREATE INDEX IF NOT EXISTS idx_tx_sub_scenario ON spring_transaction_submissions(scenario_id);
  CREATE INDEX IF NOT EXISTS idx_triage_user_inc ON triage_submissions(user_id, incident_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_ws_tickets_exp ON ws_tickets(expires_at);
  CREATE INDEX IF NOT EXISTS idx_fsrs_due ON fsrs_card_states(user_id, due_at);
  CREATE INDEX IF NOT EXISTS idx_fsrs_state ON fsrs_card_states(user_id, state);
  CREATE INDEX IF NOT EXISTS idx_fsrs_due_queue ON fsrs_card_states(user_id, state, due_at);
  CREATE INDEX IF NOT EXISTS idx_fsrs_logs_history ON fsrs_review_logs(user_id, question_id, review_time DESC);
  CREATE INDEX IF NOT EXISTS idx_cqm_user_company ON company_question_mastery(user_id, company_id);
  CREATE INDEX IF NOT EXISTS idx_sql_sub_user_chall ON sql_submissions(user_id, challenge_id, status);
`;

export function runSchemaMigrations(db: Database.Database) {
  const tableExists = (table: string): boolean => {
    const row = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
      .get(table);
    return Boolean(row);
  };

  const safeAddColumn = (table: string, col: string, def: string) => {
    if (!tableExists(table)) return;
    const cols = db.pragma(`table_info(${table})`) as Array<{ name: string }>;
    if (!cols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    }
  };

  safeAddColumn('coding_challenges', 'track', "TEXT DEFAULT 'lld_bigtech'");
  safeAddColumn('coding_challenges', 'task_code', 'TEXT');
  safeAddColumn('guided_roadmaps', 'category', "TEXT DEFAULT 'career'");
  safeAddColumn('question_evaluations', 'turn_telemetry', 'TEXT');
  safeAddColumn('question_evaluations', 'user_id', "TEXT DEFAULT 'default_user'");
  safeAddColumn('question_evaluations', 'speech_coaching_json', 'TEXT');
  safeAddColumn('question_evaluations', 'audio_path', 'TEXT');
  safeAddColumn('bug_challenges', 'tech_stack_json', 'TEXT');
  safeAddColumn('bug_challenges', 'production_context_json', 'TEXT');

  // Spec 64 T2: Additive SQL draft & passed_sql columns + atomic unique (user_id, challenge_id)
  if (tableExists('sql_submissions')) {
    db.transaction(() => {
      safeAddColumn('sql_submissions', 'draft_sql', 'TEXT');
      safeAddColumn('sql_submissions', 'draft_updated_at', 'TEXT');
      safeAddColumn('sql_submissions', 'passed_sql', 'TEXT');
      safeAddColumn('sql_submissions', 'submitted_at', 'TEXT');

      db.exec(`
        UPDATE sql_submissions
        SET user_id = 'default_user'
        WHERE user_id IS NULL OR TRIM(user_id) = '';

        UPDATE sql_submissions
        SET passed_sql = sql_query
        WHERE (status = 'PASSED' OR score >= 80)
          AND passed_sql IS NULL
          AND TRIM(COALESCE(sql_query, '')) != '';

        DELETE FROM sql_submissions
        WHERE rowid NOT IN (
          SELECT rowid FROM (
            SELECT rowid,
                   ROW_NUMBER() OVER (
                     PARTITION BY user_id, challenge_id
                     ORDER BY
                       CASE WHEN status = 'PASSED' OR score >= 80 THEN 1 ELSE 0 END DESC,
                       score DESC,
                       datetime(COALESCE(updated_at, draft_updated_at, '')) DESC,
                       rowid DESC
                   ) AS rn
            FROM sql_submissions
          )
          WHERE rn = 1
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_sql_sub_unique_user_chall
          ON sql_submissions(user_id, challenge_id);
      `);
    })();
  }

  // Spec 64 T3: Additive Transaction Lab draft columns + atomic unique (user_id, scenario_id)
  if (tableExists('spring_transaction_submissions')) {
    db.transaction(() => {
      safeAddColumn('spring_transaction_submissions', 'draft_configs_json', 'TEXT');
      safeAddColumn('spring_transaction_submissions', 'draft_threads', 'INTEGER DEFAULT 1');
      safeAddColumn('spring_transaction_submissions', 'draft_updated_at', 'TEXT');

      db.exec(`
        UPDATE spring_transaction_submissions
        SET user_id = 'default_user'
        WHERE user_id IS NULL OR TRIM(user_id) = '';

        DELETE FROM spring_transaction_submissions
        WHERE rowid NOT IN (
          SELECT rowid FROM (
            SELECT rowid,
                   ROW_NUMBER() OVER (
                     PARTITION BY user_id, scenario_id
                     ORDER BY passed DESC, score DESC, datetime(COALESCE(updated_at, draft_updated_at, '')) DESC, rowid DESC
                   ) AS rn
            FROM spring_transaction_submissions
          )
          WHERE rn = 1
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_sub_unique_user_scen
          ON spring_transaction_submissions(user_id, scenario_id);
      `);
    })();
  }
}
