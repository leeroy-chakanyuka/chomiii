package com.chomiii.team;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** The short texts the server makes itself. */
class TeamWordsTest {
    @Test
    void aChatIsCalledAfterItsFirstMessage() {
        assertThat(TeamService.titleOf("Find me boots")).isEqualTo("Find me boots");
        assertThat(TeamService.titleOf("  Find me\n\n boots\tplease ")).isEqualTo("Find me boots please");
        assertThat(TeamService.titleOf("I'm feeling bad today. Check my calendar and move around what you can."))
                .isEqualTo("I'm feeling bad today. Check my calendar and move around…");
        assertThat(TeamService.titleOf("a".repeat(60))).isEqualTo("a".repeat(60));
    }

    @Test
    void aTitleWithoutAGoodPlaceToCutIsCutAnyway() {
        assertThat(TeamService.titleOf("a".repeat(300))).isEqualTo("a".repeat(59) + "…");
        assertThat(TeamService.titleOf("See https://shop.example/" + "x".repeat(200)))
                .startsWith("See https://shop.example/xxx").endsWith("x…").hasSize(60);
    }

    @Test
    void shorteningNeverLeavesHalfAnEmoji() {
        assertThat(TeamService.clip("ab😀cd", 4)).isEqualTo("ab…");
        assertThat(TeamService.clip("ab😀cd", 5)).isEqualTo("ab😀…");
        assertThat(TeamService.titleOf("😀".repeat(100))).isEqualTo("😀".repeat(29) + "…");
    }

    @Test
    void aStandingPermissionIsAPlainSentence() {
        assertThat(TeamService.label("calendar.own")).isEqualTo("Change your own calendar");
        assertThat(TeamService.label("browser:shop.com")).isEqualTo("Click and type on shop.com");
        assertThat(TeamService.label("browser.press:shop.com")).isEqualTo("Press buttons like Send or Book on shop.com");
        assertThat(TeamService.label("mcp:server.tool")).isEqualTo("Use server: tool");
        assertThat(TeamService.label("mail:x")).isEqualTo("mail:x");
    }
}
