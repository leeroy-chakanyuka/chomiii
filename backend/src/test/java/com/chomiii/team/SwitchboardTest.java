package com.chomiii.team;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.chomiii.chat.ChatApiException;
import com.chomiii.team.RunDtos.PollReply;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/** The server waits for open questions before it stops, so a question that waits for news must be let go first. */
class SwitchboardTest {
    private final Switchboard switchboard = new Switchboard();

    @Test
    void closingLetsGoOfEverythingThatWaits() {
        var waiting = switchboard.park("owner", "boot", 4, new Switchboard.ComputerStatus("1", null), PollReply::empty);
        var asked = switchboard.ask("owner", "files", null);

        switchboard.close();

        assertThat(waiting.hasResult()).isTrue();
        assertThat(asked.hasResult()).isTrue();
        assertThatThrownBy(() -> switchboard.park("owner", "boot", 4, new Switchboard.ComputerStatus("1", null), PollReply::empty))
                .isInstanceOfSatisfying(ChatApiException.class, closed -> assertThat(closed.status()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
    }
}
