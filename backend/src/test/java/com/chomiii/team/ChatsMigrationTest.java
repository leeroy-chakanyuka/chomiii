package com.chomiii.team;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

/** V17 on a database that was already in use, in a schema of its own. */
@EnabledIfEnvironmentVariable(named = "CHOMIII_DB_URL", matches = "jdbc:(postgresql|mysql):.*")
class ChatsMigrationTest {
    private static final Timestamp THEN = Timestamp.from(Instant.parse("2026-12-01T08:00:00Z"));
    private final String schema = "chats_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    private final String owner = "a".repeat(64);
    private final String other = "b".repeat(64);
    private Connection connection;
    private JdbcTemplate jdbc;

    @BeforeEach
    void fillTheOldSchema() throws Exception {
        flyway("15").migrate();
        connection = DriverManager.getConnection(System.getenv("CHOMIII_DB_URL"), System.getenv("CHOMIII_DB_USER"),
                System.getenv("CHOMIII_DB_PASSWORD"));
        // One of these two names the schema in PostgreSQL, the other in MySQL.
        connection.setSchema(schema);
        connection.setCatalog(schema);
        jdbc = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
        for (String each : new String[] {owner, other}) {
            jdbc.update("insert into browser_sessions (owner_hash, created_at) values (?, ?)", each, THEN);
        }
        bot(owner, "front", true, false);
        bot(owner, "scout", false, false);
        bot(owner, "gone", false, true);
        bot(other, "theirs", true, false);
    }

    @AfterEach
    void drop() throws Exception {
        connection.close();
        flyway("17").clean();
    }

    @Test
    void everyConversationBecomesAChatWithOneTeammateAndKeepsItsMessages() {
        thread("dm-front", "dm", "chomiii", 2, "front");
        thread("dm-gone", "dm", "Gone", 1, "gone");
        thread("group", "group", "Trip", 2, "scout", "front");
        thread("unused", "dm", "Scout", 0, "scout");
        jdbc.update("insert into bot_runs (id, owner_hash, thread_id, bot_id, status, origin, goal, start_seq, depth, "
                + "attempts, cancel_requested, created_at) values ('run', ?, 'dm-front', 'front', 'done', 'message', 'x', "
                + "1, 0, 1, ?, ?)", owner, false, THEN);

        flyway("17").migrate();

        assertThat(jdbc.queryForList("select concat(trim(id), ':', trim(bot_id), ':', title, ':', last_seq) "
                + "from bot_threads order by id", String.class))
                .as("the group keeps its first teammate, a removed teammate's chat goes to chomiii, "
                        + "and a chat where nothing was ever said is not a chat")
                .containsExactly("dm-front:front:chomiii:2", "dm-gone:front:Gone:1", "group:scout:Trip:2");
        assertThat(jdbc.queryForObject("select count(*) from bot_messages", Integer.class)).isEqualTo(5);
        assertThat(jdbc.queryForObject("select count(*) from bot_runs", Integer.class)).isEqualTo(1);
        assertThatThrownBy(() -> jdbc.update("insert into bot_threads (id, owner_hash, title, last_seq, created_at, "
                + "updated_at) values ('x', ?, 'No teammate', 0, ?, ?)", owner, THEN, THEN))
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void anAlwaysCountsOnceForTheOwner() {
        rule("r1", owner, "front", "calendar.own");
        rule("r2", owner, "scout", "calendar.own");
        rule("r3", owner, "scout", "browser:shop.example");
        rule("r4", other, "theirs", "calendar.own");

        flyway("17").migrate();

        assertThat(jdbc.queryForList("select rule_key from bot_rules where owner_hash = ? order by rule_key", String.class, owner))
                .containsExactly("browser:shop.example", "calendar.own");
        assertThat(jdbc.queryForList("select rule_key from bot_rules where owner_hash = ?", String.class, other))
                .containsExactly("calendar.own");
        assertThatThrownBy(() -> jdbc.update("insert into bot_rules (id, owner_hash, rule_key, created_at) "
                + "values ('r5', ?, 'calendar.own', ?)", owner, THEN)).isInstanceOf(DataAccessException.class);
    }

    @Test
    void routinesStayAndTheirChatMayBeDeleted() {
        thread("dm-front", "dm", "chomiii", 1, "front");
        routine("mine", "front", true);
        routine("orphan", "gone", false);

        flyway("17").migrate();

        assertThat(jdbc.queryForList("select trim(bot_id) from bot_routines order by id", String.class))
                .containsExactly("front", "front");
        jdbc.update("update bot_routines set thread_id = 'dm-front' where id = 'mine'");
        jdbc.update("delete from bot_threads where id = 'dm-front'");
        assertThat(jdbc.queryForObject("select count(*) from bot_routines where thread_id is null", Integer.class)).isEqualTo(2);
    }

    private Flyway flyway(String target) {
        return Flyway.configure().dataSource(System.getenv("CHOMIII_DB_URL"), System.getenv("CHOMIII_DB_USER"),
                System.getenv("CHOMIII_DB_PASSWORD")).schemas(schema).target(target).cleanDisabled(false).load();
    }

    private void bot(String owner, String id, boolean front, boolean archived) {
        jdbc.update("insert into bots (id, owner_hash, name, job, colour, front, created_at, archived_at) "
                + "values (?, ?, ?, 'Helps', 'green', ?, ?, ?)", id, owner, id, front, THEN, archived ? THEN : null);
    }

    private void thread(String id, String kind, String title, int messages, String... members) {
        jdbc.update("insert into bot_threads (id, owner_hash, kind, title, last_seq, created_at, updated_at) "
                + "values (?, ?, ?, ?, ?, ?, ?)", id, owner, kind, title, messages, THEN, THEN);
        for (int position = 0; position < members.length; position++) {
            jdbc.update("insert into bot_thread_members (thread_id, bot_id, position) values (?, ?, ?)",
                    id, members[position], position);
        }
        for (int seq = 1; seq <= messages; seq++) {
            jdbc.update("insert into bot_messages (id, thread_id, seq, author, dedupe_key, body, created_at) "
                    + "values (?, ?, ?, 'user', ?, 'Hello', ?)", id + seq, id, seq, "k" + seq, THEN);
        }
    }

    private void rule(String id, String owner, String bot, String key) {
        jdbc.update("insert into bot_rules (id, owner_hash, bot_id, rule_key, created_at) values (?, ?, ?, ?, ?)",
                id, owner, bot, key, THEN);
    }

    private void routine(String id, String bot, boolean enabled) {
        jdbc.update("insert into bot_routines (id, owner_hash, bot_id, title, instruction, cron, timezone, enabled, created_at) "
                + "values (?, ?, ?, 'Morning', 'Brief me', '0 7 * * *', 'UTC', ?, ?)", id, owner, bot, enabled, THEN);
    }
}
