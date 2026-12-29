package com.chomiii.session;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Set;
import java.util.function.Function;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.filter.OncePerRequestFilter;

public final class AnonymousSessionFilter extends OncePerRequestFilter {
    public static final String OWNER_ATTRIBUTE = "chomiii.session.owner";
    /** The raw sign-in token, present only when the request belongs to a signed-in account. */
    public static final String LOGIN_ATTRIBUTE = "chomiii.session.login";
    private final JdbcTemplate jdbc;
    private final boolean secure;
    private final Set<String> origins;
    private final String cookieName;
    private final SecureRandom random = new SecureRandom();
    private final RequestRateLimiter rateLimiter = new RequestRateLimiter(60, 4096);
    /** The team page watches a live screen, so it asks far more often than a chat does. */
    private final RequestRateLimiter teamLimiter = new RequestRateLimiter(600, 4096);
    private final RequestRateLimiter passwordLimiter = new RequestRateLimiter(8, 4096);
    private final Function<String, String> logins;
    private final boolean accountRequired;
    private final String loginCookieName;

    /**
     * @param origins the addresses people open chomiii at
     * @param logins owner for a sign-in token, or null when it is unknown or expired
     * @param accountRequired whether browsers that are not signed in are refused
     */
    public AnonymousSessionFilter(JdbcTemplate jdbc, boolean secure, Set<String> origins,
            Function<String, String> logins, boolean accountRequired) {
        this.jdbc = jdbc;
        this.secure = secure;
        if (origins.isEmpty() || !origins.stream().allMatch(origin -> valid(URI.create(origin), secure))) {
            throw new IllegalArgumentException("A valid public origin is required");
        }
        this.origins = origins;
        this.cookieName = secure ? "__Host-chomiii_session" : "chomiii_session";
        this.loginCookieName = secure ? "__Host-chomiii_login" : "chomiii_login";
        this.logins = logins;
        this.accountRequired = accountRequired;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain chain) throws ServletException, IOException {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        if (secure && !request.isSecure()) {
            reject(response, 400, "HTTPS is required");
            return;
        }
        boolean safe = "GET".equals(request.getMethod()) || "HEAD".equals(request.getMethod());
        if (!safe && !sameOrigin(request.getHeader(HttpHeaders.ORIGIN))) {
            reject(response, 403, "Origin is not allowed");
            return;
        }
        // The path the server itself goes by: decoded, and without tricks such as "/../".
        String path = request.getServletPath() + (request.getPathInfo() == null ? "" : request.getPathInfo());
        String login = cookie(request, loginCookieName);
        String owner = login == null ? null : logins.apply(login);
        if (owner != null) {
            request.setAttribute(LOGIN_ATTRIBUTE, login);
        } else {
            owner = knownOwner(request);
        }
        boolean team = path.startsWith("/api/team/");
        String limitKey = owner == null ? "ip:" + request.getRemoteAddr() : "owner:" + owner;
        // Password guesses are counted by address: a fresh cookie must not buy more tries.
        boolean account = path.equals("/api/account") || path.startsWith("/api/account/");
        boolean guess = !safe && account;
        if (!(team ? teamLimiter : rateLimiter).allow(limitKey, Instant.now())
                || (guess && !passwordLimiter.allow("ip:" + request.getRemoteAddr(), Instant.now()))) {
            response.setHeader(HttpHeaders.RETRY_AFTER, "60");
            reject(response, 429, "Too many requests");
            return;
        }
        // Everything but signing in itself, so whatever is added later is closed too.
        if (accountRequired && !account && request.getAttribute(LOGIN_ATTRIBUTE) == null) {
            reject(response, 401, "Sign in to continue");
            return;
        }
        if (owner == null) {
            if (!safe) {
                reject(response, 401, "A browser session is required");
                return;
            }
            byte[] bytes = new byte[32];
            random.nextBytes(bytes);
            String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
            owner = hash(token);
            jdbc.update("insert into browser_sessions (owner_hash, created_at) values (?, ?)",
                    owner, Timestamp.from(Instant.now()));
            ResponseCookie cookie = ResponseCookie.from(cookieName, token)
                    .httpOnly(true).secure(secure).sameSite("Lax").path("/")
                    .maxAge(Duration.ofDays(180)).build();
            response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        }
        request.setAttribute(OWNER_ATTRIBUTE, owner);
        chain.doFilter(request, response);
    }

    /** Sets or, with an empty token and no life left, clears the sign-in cookie. */
    public ResponseCookie loginCookie(String token, Duration life) {
        return ResponseCookie.from(loginCookieName, token)
                .httpOnly(true).secure(secure).sameSite("Lax").path("/").maxAge(life).build();
    }

    private String knownOwner(HttpServletRequest request) {
        String token = cookie(request, cookieName);
        if (token == null) {
            return null;
        }
        // Once an owner has an account, only signing in opens it: after signing
        // out of a shared browser the old anonymous cookie must be worthless.
        String owner = hash(token);
        Integer count = jdbc.queryForObject("select count(*) from browser_sessions b where b.owner_hash = ? "
                + "and not exists (select 1 from accounts a where a.owner_hash = b.owner_hash)", Integer.class, owner);
        return count != null && count == 1 ? owner : null;
    }

    private static String cookie(HttpServletRequest request, String name) {
        if (request.getCookies() == null) {
            return null;
        }
        for (Cookie cookie : request.getCookies()) {
            if (name.equals(cookie.getName()) && cookie.getValue().matches("[A-Za-z0-9_-]{43}")) {
                return cookie.getValue();
            }
        }
        return null;
    }

    private static boolean valid(URI uri, boolean secure) {
        return uri.getHost() != null && uri.getUserInfo() == null && uri.getQuery() == null
                && uri.getFragment() == null && (uri.getPath() == null || uri.getPath().isEmpty())
                && ("https".equals(uri.getScheme()) || (!secure && "http".equals(uri.getScheme())));
    }

    private boolean sameOrigin(String candidate) {
        if (candidate == null) {
            return false;
        }
        return origins.contains(candidate)
                || !secure && origins.stream().anyMatch(origin -> sameLoopback(URI.create(origin), candidate));
    }

    /** "localhost" and "127.0.0.1" are the same page to its owner. */
    private static boolean sameLoopback(URI configured, String candidate) {
        URI incoming;
        try {
            incoming = URI.create(candidate);
        } catch (IllegalArgumentException invalid) {
            return false;
        }
        return "http".equals(configured.getScheme()) && "http".equals(incoming.getScheme())
                && configured.getPort() == incoming.getPort()
                && isLoopback(configured.getHost()) && isLoopback(incoming.getHost());
    }

    private static boolean isLoopback(String host) {
        return "localhost".equals(host) || "127.0.0.1".equals(host);
    }

    private static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is not available", exception);
        }
    }

    private static void reject(HttpServletResponse response, int status, String title) throws IOException {
        response.setStatus(status);
        response.setContentType("application/problem+json");
        response.getWriter().write("{\"status\":" + status + ",\"title\":\"" + title + "\"}");
    }
}
