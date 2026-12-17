package com.chomiii.account;

import com.chomiii.chat.ChatApiException;
import com.chomiii.team.Pairing;
import com.chomiii.team.Switchboard;
import com.chomiii.team.Tokens;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sign-in for a hosted chomiii. An account is a key to an existing owner, so
 * whatever someone did before signing up in this browser comes with them.
 */
@Service
public class AccountService {
    public static final Duration LOGIN_LIFE = Duration.ofDays(60);
    private final JdbcTemplate jdbc;
    private final Pairing pairing;
    private final Switchboard switchboard;
    private final boolean required;
    private final String signups;
    private final String setupCode;
    private final SecureRandom random = new SecureRandom();

    public AccountService(JdbcTemplate jdbc, Pairing pairing, Switchboard switchboard,
            @Value("${chomiii.accounts.required:false}") boolean required,
            @Value("${chomiii.accounts.signups:open}") String signups,
            @Value("${chomiii.accounts.setup-code:}") String setupCode) {
        if (!List.of("open", "code", "closed").contains(signups)) {
            throw new IllegalArgumentException("chomiii.accounts.signups must be open, code or closed");
        }
        this.jdbc = jdbc;
        this.pairing = pairing;
        this.switchboard = switchboard;
        this.required = required;
        this.setupCode = setupCode.strip();
        // Asking for a code nobody set would only confuse; the door is shut instead.
        this.signups = "code".equals(signups) && this.setupCode.isEmpty() ? "closed" : signups;
    }

    public record Me(boolean required, String signups, String email) {}

    public boolean required() {
        return required;
    }

    @Transactional(readOnly = true)
    public Me me(String loginToken) {
        String email = loginToken == null ? null : jdbc.queryForList("select a.email from account_logins l "
                + "join accounts a on a.id = l.account_id where l.token_hash = ? and l.expires_at > ?", String.class,
                Tokens.hash(loginToken), Timestamp.from(Instant.now())).stream().findFirst().orElse(null);
        return new Me(required, signups, email);
    }

    @Transactional
    public String signUp(String owner, String email, String password, String code) {
        if ("closed".equals(signups)) throw new ChatApiException(HttpStatus.FORBIDDEN, "Sign-ups are closed here.");
        if ("code".equals(signups) && !MessageDigest.isEqual(setupCode.getBytes(StandardCharsets.UTF_8),
                (code == null ? "" : code.strip()).getBytes(StandardCharsets.UTF_8))) {
            throw new ChatApiException(HttpStatus.FORBIDDEN, "That setup code is not right.");
        }
        String address = email(email);
        if (password == null || password.length() < 10 || password.length() > 200) {
            throw new ChatApiException(HttpStatus.BAD_REQUEST, "Use a password of at least 10 characters.");
        }
        if (count("select count(*) from accounts where email = ?", address) > 0) {
            throw new ChatApiException(HttpStatus.CONFLICT, "That email already has an account. Sign in instead.");
        }
        String home = owner;
        if (count("select count(*) from accounts where owner_hash = ?", owner) > 0) {
            home = Tokens.hash(token());
            jdbc.update("insert into browser_sessions (owner_hash, created_at) values (?, ?)",
                    home, Timestamp.from(Instant.now()));
        }
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into accounts (id, email, password_hash, owner_hash, created_at) values (?, ?, ?, ?, ?)",
                id, address, Passwords.hash(password), home, Timestamp.from(Instant.now()));
        return login(id);
    }

    @Transactional
    public String signIn(String email, String password) {
        record Found(String id, String hash) {}
        Found found = jdbc.query("select id, password_hash from accounts where email = ?",
                (rows, index) -> new Found(rows.getString(1), rows.getString(2)), email(email)).stream()
                .findFirst().orElse(null);
        boolean right = Passwords.matches(password == null ? "" : password,
                found == null ? Passwords.NOBODY : found.hash());
        if (found == null || !right) {
            throw new ChatApiException(HttpStatus.UNAUTHORIZED, "That email and password do not match.");
        }
        jdbc.update("delete from account_logins where expires_at < ?", Timestamp.from(Instant.now()));
        return login(found.id());
    }

    @Transactional
    public void signOut(String loginToken) {
        if (loginToken != null) jdbc.update("delete from account_logins where token_hash = ?", Tokens.hash(loginToken));
    }

    /** Deletes the owner and, through the foreign keys, everything that belongs to them. */
    @Transactional
    public void deleteEverything(String owner) {
        pairing.unpair(owner);
        jdbc.update("delete from browser_sessions where owner_hash = ?", owner);
        switchboard.pageChanged(owner);
    }

    /** The owner behind a sign-in cookie, or null. */
    public String ownerOf(String loginToken) {
        return jdbc.queryForList("select a.owner_hash from account_logins l join accounts a on a.id = l.account_id "
                + "where l.token_hash = ? and l.expires_at > ?", String.class, Tokens.hash(loginToken),
                Timestamp.from(Instant.now())).stream().findFirst().orElse(null);
    }

    private String login(String accountId) {
        String token = token();
        Instant now = Instant.now();
        jdbc.update("insert into account_logins (token_hash, account_id, created_at, expires_at) values (?, ?, ?, ?)",
                Tokens.hash(token), accountId, Timestamp.from(now), Timestamp.from(now.plus(LOGIN_LIFE)));
        return token;
    }

    private int count(String sql, String value) {
        Integer count = jdbc.queryForObject(sql, Integer.class, value);
        return count == null ? 0 : count;
    }

    private String token() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String email(String value) {
        String clean = value == null ? "" : value.strip().toLowerCase(Locale.ROOT);
        if (clean.length() > 254 || !clean.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) {
            throw new ChatApiException(HttpStatus.BAD_REQUEST, "Enter a valid email address.");
        }
        return clean;
    }
}
