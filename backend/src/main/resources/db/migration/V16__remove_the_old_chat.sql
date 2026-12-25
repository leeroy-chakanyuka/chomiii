-- V16: the old chat is gone, and with it everything only it wrote: its chats,
-- plans, approvals and tool history, and what it worked out from memories.
-- browser_sessions, personal_memories and personal_todos stay.
-- Portable across MySQL and PostgreSQL. Tables that point at others go first.
DROP TABLE spoken_slot_choices;
DROP TABLE plan_execution_steps;
DROP TABLE plan_executions;
DROP TABLE action_approvals;
DROP TABLE tool_traces;
DROP TABLE messages;
DROP TABLE conversations;

DROP TABLE memory_embeddings;
DROP TABLE memory_embedding_jobs;
DROP TABLE memory_profile_sources;
DROP TABLE memory_profile_paragraphs;
DROP TABLE memory_profiles;

ALTER TABLE personal_memories DROP COLUMN source_conversation_id;
ALTER TABLE personal_memories DROP COLUMN claim_topic;
ALTER TABLE personal_todos DROP COLUMN source_conversation_id;
ALTER TABLE personal_todos DROP COLUMN source_plan_id;
ALTER TABLE browser_sessions DROP COLUMN memory_revision;
