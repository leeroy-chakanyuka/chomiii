-- V17: ordinary chats, one per thing. A chat has one teammate, a routine has a
-- chat of its own, and "always" is the owner's answer for every teammate.
-- Portable across MySQL and PostgreSQL. Each column is added with an empty
-- default and filled before its foreign key checks it, because the two engines
-- have no common way to make an existing column NOT NULL.

-- A chat starts with its first message, so a conversation nobody used is not one.
DELETE FROM bot_threads WHERE last_seq = 0;

ALTER TABLE bot_threads ADD COLUMN bot_id CHAR(36) NOT NULL DEFAULT '';
UPDATE bot_threads SET bot_id = (
    SELECT m.bot_id FROM bot_thread_members m WHERE m.thread_id = bot_threads.id AND m.position = 0
);

-- The chats and routines of a removed teammate belong to the owner's first one.
UPDATE bot_threads SET bot_id = COALESCE(
    (SELECT MIN(b.id) FROM bots b WHERE b.owner_hash = bot_threads.owner_hash AND b.front = TRUE), bot_id)
WHERE bot_id IN (SELECT id FROM bots WHERE archived_at IS NOT NULL);
UPDATE bot_routines SET bot_id = COALESCE(
    (SELECT MIN(b.id) FROM bots b WHERE b.owner_hash = bot_routines.owner_hash AND b.front = TRUE), bot_id)
WHERE bot_id IN (SELECT id FROM bots WHERE archived_at IS NOT NULL);

ALTER TABLE bot_threads ALTER COLUMN bot_id DROP DEFAULT;
ALTER TABLE bot_threads ADD CONSTRAINT bot_threads_bot_fk FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE;
ALTER TABLE bot_threads DROP CONSTRAINT bot_threads_kind_check;
ALTER TABLE bot_threads DROP COLUMN kind;
DROP TABLE bot_thread_members;

-- Made the first time the routine runs. Deleting the chat keeps the routine.
ALTER TABLE bot_routines ADD COLUMN thread_id CHAR(36);
ALTER TABLE bot_routines ADD CONSTRAINT bot_routines_thread_fk
    FOREIGN KEY (thread_id) REFERENCES bot_threads(id) ON DELETE SET NULL;

DELETE FROM bot_rules WHERE id NOT IN (
    SELECT kept FROM (SELECT MIN(id) AS kept FROM bot_rules GROUP BY owner_hash, rule_key) AS one_each
);
ALTER TABLE bot_rules DROP CONSTRAINT bot_rules_bot_fk;
ALTER TABLE bot_rules DROP CONSTRAINT bot_rules_unique;
ALTER TABLE bot_rules DROP COLUMN bot_id;
ALTER TABLE bot_rules ADD CONSTRAINT bot_rules_unique UNIQUE (owner_hash, rule_key);
