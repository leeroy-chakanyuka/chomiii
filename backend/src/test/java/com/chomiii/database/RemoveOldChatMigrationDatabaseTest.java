package com.chomiii.database;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** V16 on a database that was in use: the old chat goes, what the owner saved stays. */
@EnabledIfEnvironmentVariable(named = "CHOMIII_DB_URL", matches = "jdbc:(postgresql|mysql):.*")
class RemoveOldChatMigrationDatabaseTest {
    private static final String OWNER = "a".repeat(64);
    private static final String HASH = "b".repeat(64);
    private static final List<String> GONE = List.of("spoken_slot_choices", "plan_execution_steps", "plan_executions",
            "action_approvals", "tool_traces", "messages", "conversations", "memory_embeddings", "memory_embedding_jobs",
            "memory_profile_sources", "memory_profile_paragraphs", "memory_profiles");
    private final String schema = "old_chat_" + UUID.randomUUID().toString().substring(0, 8);
    private final DriverManagerDataSource database = new DriverManagerDataSource(System.getenv("CHOMIII_DB_URL"),
            System.getenv("CHOMIII_DB_USER"), System.getenv("CHOMIII_DB_PASSWORD"));
    private final JdbcTemplate jdbc = new JdbcTemplate(database);

    @BeforeEach
    void anOldDatabase() {
        to("15").migrate();
    }

    @AfterEach
    void removeIt() {
        to("16").clean();
    }

    @Test
    void theOldChatGoesAndMemoriesAndTodosStay() {
        String chat = id();
        String message = id();
        String plan = id();
        String memory = id();
        String paragraph = id();
        String todo = id();
        insert("browser_sessions (owner_hash, created_at, memory_revision) values (?, now(), 3)", OWNER);
        insert("conversations (id, owner_hash, title, created_at, updated_at) values (?, ?, 'Old', now(), now())", chat, OWNER);
        insert("messages (id, conversation_id, sequence_no, request_id, role, content, status, created_at, "
                + "memory_revision_at_turn) values (?, ?, 1, ?, 'user', 'Hello', 'complete', now(), 3)", message, chat, id());
        insert("plan_executions (id, owner_hash, conversation_id, proposal_json, state, version, created_at, updated_at) "
                + "values (?, ?, ?, '{}', 'PROPOSED', 0, now(), now())", plan, OWNER, chat);
        insert("plan_execution_steps (plan_id, step_id, execution_id, state) values (?, 's1', ?, 'PROPOSED')", plan, id());
        insert("action_approvals (id, owner_hash, conversation_id, request_id, proposal_identity, tool_name, capability, "
                + "effect, arguments_json, arguments_digest, definition_digest, expires_at, status) "
                + "values (?, ?, ?, ?, ?, 'todo_create', 'todo', 'WRITE', '{}', ?, ?, now(), 'PENDING')",
                id(), OWNER, chat, id(), HASH, HASH, HASH);
        insert("tool_traces (id, owner_hash, conversation_id, request_id, tool_name, capability, status, argument_summary, "
                + "result_summary, requested_at) values (?, ?, ?, ?, 'todo_list', 'todo', 'requested', '', '', now())",
                id(), OWNER, chat, id());
        insert("spoken_slot_choices (message_id, owner_hash, conversation_id, memory_revision, activity, local_date, "
                + "local_time, zone_id, captured_at, expires_at) values (?, ?, ?, 3, 'gym', '2026-11-04', '09:00:00', 'UTC', "
                + "now(), now())", message, OWNER, chat);
        insert("personal_memories (id, owner_hash, content, source, status, confidence, source_conversation_id, created_at, "
                + "updated_at, claim_topic) values (?, ?, 'I like green tea', 'conversation_fact', 'active', 0.9, ?, now(), "
                + "now(), 'drinks')", memory, OWNER, chat);
        insert("personal_memories (id, owner_hash, content, source, status, confidence, created_at, updated_at) "
                + "values (?, ?, 'I may like jazz', 'inferred', 'suggested', 0.75, now(), now())", id(), OWNER);
        insert("memory_profiles (owner_hash, updated_at) values (?, now())", OWNER);
        insert("memory_profile_paragraphs (id, owner_hash, owner_memory_revision, content_revision, category, position, "
                + "text, source_count, created_at, updated_at) values (?, ?, 3, 0, 'food', 0, 'Likes tea', 1, now(), now())",
                paragraph, OWNER);
        insert("memory_profile_sources (paragraph_id, memory_id) values (?, ?)", paragraph, memory);
        insert("memory_embedding_jobs (owner_hash, memory_id, model_id, dimensions, configuration, status, next_attempt_at, "
                + "updated_at) values (?, ?, 'm', 1, 'c', 'pending', now(), now())", OWNER, memory);
        insert("memory_embeddings (owner_hash, memory_id, model_id, dimensions, configuration, content_hash, vector_text, "
                + "created_at) values (?, ?, 'm', 1, 'c', ?, '1', now())", OWNER, memory, HASH);
        insert("personal_todos (id, owner_hash, idempotency_key, title, status, source_conversation_id, source_plan_id, "
                + "created_at, updated_at) values (?, ?, ?, 'Buy milk', 'open', ?, ?, now(), now())",
                todo, OWNER, id(), chat, plan);
        assertThat(GONE).allSatisfy(table ->
                assertThat(jdbc.queryForObject("select count(*) from " + in(table), Integer.class)).as(table).isOne());

        to("16").migrate();

        assertThat(jdbc.queryForList("select table_name from information_schema.tables where table_schema = ?",
                String.class, schema)).contains("browser_sessions", "personal_memories", "personal_todos", "bots")
                .doesNotContainAnyElementsOf(GONE);
        assertThat(jdbc.queryForList("select content, status from " + in("personal_memories") + " order by content"))
                .containsExactly(Map.of("content", "I like green tea", "status", "active"),
                        Map.of("content", "I may like jazz", "status", "suggested"));
        assertThat(jdbc.queryForList("select title from " + in("personal_todos") + " where owner_hash = ?",
                String.class, OWNER)).containsExactly("Buy milk");

        jdbc.update("delete from " + in("browser_sessions") + " where owner_hash = ?", OWNER);
        assertThat(jdbc.queryForObject("select count(*) from " + in("personal_memories"), Integer.class))
                .as("deleting the owner still deletes everything").isZero();
    }

    private Flyway to(String version) {
        return Flyway.configure().dataSource(database).schemas(schema).target(version).cleanDisabled(false).load();
    }

    private void insert(String row, Object... values) {
        jdbc.update("insert into " + schema + "." + row, values);
    }

    private String in(String table) {
        return schema + "." + table;
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }
}
