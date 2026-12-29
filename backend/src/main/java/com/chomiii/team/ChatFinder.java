package com.chomiii.team;

import static com.chomiii.team.TeamService.clip;
import static com.chomiii.team.TeamService.first;
import static com.chomiii.team.TeamService.missing;

import com.chomiii.team.RunDtos.Line;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.stream.Stream;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Reads chats for a job: its own, and the owner's other ones when it looks something up. */
@Component
class ChatFinder {
    /** How far back a search looks for words in messages, so it stays quick however much was ever said. */
    static final int CHATS = 200;
    static final int MESSAGES = 100;
    private static final int FOUND = 20;
    private static final int READ = 40;
    private static final int WORDS = 8;

    private final JdbcTemplate jdbc;

    ChatFinder(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    record Found(String id, String title, Instant updatedAt, String snippet) {}
    record Reading(String title, List<Line> lines) {}
    record Said(long seq, Line line) {}

    /** The newest chats whose title, or one of whose recent messages, has all the words. */
    List<Found> find(String owner, String current, String wanted) {
        List<String> words = wanted == null ? List.of()
                : Stream.of(wanted.strip().toLowerCase(Locale.ROOT).split("\\s+")).limit(WORDS).toList();
        List<Object> values = new ArrayList<>();
        String hit = "null";
        if (!words.isEmpty()) {
            hit = "(select m.body from bot_messages m where m.thread_id = t.id and m.seq > t.last_seq - " + MESSAGES
                    + has("m.body", words, values) + " order by m.seq desc limit 1)";
        }
        values.add(owner);
        values.add(current);
        String matches = words.isEmpty() ? "" : "where hit is not null or (1 = 1" + has("title", words, values) + ") ";
        return jdbc.query("select id, title, updated_at, hit, (select l.body from bot_messages l "
                + "where l.thread_id = found.id and l.seq = found.last_seq) as latest from (select t.id, t.title, t.last_seq, "
                + "t.updated_at, " + hit + " as hit from bot_threads t where t.owner_hash = ? and t.id <> ? "
                + "order by t.updated_at desc, t.id limit " + CHATS + ") found " + matches
                + "order by updated_at desc, id limit " + FOUND, (rows, index) -> {
                    String body = rows.getString("hit") == null ? rows.getString("latest") : rows.getString("hit");
                    return new Found(rows.getString("id"), rows.getString("title"),
                            rows.getTimestamp("updated_at").toInstant(), around(body == null ? "" : body, words));
                }, values.toArray());
    }

    Reading read(String owner, String id) {
        String title = first(jdbc.queryForList("select title from bot_threads where id = ? and owner_hash = ?",
                String.class, id, owner));
        if (title == null) throw missing("Chat");
        return new Reading(title, last(id, READ).stream().map(Said::line).toList());
    }

    /** The last messages of a chat, oldest first. */
    List<Said> last(String threadId, int count) {
        List<Said> said = new ArrayList<>(jdbc.query("select m.seq, m.author, b.name, m.body, m.created_at from bot_messages m "
                + "left join bots b on b.id = m.bot_id where m.thread_id = ? order by m.seq desc limit " + count,
                (rows, index) -> {
                    String name = rows.getString("name");
                    String author = "bot".equals(rows.getString("author")) && name != null ? name : rows.getString("author");
                    return new Said(rows.getLong("seq"), new Line(author, clip(rows.getString("body"), 4_000),
                            rows.getTimestamp("created_at").toInstant()));
                }, threadId));
        Collections.reverse(said);
        return said;
    }

    private static String has(String column, List<String> words, List<Object> values) {
        for (String word : words) {
            values.add("%" + word.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%");
        }
        return (" and lower(" + column + ") like ? escape '!'").repeat(words.size());
    }

    /** One line of the message, from a little before the first word that was found. */
    private static String around(String body, List<String> words) {
        String line = body.strip().replaceAll("\\s+", " ");
        int at = words.isEmpty() ? 0 : Math.max(0, line.toLowerCase(Locale.ROOT).indexOf(words.get(0)) - 60);
        int start = at == 0 ? 0 : line.indexOf(' ', at) + 1;
        return (start == 0 ? "" : "…") + clip(line.substring(start), 200);
    }
}
