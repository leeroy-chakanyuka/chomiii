package com.chomiii.team;

import com.chomiii.chat.ChatApiException;
import com.chomiii.team.RunDtos.BotView;
import com.chomiii.team.RunDtos.PersonView;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Teammates, chats, answers and what the assistant keeps for the owner. In code a chat is a thread. */
@Service
public class TeamService {
    static final int MAX_BOTS = 30;
    static final int MAX_PEOPLE = 300;
    static final int MAX_ROUTINES = 50;
    static final int MAX_SKILLS = 100;
    /** Chats in the list at once. All of them are sent again on every live change. */
    private static final int CHATS = 50;
    private static final int PAGE = 80;
    private static final int TITLE = 60;
    private static final Pattern YES = Pattern.compile(
            "(yes|yep|yeah|yes please|y|ok|okay|sure|do it|go ahead|go for it|please do|sounds good)[.! ]*");
    private static final Pattern NO = Pattern.compile("(no|nope|nah|no thanks|n|don't|dont|not now|not today)[.! ]*");
    static final String FRONT_JOB = """
            You are the person's own assistant and their first stop for anything. Look after their day: \
            calendar, email, messages, errands and orders. When a teammate is better placed for a job, \
            hand it to them and report back. Protect their time and energy, and keep it short.""";

    private final JdbcTemplate jdbc;
    private final Switchboard switchboard;
    private final ObjectMapper json;

    public TeamService(JdbcTemplate jdbc, Switchboard switchboard, ObjectMapper json) {
        this.jdbc = jdbc;
        this.switchboard = switchboard;
        this.json = json;
    }

    // ---- what the web page reads -------------------------------------------

    public record Last(String author, String text, Instant at) {}
    public record ThreadView(String id, String title, String botId, Last last, String activity) {}
    public record ThreadPage(List<ThreadView> threads, boolean more) {}
    public record AskView(String id, String runId, String botId, String threadId, String batchId, String kind,
            String title, String detail, List<String> choices, boolean canAlways, String status, String answer,
            Instant createdAt) {}
    public record ComputerView(boolean paired, String name, boolean online, String version, Object details) {}
    public record State(long revision, List<BotView> bots, List<ThreadView> threads, boolean more, List<AskView> asks,
            ComputerView computer) {}
    public record MessageView(String id, long seq, String author, String botId, String runId, String text, Instant at) {}
    public record StepView(int seq, String tool, String label, String state) {}
    public record RunView(String id, String botId, String origin, String status, String goal, Instant createdAt,
            List<StepView> steps) {}
    public record ThreadDetail(ThreadView thread, List<MessageView> messages, List<RunView> runs, List<AskView> asks,
            boolean more) {}

    static final RowMapper<BotView> BOT = (rows, index) -> new BotView(rows.getString("id"), rows.getString("name"),
            rows.getString("job"), rows.getString("colour"), rows.getString("model"), rows.getBoolean("front"));
    static final RowMapper<PersonView> PERSON = (rows, index) -> new PersonView(rows.getString("id"),
            rows.getString("name"), rows.getString("relation"), rows.getString("email"), rows.getString("phone"),
            rows.getString("notes"), rows.getBoolean("flexible"), rows.getBoolean("trusted"));
    private static final String ASK_SQL = "select a.*, r.bot_id, r.thread_id from bot_asks a "
            + "join bot_runs r on r.id = a.run_id where a.owner_hash = ? and ";
    private static final String NEWEST_FIRST = "order by t.updated_at desc, t.id";

    public State state(String owner) {
        return state(owner, null);
    }

    /** The newest chats, and any older one that is busy, needs the owner, or is being watched. */
    @Transactional(readOnly = true)
    public State state(String owner, String watched) {
        // Read the revision first: a change during these reads then shows as newer.
        Switchboard.Changes now = switchboard.now(owner);
        List<BotView> bots = bots(owner);
        List<AskView> asks = jdbc.query(ASK_SQL + "a.status = 'pending' order by a.created_at", this::ask, owner);
        Map<String, String> activity = activity(owner);
        ThreadPage newest = newest(owner, activity, "");
        Set<String> alsoShown = new LinkedHashSet<>(activity.keySet());
        asks.forEach(ask -> alsoShown.add(ask.threadId()));
        if (watched != null) alsoShown.add(watched);
        newest.threads().forEach(thread -> alsoShown.remove(thread.id()));
        List<ThreadView> threads = new ArrayList<>(newest.threads());
        if (!alsoShown.isEmpty()) {
            threads.addAll(threads(owner, activity, "and t.id in (" + marks(alsoShown.size()) + ") " + NEWEST_FIRST,
                    alsoShown.toArray()));
        }
        return new State(now.revision(), bots, threads, newest.more(), asks, computer(owner, now));
    }

    List<BotView> bots(String owner) {
        return jdbc.query("select * from bots where owner_hash = ? and archived_at is null order by created_at, id",
                BOT, owner);
    }

    private ComputerView computer(String owner, Switchboard.Changes now) {
        String name = first(jdbc.queryForList("select name from computers where owner_hash = ?", String.class, owner));
        var status = now.computer();
        return new ComputerView(name != null, name, name != null && now.online(),
                status == null ? null : status.version(), status == null ? null : status.details());
    }

    /** Older chats, from the last message of the oldest one already shown. */
    @Transactional(readOnly = true)
    public ThreadPage threads(String owner, Instant before) {
        return newest(owner, activity(owner), "and t.updated_at < ? ", at(before));
    }

    private ThreadPage newest(String owner, Map<String, String> activity, String which, Object... values) {
        List<ThreadView> found = threads(owner, activity, which + NEWEST_FIRST + " limit " + (CHATS + 1), values);
        return found.size() > CHATS ? new ThreadPage(found.subList(0, CHATS), true) : new ThreadPage(found, false);
    }

    private List<ThreadView> threads(String owner, Map<String, String> activity, String which, Object... values) {
        return jdbc.query("select t.id, t.title, t.bot_id, m.author, substring(m.body, 1, 200) as body, m.created_at "
                + "from bot_threads t left join bot_messages m on m.thread_id = t.id and m.seq = t.last_seq "
                + "where t.owner_hash = ? " + which, (rows, index) -> {
                    String id = rows.getString("id");
                    Last last = rows.getString("author") == null ? null : new Last(rows.getString("author"),
                            clip(rows.getString("body"), 140), rows.getTimestamp("created_at").toInstant());
                    return new ThreadView(id, rows.getString("title"), rows.getString("bot_id"), last, activity.get(id));
                }, append(new Object[] {owner}, values));
    }

    /** What the open jobs of each chat are doing. */
    private Map<String, String> activity(String owner) {
        Map<String, String> activity = new HashMap<>();
        jdbc.query("select thread_id, status from bot_runs where owner_hash = ? "
                + "and status in ('queued', 'running', 'waiting')",
                rows -> { activity.merge(rows.getString(1), rows.getString(2), TeamService::busier); }, owner);
        return activity;
    }

    private static String busier(String left, String right) {
        if ("waiting".equals(left) || "waiting".equals(right)) return "waiting";
        return "running".equals(left) || "running".equals(right) ? "running" : "queued";
    }

    @Transactional(readOnly = true)
    public ThreadDetail thread(String owner, String threadId, Long before) {
        ThreadView thread = first(threads(owner, activity(owner), "and t.id = ?", threadId));
        if (thread == null) throw missing("Chat");
        List<MessageView> messages = new ArrayList<>(jdbc.query(
                "select * from bot_messages where thread_id = ? and seq < ? order by seq desc limit " + (PAGE + 1),
                (rows, index) -> new MessageView(rows.getString("id"), rows.getLong("seq"), rows.getString("author"),
                        rows.getString("bot_id"), rows.getString("run_id"), rows.getString("body"),
                        rows.getTimestamp("created_at").toInstant()),
                threadId, before == null ? Long.MAX_VALUE : before));
        boolean more = messages.size() > PAGE;
        if (more) messages.remove(messages.size() - 1);
        Collections.reverse(messages);
        Map<String, List<StepView>> steps = new LinkedHashMap<>();
        List<RunView> runs = new ArrayList<>(jdbc.query("select id, bot_id, origin, status, goal, created_at "
                + "from bot_runs where thread_id = ? order by created_at desc, id limit 20", (rows, index) -> {
                    String id = rows.getString("id");
                    steps.put(id, new ArrayList<>());
                    return new RunView(id, rows.getString("bot_id"), rows.getString("origin"), rows.getString("status"),
                            clip(rows.getString("goal"), 300), rows.getTimestamp("created_at").toInstant(),
                            steps.get(id));
                }, threadId));
        Collections.reverse(runs);
        if (!runs.isEmpty()) {
            jdbc.query("select * from bot_steps where run_id in (" + marks(runs.size()) + ") order by run_id, seq",
                    rows -> {
                        steps.get(rows.getString("run_id")).add(new StepView(rows.getInt("seq"),
                                rows.getString("tool"), rows.getString("label"), rows.getString("state")));
                    }, runs.stream().map(RunView::id).toArray());
        }
        List<AskView> asks = jdbc.query(ASK_SQL + "r.thread_id = ? order by a.created_at desc, a.id limit 60",
                this::ask, owner, threadId);
        Collections.reverse(asks);
        return new ThreadDetail(thread, messages, runs, asks, more);
    }

    private AskView ask(ResultSet rows, int index) throws SQLException {
        return new AskView(rows.getString("id"), rows.getString("run_id"), rows.getString("bot_id"),
                rows.getString("thread_id"), rows.getString("batch_id"), rows.getString("kind"),
                rows.getString("title"), rows.getString("detail"), choices(rows.getString("choices")),
                rows.getBoolean("can_always"), rows.getString("status"), rows.getString("answer"),
                rows.getTimestamp("created_at").toInstant());
    }

    private List<String> choices(String stored) {
        try {
            return List.of(json.readValue(stored, String[].class));
        } catch (JsonProcessingException unreadable) {
            return List.of();
        }
    }

    // ---- teammates ---------------------------------------------------------

    public record BotForm(String name, String job, String colour, String model) {}

    /** First visit: the owner starts with one teammate, chomiii itself. */
    @Transactional
    public void begin(String owner) {
        lockOwner(owner);
        Integer count = jdbc.queryForObject("select count(*) from bots where owner_hash = ?", Integer.class, owner);
        if (count != null && count > 0) return;
        insertBot(owner, new BotForm("chomiii", FRONT_JOB, "green", null), true);
        switchboard.pageChanged(owner);
    }

    @Transactional
    public String createBot(String owner, BotForm form) {
        lockOwner(owner);
        List<BotView> current = bots(owner);
        if (current.size() >= MAX_BOTS) throw conflict("You have the most teammates this version supports.");
        BotForm clean = clean(form);
        if (current.stream().anyMatch(bot -> bot.name().equalsIgnoreCase(clean.name()))) {
            throw conflict("You already have a teammate with that name.");
        }
        String bot = insertBot(owner, clean, false);
        switchboard.workChanged(owner);
        return bot;
    }

    @Transactional
    public void updateBot(String owner, String id, BotForm form) {
        lockOwner(owner);
        BotForm clean = clean(form);
        if (bots(owner).stream().anyMatch(bot -> !bot.id().equals(id) && bot.name().equalsIgnoreCase(clean.name()))) {
            throw conflict("You already have a teammate with that name.");
        }
        changed(jdbc.update("update bots set name = ?, job = ?, colour = ?, model = ? "
                + "where id = ? and owner_hash = ? and archived_at is null",
                clean.name(), clean.job(), clean.colour(), clean.model(), id, owner), "Teammate");
        switchboard.workChanged(owner);
    }

    /** What a teammate leaves behind goes to chomiii: its chats go on, its routines wait to be switched on again. */
    @Transactional
    public void archiveBot(String owner, String id) {
        if (teammate(owner, id).front()) throw conflict("chomiii is your first teammate and stays. You can change its job instead.");
        String front = teammate(owner, null).id();
        jdbc.update("update bots set archived_at = ? where id = ?", at(Instant.now()), id);
        jdbc.update("update bot_threads set bot_id = ? where bot_id = ?", front, id);
        jdbc.update("update bot_routines set bot_id = ?, enabled = ?, next_run_at = null where bot_id = ?", front, false, id);
        for (String run : jdbc.queryForList("select id from bot_runs where bot_id = ? "
                + "and status in ('queued', 'running', 'waiting')", String.class, id)) {
            cancelRun(owner, run);
        }
        switchboard.workChanged(owner);
    }

    /** One of the owner's teammates. Without an id it is chomiii. */
    private BotView teammate(String owner, String id) {
        return bots(owner).stream().filter(bot -> id == null ? bot.front() : bot.id().equals(id)).findFirst()
                .orElseThrow(() -> missing("Teammate"));
    }

    private String insertBot(String owner, BotForm form, boolean front) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into bots (id, owner_hash, name, job, colour, model, front, created_at) "
                + "values (?, ?, ?, ?, ?, ?, ?, ?)", id, owner, form.name(), form.job().strip(), form.colour(),
                form.model(), front, at(Instant.now()));
        return id;
    }

    private static BotForm clean(BotForm form) {
        String name = text(form.name(), "Name", 40);
        if (!name.matches("[\\p{L}\\p{N}][\\p{L}\\p{N} _.-]*")) throw bad("Use letters and numbers in the name.");
        String colour = form.colour() == null || !form.colour().matches("[a-z]{3,20}") ? "green" : form.colour();
        return new BotForm(name, text(form.job(), "Job", 4000), colour, optional(form.model(), "Model", 120));
    }

    // ---- chats -------------------------------------------------------------

    /**
     * Starts a chat with its first message. The page makes the id, so asking again
     * after a lost reply finds the same chat.
     */
    @Transactional
    public void start(String owner, String id, String botId, String body) {
        String said = text(body, "Message", 8_000);
        lockOwner(owner);
        if (!jdbc.queryForList("select id from bot_threads where id = ? and owner_hash = ?", String.class, id, owner).isEmpty()) {
            return;
        }
        String bot = teammate(owner, botId).id();
        insertThread(owner, id, bot, titleOf(said));
        long seq = say(id, "user", null, null, null, "user:" + id, said);
        queueRun(owner, id, bot, "message", said, seq, null, null, 0);
        switchboard.workChanged(owner);
    }

    void insertThread(String owner, String id, String botId, String title) {
        Timestamp now = at(Instant.now());
        try {
            jdbc.update("insert into bot_threads (id, owner_hash, bot_id, title, last_seq, created_at, updated_at) "
                    + "values (?, ?, ?, ?, 0, ?, ?)", id, owner, botId, title, now, now);
        } catch (DuplicateKeyException somebodyElses) {
            throw missing("Chat");
        }
    }

    /** The first message on one line, cut at the end of a word. */
    static String titleOf(String said) {
        String line = said.strip().replaceAll("\\s+", " ");
        if (line.length() <= TITLE) return line;
        int space = line.lastIndexOf(' ', TITLE - 1);
        // A long link right after a short word would leave next to nothing.
        return space < TITLE / 2 ? clip(line, TITLE) : line.substring(0, space) + "…";
    }

    @Transactional
    public void rename(String owner, String id, String title) {
        changed(jdbc.update("update bot_threads set title = ? where id = ? and owner_hash = ?",
                text(title, "Title", 80).replaceAll("\\s+", " "), id, owner), "Chat");
        switchboard.pageChanged(owner);
    }

    /** Takes everything in the chat along. A computer still working on it is told that the job is gone. */
    @Transactional
    public void delete(String owner, String id) {
        lockThread(owner, id);
        jdbc.update("delete from bot_threads where id = ?", id);
        switchboard.workChanged(owner);
    }

    // ---- messages ----------------------------------------------------------

    /** Posts what the owner said. It may answer an open question, join the open job, or start a new one. */
    @Transactional
    public MessageView post(String owner, String threadId, String body, String key) {
        String said = text(body, "Message", 8_000);
        String bot = lockThread(owner, threadId);
        var repeated = jdbc.queryForList("select seq from bot_messages where thread_id = ? and dedupe_key = ?",
                Long.class, threadId, "user:" + key);
        if (!repeated.isEmpty()) return message(threadId, repeated.get(0));
        String answered = answerByText(owner, threadId, said);
        long seq = say(threadId, "user", null, null, answered, "user:" + key, said);
        if (answered == null && !isWorking(threadId)) {
            queueRun(owner, threadId, bot, "message", said, seq, null, null, 0);
        }
        switchboard.workChanged(owner);
        return message(threadId, seq);
    }

    /** Whether a job is open that will read a new message. A helping teammate or a job being stopped will not. */
    private boolean isWorking(String threadId) {
        Integer open = jdbc.queryForObject("select count(*) from bot_runs where thread_id = ? and parent_run_id is null "
                + "and cancel_requested = ? and status in ('queued', 'running', 'waiting')", Integer.class, threadId, false);
        return open != null && open > 0;
    }

    private String answerByText(String owner, String threadId, String said) {
        List<AskView> open = jdbc.query(ASK_SQL + "r.thread_id = ? and a.status = 'pending' order by a.created_at desc",
                this::ask, owner, threadId);
        var question = open.stream().filter(ask -> "question".equals(ask.kind())).findFirst();
        if (question.isPresent()) {
            decide(owner, List.of(question.get().id()), "answered", said);
            return question.get().id();
        }
        String plain = said.strip().toLowerCase(Locale.ROOT);
        boolean yes = YES.matcher(plain).matches();
        if (!yes && !NO.matcher(plain).matches()) return null;
        // Buying needs the button.
        if (yes) open = open.stream().filter(ask -> !"spend".equals(ask.kind())).toList();
        // A short word can only mean one thing when everything it could answer was asked together.
        if (open.stream().map(ask -> ask.runId() + ask.batchId()).distinct().count() != 1) return null;
        if (open.stream().anyMatch(ask -> "takeover".equals(ask.kind()))) return null;
        decide(owner, open.stream().map(AskView::id).toList(), yes ? "once" : "denied", null);
        return open.get(0).id();
    }

    /** Appends a message. Returns its sequence number, or the earlier one for a repeated key. */
    long say(String threadId, String author, String botId, String runId, String askId, String key, String body) {
        Instant now = Instant.now();
        jdbc.update("update bot_threads set last_seq = last_seq + 1, updated_at = ? where id = ?", at(now), threadId);
        var earlier = jdbc.queryForList("select seq from bot_messages where thread_id = ? and dedupe_key = ?",
                Long.class, threadId, key);
        if (!earlier.isEmpty()) {
            jdbc.update("update bot_threads set last_seq = last_seq - 1 where id = ?", threadId);
            return earlier.get(0);
        }
        long seq = jdbc.queryForObject("select last_seq from bot_threads where id = ?", Long.class, threadId);
        jdbc.update("insert into bot_messages (id, thread_id, seq, author, bot_id, run_id, ask_id, dedupe_key, body, "
                + "created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", UUID.randomUUID().toString(), threadId, seq,
                author, botId, runId, askId, key, body, at(now));
        return seq;
    }

    private MessageView message(String threadId, long seq) {
        return jdbc.queryForObject("select * from bot_messages where thread_id = ? and seq = ?",
                (rows, index) -> new MessageView(rows.getString("id"), rows.getLong("seq"), rows.getString("author"),
                        rows.getString("bot_id"), rows.getString("run_id"), rows.getString("body"),
                        rows.getTimestamp("created_at").toInstant()), threadId, seq);
    }

    String queueRun(String owner, String threadId, String botId, String origin, String goal, long startSeq,
            String parentRun, String parentCall, int depth) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into bot_runs (id, owner_hash, thread_id, bot_id, status, origin, goal, start_seq, "
                + "parent_run_id, parent_call_id, depth, attempts, cancel_requested, created_at) "
                + "values (?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, 0, ?, ?)", id, owner, threadId, botId, origin, goal,
                startSeq, parentRun, parentCall, depth, false, at(Instant.now()));
        return id;
    }

    @Transactional
    public void cancelRun(String owner, String runId) {
        String status = first(jdbc.queryForList("select status from bot_runs where id = ? and owner_hash = ? for update",
                String.class, runId, owner));
        if (status == null) throw missing("Run");
        if (List.of("done", "failed", "cancelled").contains(status)) return;
        jdbc.update("update bot_runs set cancel_requested = ? where id = ?", true, runId);
        jdbc.update("update bot_asks set status = 'closed', decided_at = ? where run_id = ? and status = 'pending'",
                at(Instant.now()), runId);
        if ("queued".equals(status) || !switchboard.now(owner).online()) {
            jdbc.update("update bot_runs set status = 'cancelled', finished_at = ? where id = ?",
                    at(Instant.now()), runId);
        }
        for (String child : jdbc.queryForList("select id from bot_runs where parent_run_id = ?", String.class, runId)) {
            cancelRun(owner, child);
        }
        switchboard.workChanged(owner);
    }

    // ---- answers -----------------------------------------------------------

    /** once, always, denied for permission; answered for questions and take-overs. */
    @Transactional
    public void decide(String owner, List<String> askIds, String decision, String answer) {
        if (askIds == null || askIds.isEmpty() || askIds.size() > 50) throw bad("Nothing to answer.");
        for (String askId : askIds) {
            AskView ask = first(jdbc.query(ASK_SQL + "a.id = ? for update", this::ask, owner, askId));
            if (ask == null) throw missing("Request");
            if (!"pending".equals(ask.status())) throw conflict("That was already answered.");
            boolean allowed = switch (decision == null ? "" : decision) {
                case "once" -> "approval".equals(ask.kind()) || "spend".equals(ask.kind());
                case "always" -> "approval".equals(ask.kind()) && ask.canAlways();
                case "denied" -> true;
                case "answered" -> "question".equals(ask.kind()) || "takeover".equals(ask.kind());
                default -> false;
            };
            if (!allowed) throw bad("That answer does not fit this request.");
            String reply = "answered".equals(decision) && "question".equals(ask.kind())
                    ? text(answer, "Answer", 2_000) : optional(answer, "Answer", 2_000);
            jdbc.update("update bot_asks set status = ?, answer = ?, decided_at = ? where id = ?",
                    decision, reply, at(Instant.now()), askId);
            if ("always".equals(decision)) remember(owner, ask);
            Integer open = jdbc.queryForObject("select count(*) from bot_asks where run_id = ? and status = 'pending'",
                    Integer.class, ask.runId());
            if (open != null && open == 0) {
                jdbc.update("update bot_runs set status = 'running' where id = ? and status = 'waiting'", ask.runId());
            }
        }
        switchboard.workChanged(owner);
    }

    private void remember(String owner, AskView ask) {
        String key = jdbc.queryForObject("select rule_key from bot_asks where id = ?", String.class, ask.id());
        if (key == null) return;
        if (key.startsWith("person:")) {
            jdbc.update("update people set trusted = ?, updated_at = ? where id = ? and owner_hash = ?",
                    true, at(Instant.now()), key.substring(7), owner);
            return;
        }
        if (!isStanding(owner, key)) {
            jdbc.update("insert into bot_rules (id, owner_hash, rule_key, created_at) values (?, ?, ?, ?)",
                    UUID.randomUUID().toString(), owner, key, at(Instant.now()));
        }
    }

    /** Whether the owner once answered "always" to this. */
    boolean isStanding(String owner, String key) {
        Integer found = key.startsWith("person:")
                ? jdbc.queryForObject("select count(*) from people where owner_hash = ? and id = ? and trusted = ?",
                        Integer.class, owner, key.substring(7), true)
                : jdbc.queryForObject("select count(*) from bot_rules where owner_hash = ? and rule_key = ?",
                        Integer.class, owner, key);
        return found != null && found > 0;
    }

    public record RuleView(String id, String label) {}

    /** Everything the owner once answered "always" to, the people they trust included. */
    @Transactional(readOnly = true)
    public List<RuleView> rules(String owner) {
        List<RuleView> rules = new ArrayList<>(jdbc.query("select id, rule_key from bot_rules where owner_hash = ? "
                + "order by created_at, id", (rows, index) -> new RuleView(rows.getString(1), label(rows.getString(2))), owner));
        people(owner).stream().filter(PersonView::trusted)
                .forEach(person -> rules.add(new RuleView(person.id(), "Write to " + person.name())));
        return rules;
    }

    static String label(String key) {
        if (key.equals("calendar.own")) return "Change your own calendar";
        if (key.startsWith("browser:")) return "Click and type on " + key.substring(8);
        if (key.startsWith("browser.press:")) return "Press buttons like Send or Book on " + key.substring(14);
        if (key.matches("mcp:[^.]+\\..+")) return "Use " + key.substring(4).replaceFirst("\\.", ": ");
        return key;
    }

    @Transactional
    public void forgetRule(String owner, String id) {
        if (jdbc.update("delete from bot_rules where id = ? and owner_hash = ?", id, owner) > 0) return;
        changed(jdbc.update("update people set trusted = ?, updated_at = ? where id = ? and owner_hash = ? and trusted = ?",
                false, at(Instant.now()), id, owner, true), "Permission");
    }

    // ---- people ------------------------------------------------------------

    public record PersonForm(String name, String relation, String email, String phone, String notes,
            boolean flexible, boolean trusted) {}

    @Transactional(readOnly = true)
    public List<PersonView> people(String owner) {
        return jdbc.query("select * from people where owner_hash = ? order by name", PERSON, owner);
    }

    @Transactional
    public PersonView savePerson(String owner, String id, PersonForm form) {
        lockOwner(owner);
        String name = text(form.name(), "Name", 80);
        String email = optional(form.email(), "Email", 254);
        if (email != null && !email.matches("[^@\\s,;<>\"]+@[^@\\s,;<>\"]+\\.[^@\\s,;<>\"]+")) {
            throw bad("Check the email address.");
        }
        String phone = optional(form.phone(), "Phone", 40);
        if (phone != null) {
            phone = phone.replaceAll("[\\s()-]", "");
            if (!phone.matches("\\+[1-9][0-9]{6,14}")) {
                throw bad("Write the phone number with its country code, like +27 82 000 0000.");
            }
        }
        List<PersonView> people = people(owner);
        if (people.stream().anyMatch(person -> !person.id().equals(id) && person.name().equalsIgnoreCase(name))) {
            throw conflict("You already have someone with that name.");
        }
        Object[] values = {name, optional(form.relation(), "Relation", 80), email, phone,
                optional(form.notes(), "Notes", 500), form.flexible(), form.trusted(), at(Instant.now())};
        String saved = id;
        if (id == null) {
            if (people.size() >= MAX_PEOPLE) throw conflict("Your people list is full.");
            saved = UUID.randomUUID().toString();
            jdbc.update("insert into people (name, relation, email, phone, notes, flexible, trusted, updated_at, "
                    + "created_at, id, owner_hash) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    append(values, at(Instant.now()), saved, owner));
        } else {
            changed(jdbc.update("update people set name = ?, relation = ?, email = ?, phone = ?, notes = ?, "
                    + "flexible = ?, trusted = ?, updated_at = ? where id = ? and owner_hash = ?",
                    append(values, id, owner)), "Person");
        }
        switchboard.workChanged(owner);
        return jdbc.queryForObject("select * from people where id = ?", PERSON, saved);
    }

    @Transactional
    public void deletePerson(String owner, String id) {
        changed(jdbc.update("delete from people where id = ? and owner_hash = ?", id, owner), "Person");
        switchboard.workChanged(owner);
    }

    // ---- routines ----------------------------------------------------------

    public record RoutineForm(String botId, String title, String instruction, String cron, String timezone,
            boolean enabled) {}
    public record RoutineView(String id, String botId, String title, String instruction, String cron, String timezone,
            boolean enabled, Instant nextRunAt, Instant lastRunAt) {}

    @Transactional(readOnly = true)
    public List<RoutineView> routines(String owner) {
        return jdbc.query("select * from bot_routines where owner_hash = ? order by created_at", (rows, index) ->
                new RoutineView(rows.getString("id"), rows.getString("bot_id"), rows.getString("title"),
                        rows.getString("instruction"), rows.getString("cron"), rows.getString("timezone"),
                        rows.getBoolean("enabled"), instant(rows, "next_run_at"), instant(rows, "last_run_at")), owner);
    }

    @Transactional
    public String saveRoutine(String owner, String id, RoutineForm form) {
        lockOwner(owner);
        teammate(owner, form.botId());
        String title = text(form.title(), "Title", 80);
        String instruction = text(form.instruction(), "Instruction", 4_000);
        String cron = text(form.cron(), "Schedule", 60).replaceAll("\\s+", " ");
        ZoneId zone = zone(form.timezone());
        Instant next = next(cron, zone, Instant.now());
        Timestamp due = form.enabled() ? at(next) : null;
        if (id == null) {
            Integer count = jdbc.queryForObject("select count(*) from bot_routines where owner_hash = ?",
                    Integer.class, owner);
            if (count != null && count >= MAX_ROUTINES) throw conflict("You have the most routines this version supports.");
            id = UUID.randomUUID().toString();
            jdbc.update("insert into bot_routines (id, owner_hash, bot_id, title, instruction, cron, timezone, enabled, "
                    + "next_run_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, owner, form.botId(), title,
                    instruction, cron, zone.getId(), form.enabled(), due, at(Instant.now()));
        } else {
            String routine = id;
            RoutineView known = routines(owner).stream().filter(item -> item.id().equals(routine)).findFirst()
                    .orElseThrow(() -> missing("Routine"));
            // Only a new time may move the next run. It could be due this very second.
            if (form.enabled() && known.enabled() && known.nextRunAt() != null && cron.equals(known.cron())
                    && zone.getId().equals(known.timezone())) due = at(known.nextRunAt());
            changed(jdbc.update("update bot_routines set bot_id = ?, title = ?, instruction = ?, cron = ?, "
                    + "timezone = ?, enabled = ?, next_run_at = ? where id = ? and owner_hash = ?", form.botId(), title,
                    instruction, cron, zone.getId(), form.enabled(), due, id, owner), "Routine");
        }
        switchboard.workChanged(owner);
        return id;
    }

    @Transactional
    public void deleteRoutine(String owner, String id) {
        changed(jdbc.update("delete from bot_routines where id = ? and owner_hash = ?", id, owner), "Routine");
        switchboard.workChanged(owner);
    }

    /** Next run for a five-field cron line. Refuses schedules tighter than five minutes. */
    static Instant next(String cron, ZoneId zone, Instant after) {
        if (cron.split(" ").length != 5) throw bad("Use a five-part schedule, like 0 7 * * MON-FRI.");
        CronExpression schedule;
        try {
            schedule = CronExpression.parse("0 " + cron);
        } catch (IllegalArgumentException invalid) {
            throw bad("That schedule is not valid. Example: 0 7 * * MON-FRI.");
        }
        ZonedDateTime first = schedule.next(after.atZone(zone));
        if (first == null) throw bad("That schedule never runs.");
        ZonedDateTime from = first;
        for (int i = 0; i < 12; i++) {
            ZonedDateTime following = schedule.next(from);
            if (following == null) break;
            if (Duration.between(from, following).toMinutes() < 5) throw bad("Leave at least five minutes between runs.");
            from = following;
        }
        return first.toInstant();
    }

    static ZoneId zone(String name) {
        try {
            return ZoneId.of(name == null || name.isBlank() ? "UTC" : name);
        } catch (DateTimeException invalid) {
            throw bad("That time zone is not valid.");
        }
    }

    // ---- skills ------------------------------------------------------------

    public record SkillForm(String name, String useWhen, String steps) {}
    public record SkillView(String id, String name, String useWhen, String steps, Instant updatedAt) {}

    @Transactional(readOnly = true)
    public List<SkillView> skills(String owner) {
        return jdbc.query("select * from bot_skills where owner_hash = ? order by name", (rows, index) ->
                new SkillView(rows.getString("id"), rows.getString("name"), rows.getString("use_when"),
                        rows.getString("steps"), rows.getTimestamp("updated_at").toInstant()), owner);
    }

    @Transactional
    public String saveSkill(String owner, String id, SkillForm form) {
        lockOwner(owner);
        String name = text(form.name(), "Name", 80);
        String when = text(form.useWhen(), "When to use it", 300);
        String steps = text(form.steps(), "Steps", 12_000);
        List<SkillView> skills = skills(owner);
        if (skills.stream().anyMatch(skill -> !skill.id().equals(id) && skill.name().equalsIgnoreCase(name))) {
            throw conflict("You already have a skill with that name.");
        }
        Timestamp now = at(Instant.now());
        String saved = id;
        if (id == null) {
            if (skills.size() >= MAX_SKILLS) throw conflict("Your skills list is full.");
            saved = UUID.randomUUID().toString();
            jdbc.update("insert into bot_skills (id, owner_hash, name, use_when, steps, created_at, updated_at) "
                    + "values (?, ?, ?, ?, ?, ?, ?)", saved, owner, name, when, steps, now, now);
        } else {
            changed(jdbc.update("update bot_skills set name = ?, use_when = ?, steps = ?, updated_at = ? "
                    + "where id = ? and owner_hash = ?", name, when, steps, now, id, owner), "Skill");
        }
        switchboard.pageChanged(owner);
        return saved;
    }

    @Transactional
    public void deleteSkill(String owner, String id) {
        changed(jdbc.update("delete from bot_skills where id = ? and owner_hash = ?", id, owner), "Skill");
        switchboard.pageChanged(owner);
    }

    // ---- shared helpers ----------------------------------------------------

    void lockOwner(String owner) {
        if (jdbc.queryForList("select owner_hash from browser_sessions where owner_hash = ? for update",
                String.class, owner).isEmpty()) throw missing("Session");
    }

    /** Makes everything that changes this chat take turns. Returns the chat's teammate. */
    private String lockThread(String owner, String threadId) {
        String bot = first(jdbc.queryForList("select bot_id from bot_threads where id = ? and owner_hash = ? for update",
                String.class, threadId, owner));
        if (bot == null) throw missing("Chat");
        return bot;
    }

    static Timestamp at(Instant instant) {
        return Timestamp.from(instant.truncatedTo(ChronoUnit.MICROS));
    }

    static Instant instant(ResultSet rows, String column) throws SQLException {
        Timestamp value = rows.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }

    static String marks(int count) {
        return String.join(", ", Collections.nCopies(count, "?"));
    }

    static <T> T first(List<T> rows) {
        return rows.isEmpty() ? null : rows.get(0);
    }

    private static Object[] append(Object[] values, Object... more) {
        var all = new ArrayList<Object>(java.util.Arrays.asList(values));
        all.addAll(java.util.Arrays.asList(more));
        return all.toArray();
    }

    static String clip(String text, int max) {
        String flat = text.strip();
        if (flat.length() <= max) return flat;
        // Half an emoji is not text, and could not be sent.
        int end = Character.isHighSurrogate(flat.charAt(max - 2)) ? max - 2 : max - 1;
        return flat.substring(0, end) + "…";
    }

    static String text(String value, String field, int max) {
        String clean = optional(value, field, max);
        if (clean == null) throw bad(field + " is required.");
        return clean;
    }

    static String optional(String value, String field, int max) {
        if (value == null || value.isBlank()) return null;
        String clean = value.strip();
        if (clean.length() > max) throw bad(field + " is too long.");
        return clean;
    }

    private static void changed(int rows, String what) {
        if (rows == 0) throw missing(what);
    }

    static ChatApiException missing(String what) {
        return new ChatApiException(HttpStatus.NOT_FOUND, what + " not found.");
    }

    static ChatApiException bad(String message) {
        return new ChatApiException(HttpStatus.BAD_REQUEST, message);
    }

    static ChatApiException conflict(String message) {
        return new ChatApiException(HttpStatus.CONFLICT, message);
    }
}
