package com.chomiii.team;

import com.chomiii.chat.ChatApiException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Connects one computer to one owner, the way a TV app signs in: the computer
 * shows a short code, the owner types it in, and the computer collects its key.
 */
@Service
public class Pairing {
    private static final String LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    static final Duration CODE_LIFE = Duration.ofMinutes(10);
    private static final int MAX_OPEN = 500;

    public record Offer(String code, String secret, Instant expiresAt) {}
    public record Claim(String status, String token) {}
    private record Open(String secretHash, String name, Instant expiresAt, String owner) {}

    private final Map<String, Open> open = new HashMap<>();
    /** Keeps an idle poll away from the database. */
    private final Map<String, String> owners = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();
    private final JdbcTemplate jdbc;
    private final Switchboard switchboard;

    public Pairing(JdbcTemplate jdbc, Switchboard switchboard) {
        this.jdbc = jdbc;
        this.switchboard = switchboard;
    }

    public synchronized Offer offer(String name) {
        Instant now = Instant.now();
        open.values().removeIf(item -> item.expiresAt().isBefore(now));
        if (open.size() >= MAX_OPEN) {
            throw new ChatApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many computers are connecting. Try again soon.");
        }
        String code;
        do {
            var letters = new StringBuilder();
            for (int i = 0; i < 8; i++) letters.append(LETTERS.charAt(random.nextInt(LETTERS.length())));
            code = letters.insert(4, '-').toString();
        } while (open.containsKey(code));
        String secret = token();
        Instant expires = now.plus(CODE_LIFE);
        open.put(code, new Open(Tokens.hash(secret), TeamService.text(name, "Name", 80), expires, null));
        return new Offer(code, secret, expires);
    }

    /** The owner typed the code shown by their computer. Replaces any computer paired before. */
    public synchronized String accept(String owner, String typed) {
        String code = typed == null ? "" : typed.strip().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
        if (code.length() == 8) code = code.substring(0, 4) + "-" + code.substring(4);
        Open offer = open.get(code);
        if (offer == null || offer.expiresAt().isBefore(Instant.now()) || offer.owner() != null) {
            throw new ChatApiException(HttpStatus.NOT_FOUND, "That code is not valid any more. Get a new one from your computer.");
        }
        open.put(code, new Open(offer.secretHash(), offer.name(), offer.expiresAt(), owner));
        return offer.name();
    }

    @Transactional
    public synchronized Claim claim(String secret) {
        String hash = Tokens.hash(secret == null ? "" : secret);
        var match = open.entrySet().stream().filter(item -> item.getValue().secretHash().equals(hash)).findFirst()
                .orElseThrow(() -> new ChatApiException(HttpStatus.GONE, "This code has expired."));
        Open offer = match.getValue();
        if (offer.expiresAt().isBefore(Instant.now())) {
            open.remove(match.getKey());
            throw new ChatApiException(HttpStatus.GONE, "This code has expired.");
        }
        if (offer.owner() == null) return new Claim("waiting", null);
        open.remove(match.getKey());
        String token = "chc_" + token();
        forget(offer.owner());
        jdbc.update("delete from computers where owner_hash = ?", offer.owner());
        jdbc.update("insert into computers (owner_hash, token_hash, name, created_at) values (?, ?, ?, ?)",
                offer.owner(), Tokens.hash(token), offer.name(), Timestamp.from(Instant.now()));
        switchboard.workChanged(offer.owner());
        return new Claim("paired", token);
    }

    @Transactional
    public void unpair(String owner) {
        jdbc.update("delete from computers where owner_hash = ?", owner);
        forget(owner);
        switchboard.hangUp(owner);
    }

    /** The owner this computer key belongs to, or null. */
    String ownerOf(String token) {
        if (token == null || !token.startsWith("chc_")) return null;
        String hash = Tokens.hash(token);
        String known = owners.get(hash);
        if (known != null) return known;
        String owner = TeamService.first(jdbc.queryForList("select owner_hash from computers where token_hash = ?",
                String.class, hash));
        if (owner != null) owners.put(hash, owner);
        return owner;
    }

    public void forget(String owner) {
        owners.values().removeIf(owner::equals);
    }

    private String token() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
