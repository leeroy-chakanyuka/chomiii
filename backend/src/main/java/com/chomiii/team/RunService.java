package com.chomiii.team;

import static com.chomiii.team.TeamService.at;
import static com.chomiii.team.TeamService.bad;
import static com.chomiii.team.TeamService.clip;
import static com.chomiii.team.TeamService.conflict;
import static com.chomiii.team.TeamService.first;
import static com.chomiii.team.TeamService.marks;
import static com.chomiii.team.TeamService.missing;

import com.chomiii.chat.ChatApiException;
import com.chomiii.memory.MemoryService;
import com.chomiii.memory.PersonalMemory;
import com.chomiii.team.RunDtos.ActiveRun;
import com.chomiii.team.RunDtos.AskReply;
import com.chomiii.team.RunDtos.AskRequest;
import com.chomiii.team.RunDtos.BotView;
import com.chomiii.team.RunDtos.ChildRequest;
import com.chomiii.team.RunDtos.Decision;
import com.chomiii.team.RunDtos.Finish;
import com.chomiii.team.RunDtos.Finished;
import com.chomiii.team.RunDtos.Job;
import com.chomiii.team.RunDtos.Note;
import com.chomiii.team.RunDtos.PersonView;
import com.chomiii.team.RunDtos.Poll;
import com.chomiii.team.RunDtos.PollReply;
import com.chomiii.team.RunDtos.Say;
import com.chomiii.team.RunDtos.SkillHint;
import com.chomiii.team.RunDtos.StepReport;
import com.chomiii.team.RunDtos.Teammate;
import com.chomiii.team.RunDtos.ToolRequest;
import com.chomiii.team.TeamService.RoutineView;
import com.chomiii.team.TeamService.SkillView;
import com.chomiii.todo.PersonalTodo;
import com.chomiii.todo.TodoService;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * The computer's side of a run. The database is the truth: a poll says what
 * the computer holds, and the reply is whatever it is missing. Repeating any
 * call is safe.
 */
@Service
public class RunService {
    static final int MAX_ATTEMPTS = 3;
    static final int MAX_DEPTH = 3;
    static final int MAX_CHILDREN = 8;
    private static final int HISTORY = 30;
    private static final int MEMORY_CHARS = 8_000;
    private static final String OPEN = "('running', 'waiting')";

    private final JdbcTemplate jdbc;
    private final TeamService team;
    private final ChatFinder chats;
    private final Switchboard switchboard;
    private final MemoryService memories;
    private final TodoService todos;
    private final ObjectMapper json;

    public RunService(JdbcTemplate jdbc, TeamService team, ChatFinder chats, Switchboard switchboard,
            MemoryService memories, TodoService todos, ObjectMapper json) {
        this.jdbc = jdbc;
        this.team = team;
        this.chats = chats;
        this.switchboard = switchboard;
        this.memories = memories;
        this.todos = todos;
        this.json = json;
    }

    private record Run(String id, String threadId, String botId, String status, String origin, String goal,
            int depth, int attempts, String parentRunId, boolean cancelRequested) {}

    // ---- poll --------------------------------------------------------------

    @Transactional
    public PollReply collect(String owner, Poll poll) {
        Instant now = Instant.now();
        fireRoutines(owner, now);
        Map<String, Long> active = poll.active().stream()
                .collect(Collectors.toMap(ActiveRun::id, ActiveRun::seenSeq, Math::max));
        requeueLost(owner, active);
        List<String> cancelled = new ArrayList<>();
        List<Note> notes = new ArrayList<>();
        for (var held : active.entrySet()) {
            Run run = find(owner, held.getKey());
            if (run == null || run.cancelRequested()) cancelled.add(held.getKey());
            // The computer ended this one itself, so it does not need to hear about it.
            if (run == null || run.cancelRequested() || !isOpen(run)) continue;
            for (var message : unseen(run, held.getValue())) notes.add(message);
        }
        PollReply reply = new PollReply(claim(owner, Math.min(poll.capacity(), 8), now), decisions(owner, poll),
                cancelled, finished(owner, poll), notes, List.of());
        switchboard.nextDue(owner, first(jdbc.query("select min(next_run_at) as due from bot_routines where owner_hash = ? "
                + "and enabled = ?", (rows, index) -> TeamService.instant(rows, "due"), owner, true)));
        return reply;
    }

    private void fireRoutines(String owner, Instant now) {
        record Due(String id, String botId, String threadId, String title, String instruction, String cron, String zone,
                Timestamp due) {}
        List<Due> due = jdbc.query("select * from bot_routines where owner_hash = ? and enabled = ? "
                + "and next_run_at <= ? order by next_run_at", (rows, index) -> new Due(rows.getString("id"),
                        rows.getString("bot_id"), rows.getString("thread_id"), rows.getString("title"),
                        rows.getString("instruction"), rows.getString("cron"), rows.getString("timezone"),
                        rows.getTimestamp("next_run_at")),
                owner, true, at(now));
        for (Due routine : due) {
            // However long the computer was away, a missed routine runs once.
            Instant next = TeamService.next(routine.cron(), TeamService.zone(routine.zone()), now);
            int won = jdbc.update("update bot_routines set next_run_at = ?, last_run_at = ? "
                    + "where id = ? and next_run_at = ?", at(next), at(now), routine.id(), routine.due());
            if (won == 0) continue;
            String thread = routine.threadId();
            if (thread == null) {
                thread = UUID.randomUUID().toString();
                team.insertThread(owner, thread, routine.botId(), routine.title());
                jdbc.update("update bot_routines set thread_id = ? where id = ?", thread, routine.id());
            }
            long seq = team.say(thread, "system", routine.botId(), null, null,
                    "routine:" + routine.id() + ":" + routine.due().toInstant(), "Routine: " + routine.title());
            team.queueRun(owner, thread, routine.botId(), "routine", routine.instruction(), seq, null, null, 0);
            switchboard.pageChanged(owner);
        }
    }

    private void requeueLost(String owner, Map<String, Long> active) {
        for (Run run : jdbc.query("select * from bot_runs where owner_hash = ? and status in " + OPEN, this::run, owner)) {
            if (active.containsKey(run.id())) continue;
            if (run.cancelRequested()) {
                close(owner, run, "cancelled", "");
            } else if ("running".equals(run.status()) && run.attempts() >= MAX_ATTEMPTS) {
                close(owner, run, "failed", "Your computer stopped three times during this job, so I left it there.");
            } else {
                // Waiting for a person is not a failed attempt.
                jdbc.update("update bot_runs set status = 'queued', attempts = ? where id = ?",
                        "waiting".equals(run.status()) ? run.attempts() - 1 : run.attempts(), run.id());
            }
        }
    }

    private List<Job> claim(String owner, int capacity, Instant now) {
        if (capacity <= 0) return List.of();
        List<Run> queued = jdbc.query("select * from bot_runs where owner_hash = ? and status = 'queued' "
                + "order by created_at, id limit " + capacity, this::run, owner);
        if (queued.isEmpty()) return List.of();
        List<BotView> bots = team.bots(owner);
        List<PersonView> people = team.people(owner);
        List<String> known = knownFacts(owner);
        List<SkillHint> skills = team.skills(owner).stream()
                .map(skill -> new SkillHint(skill.name(), skill.useWhen())).toList();
        List<Job> jobs = new ArrayList<>();
        for (Run run : queued) {
            if (jdbc.update("update bot_runs set status = 'running', attempts = attempts + 1, "
                    + "started_at = coalesce(started_at, ?) where id = ? and status = 'queued'", at(now), run.id()) == 0) {
                continue;
            }
            BotView bot = bots.stream().filter(item -> item.id().equals(run.botId())).findFirst().orElse(null);
            if (bot == null) {
                close(owner, run, "cancelled", "");
                continue;
            }
            jobs.add(job(run, bot, bots, people, known, skills));
        }
        if (!jobs.isEmpty()) switchboard.pageChanged(owner);
        return jobs;
    }

    private Job job(Run run, BotView bot, List<BotView> bots, List<PersonView> people, List<String> known,
            List<SkillHint> skills) {
        List<ChatFinder.Said> said = chats.last(run.threadId(), HISTORY);
        return new Job(run.id(), run.origin(), run.goal(), run.depth(), run.attempts() + 1,
                said.isEmpty() ? 0 : said.get(said.size() - 1).seq(), bot, run.threadId(),
                said.stream().map(ChatFinder.Said::line).toList(), bots.stream().filter(item -> !item.id().equals(bot.id()))
                        .map(item -> new Teammate(item.id(), item.name(), clip(item.job(), 300))).toList(),
                known, people, skills);
    }

    private List<String> knownFacts(String owner) {
        List<String> facts = new ArrayList<>();
        int used = 0;
        for (PersonalMemory memory : memories.list(owner).stream().filter(item -> "active".equals(item.status()))
                .sorted(Comparator.comparing(PersonalMemory::updatedAt).reversed()).toList()) {
            used += memory.content().length();
            if (used > MEMORY_CHARS) break;
            facts.add(memory.content());
        }
        return facts;
    }

    private List<Decision> decisions(String owner, Poll poll) {
        if (poll.waitingAsks().isEmpty()) return List.of();
        return jdbc.query("select id, status, answer from bot_asks where owner_hash = ? and status <> 'pending' "
                + "and id in (" + marks(poll.waitingAsks().size()) + ")", (rows, index) ->
                        new Decision(rows.getString(1), rows.getString(2), rows.getString(3)),
                with(owner, poll.waitingAsks()));
    }

    private List<Finished> finished(String owner, Poll poll) {
        if (poll.waitingRuns().isEmpty()) return List.of();
        return jdbc.query("select id, status, result from bot_runs where owner_hash = ? "
                + "and status in ('done', 'failed', 'cancelled') and id in (" + marks(poll.waitingRuns().size()) + ")",
                (rows, index) -> new Finished(rows.getString(1), rows.getString(2), rows.getString(3)),
                with(owner, poll.waitingRuns()));
    }

    /** What the owner added to this chat after the bot last looked. A helping teammate only has its task. */
    private List<Note> unseen(Run run, long seen) {
        if (run.parentRunId() != null) return List.of();
        return jdbc.query("select seq, body from bot_messages where thread_id = ? and author = 'user' "
                + "and ask_id is null and seq > ? order by seq", (rows, index) ->
                        new Note(run.id(), rows.getLong("seq"), rows.getString("body")), run.threadId(), seen);
    }

    // ---- progress ----------------------------------------------------------

    @Transactional
    public void steps(String owner, String runId, List<StepReport> steps) {
        open(owner, runId);
        write(runId, steps);
        switchboard.pageChanged(owner);
    }

    private void write(String runId, List<StepReport> steps) {
        Timestamp now = at(Instant.now());
        for (StepReport step : steps) {
            if (!List.of("running", "waiting", "done", "failed", "refused").contains(step.state())) throw bad("Unknown state.");
            if (jdbc.update("update bot_steps set tool = ?, label = ?, state = ?, updated_at = ? where run_id = ? and seq = ?",
                    step.tool(), step.label(), step.state(), now, runId, step.seq()) == 0) {
                jdbc.update("insert into bot_steps (run_id, seq, tool, label, state, created_at, updated_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?)", runId, step.seq(), step.tool(), step.label(), step.state(), now, now);
            }
        }
    }

    @Transactional
    public void say(String owner, String runId, Say message) {
        lockChatOf(owner, runId);
        Run run = open(owner, runId);
        team.say(run.threadId(), "bot", run.botId(), run.id(), null, "run:" + runId + ":" + message.key(),
                message.text());
        switchboard.pageChanged(owner);
    }

    /** Opens requests, or answers them at once from a standing permission the owner gave earlier. */
    @Transactional
    public List<AskReply> ask(String owner, String runId, List<AskRequest> requests) {
        Run run = open(owner, runId);
        List<AskReply> replies = new ArrayList<>();
        for (AskRequest request : requests) replies.add(ask(owner, run, request));
        if (replies.stream().anyMatch(reply -> "pending".equals(reply.status()))) {
            jdbc.update("update bot_runs set status = 'waiting' where id = ? and status = 'running'", runId);
        }
        // A waiting run leaves room for the next one in the queue.
        switchboard.workChanged(owner);
        return replies;
    }

    private AskReply ask(String owner, Run run, AskRequest request) {
        var earlier = jdbc.query("select id, status, answer from bot_asks where run_id = ? and call_id = ?",
                (rows, index) -> new AskReply(rows.getString(1), rows.getString(2), rows.getString(3)),
                run.id(), request.callId());
        if (!earlier.isEmpty()) {
            switchboard.expect(owner, earlier.get(0).askId());
            return earlier.get(0);
        }
        if (!List.of("approval", "question", "spend", "takeover").contains(request.kind())) throw bad("Unknown request.");
        String key = request.ruleKey();
        String status = "approval".equals(request.kind()) && key != null && team.isStanding(owner, key)
                ? "always" : "pending";
        String id = UUID.randomUUID().toString();
        Timestamp now = at(Instant.now());
        jdbc.update("insert into bot_asks (id, owner_hash, run_id, call_id, batch_id, kind, title, detail, choices, "
                + "rule_key, can_always, status, created_at, decided_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                id, owner, run.id(), request.callId(), request.batchId(), request.kind(), request.title(), request.detail(),
                write(request.choices() == null ? List.of() : request.choices()), key,
                request.canAlways() && key != null, status, now, "always".equals(status) ? now : null);
        if ("pending".equals(status)) switchboard.expect(owner, id);
        return new AskReply(id, status, null);
    }

    /** Hands a task to a teammate, in the same chat. The teammate's answer comes back through a later poll. */
    @Transactional
    public String child(String owner, String runId, ChildRequest request) {
        lockChatOf(owner, runId);
        Run run = open(owner, runId);
        var earlier = jdbc.queryForList("select id from bot_runs where parent_run_id = ? and parent_call_id = ?",
                String.class, runId, request.callId());
        if (!earlier.isEmpty()) {
            // Asked again after a restart: the answer may already be waiting.
            switchboard.expect(owner, earlier.get(0));
            switchboard.workChanged(owner);
            return earlier.get(0);
        }
        if (run.depth() + 1 >= MAX_DEPTH) throw conflict("That is too many hand-offs in a row. Finish it yourself.");
        Integer children = jdbc.queryForObject("select count(*) from bot_runs where parent_run_id = ?",
                Integer.class, runId);
        if (children != null && children >= MAX_CHILDREN) throw conflict("This job has used all its hand-offs.");
        if (request.botId().equals(run.botId())) throw bad("That is you.");
        if (team.bots(owner).stream().noneMatch(bot -> bot.id().equals(request.botId()))) throw missing("Teammate");
        long seq = jdbc.queryForObject("select last_seq from bot_threads where id = ?", Long.class, run.threadId());
        String child = team.queueRun(owner, run.threadId(), request.botId(), "teammate", request.task().strip(), seq, runId,
                request.callId(), run.depth() + 1);
        switchboard.expect(owner, child);
        switchboard.workChanged(owner);
        return child;
    }

    /** Read committed, as PostgreSQL does anyway: after waiting for the chat, MySQL must see the message it waited for. */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void finish(String owner, String runId, Finish finish) {
        lockChatOf(owner, runId);
        Run run = find(owner, runId);
        // Its chat may have been deleted. The computer can then put the job away too.
        if (run == null || !isOpen(run)) return;
        if (!List.of("done", "failed", "cancelled").contains(finish.status())) throw bad("Unknown state.");
        String status = run.cancelRequested() ? "cancelled" : finish.status();
        if (finish.steps() != null) write(runId, finish.steps());
        close(owner, run, status, finish.text().strip());
        // Anything the owner said while the bot was wrapping up starts a new job.
        if ("done".equals(status) || "failed".equals(status)) {
            List<Note> late = unseen(run, finish.seenSeq());
            if (!late.isEmpty()) {
                Note last = late.get(late.size() - 1);
                team.queueRun(owner, run.threadId(), run.botId(), "message",
                        late.stream().map(Note::text).collect(Collectors.joining("\n")), last.seq(), null, null, 0);
            }
        }
        switchboard.workChanged(owner);
    }

    private void close(String owner, Run run, String status, String text) {
        lockChatOf(owner, run.id());
        Timestamp now = at(Instant.now());
        jdbc.update("update bot_runs set status = ?, result = ?, finished_at = ? where id = ?",
                status, text, now, run.id());
        jdbc.update("update bot_asks set status = 'closed', decided_at = ? where run_id = ? and status = 'pending'",
                now, run.id());
        jdbc.update("update bot_steps set state = 'failed', updated_at = ? where run_id = ? "
                + "and state in ('running', 'waiting')", now, run.id());
        // What a helping teammate found goes to whoever asked, not to the owner.
        if (run.parentRunId() == null && !text.isEmpty() && !"cancelled".equals(status)) {
            team.say(run.threadId(), "done".equals(status) ? "bot" : "system", run.botId(), run.id(), null,
                    "run:" + run.id() + ":final", text);
        }
        switchboard.workChanged(owner);
    }

    // ---- tools that live here because their data does -----------------------

    @Transactional
    public Object tool(String owner, String runId, ToolRequest request) {
        Run run = open(owner, runId);
        JsonNode args = request.args();
        // Derived from the call, so a repeat after a crash finds the first result.
        UUID key = UUID.nameUUIDFromBytes((runId + ":" + request.callId()).getBytes(StandardCharsets.UTF_8));
        try {
            return switch (request.name()) {
                case "remember" -> remember(owner, text(args, "fact"));
                case "todo_add" -> todoAdd(owner, key, args);
                case "todo_list" -> Map.of("todos", todos.list(owner, TodoService.Status.OPEN, 50));
                case "todo_done" -> Map.of("todo", todos.complete(owner, UUID.fromString(text(args, "id"))));
                case "chats_find" -> Map.of("chats", chats.find(owner, run.threadId(), optional(args, "words")));
                case "chat_read" -> chats.read(owner, text(args, "id"));
                case "save_person" -> savePerson(owner, args);
                case "person_forget" -> forgetPerson(owner, text(args, "name"));
                case "routine_add" -> routineAdd(owner, run, request);
                case "routine_list" -> Map.of("routines", team.routines(owner));
                case "routine_change" -> routineChange(owner, args);
                case "routine_remove" -> removeRoutine(owner, text(args, "id"));
                case "save_skill" -> saveSkill(owner, args);
                case "read_skill" -> skill(owner, text(args, "name"));
                case "skill_forget" -> forgetSkill(owner, text(args, "name"));
                default -> throw bad("Unknown tool.");
            };
        } catch (IllegalArgumentException | DateTimeException invalid) {
            throw bad(clip(String.valueOf(invalid.getMessage()), 200));
        }
    }

    private Object remember(String owner, String fact) {
        var same = memories.list(owner).stream().filter(item -> item.content().equalsIgnoreCase(fact.strip())).findFirst();
        PersonalMemory memory = same.orElseGet(() -> memories.create(owner, fact));
        return Map.of("remembered", memory.content());
    }

    private Object todoAdd(String owner, UUID key, JsonNode args) {
        String due = optional(args, "due_at");
        PersonalTodo todo = todos.create(owner, key, new TodoService.CreateTodo(text(args, "title"),
                optional(args, "description"), due == null ? null : OffsetDateTime.parse(due).toInstant(),
                optional(args, "timezone"), null, null));
        return Map.of("todo", todo);
    }

    /** A bot can learn who people are. It can never make someone trusted: only the owner can. */
    private Object savePerson(String owner, JsonNode args) {
        String name = text(args, "name");
        PersonView known = team.people(owner).stream().filter(person -> person.name().equalsIgnoreCase(name.strip()))
                .findFirst().orElse(null);
        String email = or(optional(args, "email"), known == null ? null : known.email());
        String phone = or(optional(args, "phone"), known == null ? null : known.phone());
        boolean moved = known != null && known.trusted()
                && !(same(email, known.email()) && same(phone, known.phone()));
        return Map.of("person", team.savePerson(owner, known == null ? null : known.id(), new TeamService.PersonForm(
                known == null ? name : known.name(),
                or(optional(args, "relation"), known == null ? null : known.relation()), email, phone,
                or(optional(args, "notes"), known == null ? null : known.notes()),
                args.path("flexible").isBoolean() ? args.path("flexible").asBoolean() : known != null && known.flexible(),
                // A new address must earn trust again, or a bad page could redirect trusted mail.
                known != null && known.trusted() && !moved)));
    }

    private Object forgetPerson(String owner, String name) {
        PersonView person = team.people(owner).stream().filter(item -> item.name().equalsIgnoreCase(name)).findFirst()
                .orElseThrow(() -> missing("Person"));
        team.deletePerson(owner, person.id());
        return Map.of("forgotten", person.name());
    }

    private Object routineAdd(String owner, Run run, ToolRequest request) {
        Integer agreed = jdbc.queryForObject("select count(*) from bot_asks where run_id = ? and call_id = ? "
                + "and status in ('once', 'always')", Integer.class, run.id(), request.callId());
        if (agreed == null || agreed == 0) throw conflict("Ask the owner before adding a routine.");
        JsonNode args = request.args();
        String title = text(args, "title");
        var same = team.routines(owner).stream().filter(item -> item.botId().equals(run.botId())
                && item.title().equalsIgnoreCase(title)).findFirst().orElse(null);
        String id = team.saveRoutine(owner, same == null ? null : same.id(), new TeamService.RoutineForm(run.botId(), title,
                text(args, "instruction"), text(args, "cron"), text(args, "timezone"), true));
        return Map.of("routine", routine(owner, id));
    }

    private Object routineChange(String owner, JsonNode args) {
        RoutineView known = routine(owner, text(args, "id"));
        team.saveRoutine(owner, known.id(), new TeamService.RoutineForm(known.botId(), or(optional(args, "title"), known.title()),
                or(optional(args, "instruction"), known.instruction()), or(optional(args, "cron"), known.cron()),
                or(optional(args, "timezone"), known.timezone()), args.path("enabled").asBoolean(known.enabled())));
        return Map.of("routine", routine(owner, known.id()));
    }

    private Object removeRoutine(String owner, String id) {
        RoutineView known = routine(owner, id);
        team.deleteRoutine(owner, id);
        return Map.of("removed", known.title());
    }

    private RoutineView routine(String owner, String id) {
        return team.routines(owner).stream().filter(item -> item.id().equals(id)).findFirst()
                .orElseThrow(() -> missing("Routine"));
    }

    private SkillView skill(String owner, String name) {
        return team.skills(owner).stream().filter(item -> item.name().equalsIgnoreCase(name)).findFirst()
                .orElseThrow(() -> missing("Skill"));
    }

    private Object forgetSkill(String owner, String name) {
        SkillView skill = skill(owner, name);
        team.deleteSkill(owner, skill.id());
        return Map.of("forgotten", skill.name());
    }

    private Object saveSkill(String owner, JsonNode args) {
        String name = text(args, "name");
        String id = team.skills(owner).stream().filter(skill -> skill.name().equalsIgnoreCase(name)).findFirst()
                .map(TeamService.SkillView::id).orElse(null);
        team.saveSkill(owner, id, new TeamService.SkillForm(name, text(args, "use_when"), text(args, "steps")));
        return Map.of("saved", name);
    }

    // ---- helpers -----------------------------------------------------------

    /** The chat before the job, as when the owner writes: they take turns, so no message is missed at the end of a job. */
    private void lockChatOf(String owner, String runId) {
        jdbc.queryForList("select t.id from bot_threads t join bot_runs r on r.thread_id = t.id where r.id = ? "
                + "and r.owner_hash = ? for update of t",
                String.class, runId, owner);
    }

    private Run find(String owner, String runId) {
        return first(jdbc.query("select * from bot_runs where id = ? and owner_hash = ? for update",
                this::run, runId, owner));
    }

    private Run open(String owner, String runId) {
        Run run = find(owner, runId);
        if (run == null || !isOpen(run) || run.cancelRequested()) throw new ChatApiException(HttpStatus.GONE, "This run is over.");
        return run;
    }

    private static boolean isOpen(Run run) {
        return "running".equals(run.status()) || "waiting".equals(run.status());
    }

    private Run run(java.sql.ResultSet rows, int index) throws java.sql.SQLException {
        return new Run(rows.getString("id"), rows.getString("thread_id"), rows.getString("bot_id"),
                rows.getString("status"), rows.getString("origin"), rows.getString("goal"), rows.getInt("depth"),
                rows.getInt("attempts"), rows.getString("parent_run_id"), rows.getBoolean("cancel_requested"));
    }

    private static Object[] with(String owner, List<String> ids) {
        var values = new ArrayList<Object>(List.of(owner));
        values.addAll(ids);
        return values.toArray();
    }

    private String write(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static String text(JsonNode args, String field) {
        return TeamService.text(optional(args, field), field, 12_000);
    }

    private static String optional(JsonNode args, String field) {
        JsonNode value = args.path(field);
        return value.isTextual() && !value.asText().isBlank() ? value.asText() : null;
    }

    private static String or(String value, String fallback) {
        return value == null ? fallback : value;
    }

    private static boolean same(String left, String right) {
        return left == null ? right == null : left.equals(right);
    }
}
