-- V15: accounts, the paired computer, bots and everything they do.
-- Portable across MySQL and PostgreSQL. Every row hangs off browser_sessions
-- (the owner), so deleting an owner deletes all of it. Model keys, mail and
-- calendar logins and browser cookies are never stored here: they stay on the
-- paired computer.

CREATE TABLE accounts (
    id CHAR(36) NOT NULL PRIMARY KEY,
    email VARCHAR(254) NOT NULL,
    password_hash VARCHAR(200) NOT NULL,
    owner_hash CHAR(64) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT accounts_email_unique UNIQUE (email),
    CONSTRAINT accounts_owner_unique UNIQUE (owner_hash),
    CONSTRAINT accounts_owner_fk FOREIGN KEY (owner_hash) REFERENCES browser_sessions(owner_hash) ON DELETE CASCADE
);

CREATE TABLE account_logins (
    token_hash CHAR(64) NOT NULL PRIMARY KEY,
    account_id CHAR(36) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    expires_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT account_logins_account_fk FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE TABLE computers (
    owner_hash CHAR(64) NOT NULL PRIMARY KEY,
    token_hash CHAR(64) NOT NULL,
    name VARCHAR(80) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT computers_token_unique UNIQUE (token_hash),
    CONSTRAINT computers_owner_fk FOREIGN KEY (owner_hash) REFERENCES browser_sessions(owner_hash) ON DELETE CASCADE
);

CREATE TABLE bots (
    id CHAR(36) NOT NULL PRIMARY KEY,
    owner_hash CHAR(64) NOT NULL,
    name VARCHAR(40) NOT NULL,
    job VARCHAR(4000) NOT NULL,
    colour VARCHAR(20) NOT NULL,
    model VARCHAR(120),
    front BOOLEAN NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    archived_at TIMESTAMP(6),
    CONSTRAINT bots_owner_fk FOREIGN KEY (owner_hash) REFERENCES browser_sessions(owner_hash) ON DELETE CASCADE
);
CREATE INDEX bots_owner_idx ON bots(owner_hash, created_at);

CREATE TABLE bot_threads (
    id CHAR(36) NOT NULL PRIMARY KEY,
    owner_hash CHAR(64) NOT NULL,
    kind VARCHAR(8) NOT NULL,
    title VARCHAR(80) NOT NULL,
    last_seq BIGINT NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT bot_threads_kind_check CHECK (kind IN ('dm', 'group')),
    CONSTRAINT bot_threads_owner_fk FOREIGN KEY (owner_hash) REFERENCES browser_sessions(owner_hash) ON DELETE CASCADE
);
CREATE INDEX bot_threads_owner_idx ON bot_threads(owner_hash, updated_at);

CREATE TABLE bot_thread_members (
    thread_id CHAR(36) NOT NULL,
    bot_id CHAR(36) NOT NULL,
    position INT NOT NULL,
    CONSTRAINT bot_thread_members_pk PRIMARY KEY (thread_id, bot_id),
    CONSTRAINT bot_thread_members_thread_fk FOREIGN KEY (thread_id) REFERENCES bot_threads(id) ON DELETE CASCADE,
    CONSTRAINT bot_thread_members_bot_fk FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
);

CREATE TABLE bot_runs (
    id CHAR(36) NOT NULL PRIMARY KEY,
    owner_hash CHAR(64) NOT NULL,
    thread_id CHAR(36) NOT NULL,
    bot_id CHAR(36) NOT NULL,
    status VARCHAR(10) NOT NULL,
    origin VARCHAR(10) NOT NULL,
    goal TEXT NOT NULL,
    start_seq BIGINT NOT NULL,
    parent_run_id CHAR(36),
    parent_call_id VARCHAR(120),
    depth INT NOT NULL,
    attempts INT NOT NULL,
    cancel_requested BOOLEAN NOT NULL,
    result TEXT,
    created_at TIMESTAMP(6) NOT NULL,
    started_at TIMESTAMP(6),
    finished_at TIMESTAMP(6),
    CONSTRAINT bot_runs_status_check CHECK (status IN ('queued', 'running', 'waiting', 'done', 'failed', 'cancelled')),
    CONSTRAINT bot_runs_origin_check CHECK (origin IN ('message', 'routine', 'teammate')),
    CONSTRAINT bot_runs_parent_call_unique UNIQUE (parent_run_id, parent_call_id),
    CONSTRAINT bot_runs_owner_fk FOREIGN KEY (owner_hash) REFERENCES browser_sessions(owner_hash) ON DELETE CASCADE,
    CONSTRAINT bot_runs_thread_fk FOREIGN KEY (thread_id) REFERENCES bot_threads(id) ON DELETE CASCADE,
    CONSTRAINT bot_runs_bot_fk FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE,
    CONSTRAINT bot_runs_parent_fk FOREIGN KEY (parent_run_id) REFERENCES bot_runs(id) ON DELETE CASCADE
);
CREATE INDEX bot_runs_owner_status_idx ON bot_runs(owner_hash, status, created_at);
CREATE INDEX bot_runs_thread_idx ON bot_runs(thread_id, created_at);

CREATE TABLE bot_messages (
    id CHAR(36) NOT NULL PRIMARY KEY,
    thread_id CHAR(36) NOT NULL,
    seq BIGINT NOT NULL,
    author VARCHAR(8) NOT NULL,
    bot_id CHAR(36),
    run_id CHAR(36),
    ask_id CHAR(36),
    dedupe_key VARCHAR(160) NOT NULL,
    body TEXT NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT bot_messages_author_check CHECK (author IN ('user', 'bot', 'system')),
    CONSTRAINT bot_messages_seq_unique UNIQUE (thread_id, seq),
    CONSTRAINT bot_messages_dedupe_unique UNIQUE (thread_id, dedupe_key),
    CONSTRAINT bot_messages_thread_fk FOREIGN KEY (thread_id) REFERENCES bot_threads(id) ON DELETE CASCADE,
    CONSTRAINT bot_messages_bot_fk FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE SET NULL,
    CONSTRAINT bot_messages_run_fk FOREIGN KEY (run_id) REFERENCES bot_runs(id) ON DELETE SET NULL
);

CREATE TABLE bot_steps (
    run_id CHAR(36) NOT NULL,
    seq INT NOT NULL,
    tool VARCHAR(80) NOT NULL,
    label VARCHAR(300) NOT NULL,
    state VARCHAR(10) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT bot_steps_pk PRIMARY KEY (run_id, seq),
    CONSTRAINT bot_steps_state_check CHECK (state IN ('running', 'waiting', 'done', 'failed', 'refused')),
    CONSTRAINT bot_steps_run_fk FOREIGN KEY (run_id) REFERENCES bot_runs(id) ON DELETE CASCADE
);

-- Everything a bot stops to ask: permission, a question, a spending limit, or
-- "please take the screen". batch_id groups asks made together so the person
-- can answer them with one tap.
CREATE TABLE bot_asks (
    id CHAR(36) NOT NULL PRIMARY KEY,
    owner_hash CHAR(64) NOT NULL,
    run_id CHAR(36) NOT NULL,
    call_id VARCHAR(120) NOT NULL,
    batch_id VARCHAR(120) NOT NULL,
    kind VARCHAR(10) NOT NULL,
    title VARCHAR(300) NOT NULL,
    detail TEXT NOT NULL,
    choices TEXT NOT NULL,
    rule_key VARCHAR(250),
    can_always BOOLEAN NOT NULL,
    status VARCHAR(10) NOT NULL,
    answer TEXT,
    created_at TIMESTAMP(6) NOT NULL,
    decided_at TIMESTAMP(6),
    CONSTRAINT bot_asks_kind_check CHECK (kind IN ('approval', 'question', 'spend', 'takeover')),
    CONSTRAINT bot_asks_status_check CHECK (status IN ('pending', 'once', 'always', 'denied', 'answered', 'closed')),
    CONSTRAINT bot_asks_call_unique UNIQUE (run_id, call_id),
    CONSTRAINT bot_asks_owner_fk FOREIGN KEY (owner_hash) REFERENCES browser_sessions(owner_hash) ON DELETE CASCADE,
    CONSTRAINT bot_asks_run_fk FOREIGN KEY (run_id) REFERENCES bot_runs(id) ON DELETE CASCADE
);
CREATE INDEX bot_asks_owner_status_idx ON bot_asks(owner_hash, status, created_at);

CREATE TABLE bot_rules (
    id CHAR(36) NOT NULL PRIMARY KEY,
    owner_hash CHAR(64) NOT NULL,
    bot_id CHAR(36) NOT NULL,
    rule_key VARCHAR(250) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT bot_rules_unique UNIQUE (bot_id, rule_key),
    CONSTRAINT bot_rules_owner_fk FOREIGN KEY (owner_hash) REFERENCES browser_sessions(owner_hash) ON DELETE CASCADE,
    CONSTRAINT bot_rules_bot_fk FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
);

-- flexible: plans with this person can move. trusted: bots may write to them
-- without asking first. Only the owner can switch trusted on.
CREATE TABLE people (
    id CHAR(36) NOT NULL PRIMARY KEY,
    owner_hash CHAR(64) NOT NULL,
    name VARCHAR(80) NOT NULL,
    relation VARCHAR(80),
    email VARCHAR(254),
    phone VARCHAR(20),
    notes VARCHAR(500),
    flexible BOOLEAN NOT NULL,
    trusted BOOLEAN NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT people_owner_name_unique UNIQUE (owner_hash, name),
    CONSTRAINT people_owner_fk FOREIGN KEY (owner_hash) REFERENCES browser_sessions(owner_hash) ON DELETE CASCADE
);

CREATE TABLE bot_routines (
    id CHAR(36) NOT NULL PRIMARY KEY,
    owner_hash CHAR(64) NOT NULL,
    bot_id CHAR(36) NOT NULL,
    title VARCHAR(80) NOT NULL,
    instruction VARCHAR(4000) NOT NULL,
    cron VARCHAR(60) NOT NULL,
    timezone VARCHAR(64) NOT NULL,
    enabled BOOLEAN NOT NULL,
    next_run_at TIMESTAMP(6),
    last_run_at TIMESTAMP(6),
    created_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT bot_routines_owner_fk FOREIGN KEY (owner_hash) REFERENCES browser_sessions(owner_hash) ON DELETE CASCADE,
    CONSTRAINT bot_routines_bot_fk FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
);
CREATE INDEX bot_routines_due_idx ON bot_routines(owner_hash, enabled, next_run_at);

CREATE TABLE bot_skills (
    id CHAR(36) NOT NULL PRIMARY KEY,
    owner_hash CHAR(64) NOT NULL,
    name VARCHAR(80) NOT NULL,
    use_when VARCHAR(300) NOT NULL,
    steps TEXT NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT bot_skills_owner_name_unique UNIQUE (owner_hash, name),
    CONSTRAINT bot_skills_owner_fk FOREIGN KEY (owner_hash) REFERENCES browser_sessions(owner_hash) ON DELETE CASCADE
);
