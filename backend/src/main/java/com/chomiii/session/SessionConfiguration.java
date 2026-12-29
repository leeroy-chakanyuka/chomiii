package com.chomiii.session;

import java.util.Set;
import com.chomiii.account.AccountService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;

@Configuration
public class SessionConfiguration {
    @Bean
    AnonymousSessionFilter anonymousSessionFilter(JdbcTemplate jdbc, AccountService accounts,
            @Value("${chomiii.session.secure:false}") boolean secure,
            @Value("${chomiii.public-origin:http://localhost:5173}") Set<String> origins) {
        return new AnonymousSessionFilter(jdbc, secure, origins, accounts::ownerOf, accounts.required());
    }

    @Bean
    FilterRegistrationBean<AnonymousSessionFilter> anonymousSessionRegistration(AnonymousSessionFilter filter) {
        var registration = new FilterRegistrationBean<>(filter);
        registration.addUrlPatterns("/api/memories/*", "/api/team/*", "/api/account/*");
        return registration;
    }

    /** Pairing is the computer's only call without a key, so it gets its own small allowance. */
    @Bean
    FilterRegistrationBean<PairingLimitFilter> pairingLimitRegistration() {
        var registration = new FilterRegistrationBean<>(new PairingLimitFilter());
        registration.addUrlPatterns("/api/computer/pair", "/api/computer/pair/*");
        return registration;
    }

    @Bean
    FilterRegistrationBean<PageHeadersFilter> pageHeadersRegistration() {
        return new FilterRegistrationBean<>(new PageHeadersFilter());
    }
}
