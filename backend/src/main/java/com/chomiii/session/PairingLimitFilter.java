package com.chomiii.session;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Instant;
import org.springframework.web.filter.OncePerRequestFilter;

/** A waiting computer checks every three seconds, so 60 a minute leaves room and stops guessing. */
final class PairingLimitFilter extends OncePerRequestFilter {
    private final RequestRateLimiter limiter = new RequestRateLimiter(60, 4096);

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!limiter.allow("ip:" + request.getRemoteAddr(), Instant.now())) {
            response.setHeader("Retry-After", "60");
            response.sendError(429);
            return;
        }
        chain.doFilter(request, response);
    }
}
