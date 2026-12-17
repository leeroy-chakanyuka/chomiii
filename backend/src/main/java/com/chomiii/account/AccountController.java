package com.chomiii.account;

import com.chomiii.session.AnonymousSessionFilter;
import java.time.Duration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/account")
public class AccountController {
    private final AccountService accounts;
    private final AnonymousSessionFilter sessions;

    public AccountController(AccountService accounts, AnonymousSessionFilter sessions) {
        this.accounts = accounts;
        this.sessions = sessions;
    }

    public record Form(String email, String password, String code) {}

    @GetMapping
    public AccountService.Me me(@RequestAttribute(name = AnonymousSessionFilter.LOGIN_ATTRIBUTE, required = false)
            String login) {
        return accounts.me(login);
    }

    @PostMapping
    public ResponseEntity<Void> signUp(@RequestAttribute(AnonymousSessionFilter.OWNER_ATTRIBUTE) String owner,
            @RequestBody Form form) {
        return signedIn(accounts.signUp(owner, form.email(), form.password(), form.code()));
    }

    @PostMapping("/login")
    public ResponseEntity<Void> signIn(@RequestBody Form form) {
        return signedIn(accounts.signIn(form.email(), form.password()));
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> signOut(@RequestAttribute(name = AnonymousSessionFilter.LOGIN_ATTRIBUTE,
            required = false) String login) {
        accounts.signOut(login);
        return cookie("", Duration.ZERO);
    }

    @DeleteMapping
    public ResponseEntity<Void> deleteEverything(@RequestAttribute(AnonymousSessionFilter.OWNER_ATTRIBUTE) String owner) {
        accounts.deleteEverything(owner);
        return cookie("", Duration.ZERO);
    }

    private ResponseEntity<Void> signedIn(String token) {
        return cookie(token, AccountService.LOGIN_LIFE);
    }

    private ResponseEntity<Void> cookie(String token, Duration life) {
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE,
                sessions.loginCookie(token, life).toString()).build();
    }
}
