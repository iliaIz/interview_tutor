/**
 * Real-wire SoftAssertions fidelity cases (T19): pure-Java failure collection, deterministic
 * multi-failure aggregation into one AssertionError, success path, and instance assertAll().
 */
async function runAssertJSoftAssertionsFidelitySuite(harness) {
  await harness('SoftAssertions.assertSoftly aggregates every failure into one AssertionError', [{
    path: 'src/test/java/com/stubs/SoftAssertionsAggregationTest.java',
    content: `package com.stubs;

import java.util.List;
import java.util.Optional;
import org.assertj.core.api.SoftAssertions;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class SoftAssertionsAggregationTest {
    @Test
    void collectsAllFailuresInEncounterOrderAndThrowsOnce() {
        AssertionError error = assertThrows(AssertionError.class, () -> SoftAssertions.assertSoftly(softly -> {
            softly.assertThat("alpha").isEqualTo("beta");
            softly.assertThat(1).isEqualTo(2);
            softly.assertThat(List.of("a", "b")).hasSize(3);
            softly.assertThatThrownBy(() -> { throw new IllegalArgumentException("boom"); })
                .hasMessage("different");
            softly.assertThat(true).isFalse();
        }));
        String message = error.getMessage();
        assertTrue(message.startsWith("Multiple Failures (5 failures)"), message);
        int first = message.indexOf("expected: <beta> but was: <alpha>");
        int second = message.indexOf("expected: <2> but was: <1>");
        int third = message.indexOf("expected size <3> but was: <2>");
        int fourth = message.indexOf("Expected message 'different' but was 'boom'");
        int fifth = message.indexOf("expected false");
        assertTrue(first >= 0 && second > first && third > second && fourth > third && fifth > fourth,
            "failures must be present in encounter order: " + message);
    }

    @Test
    void chainsContinueAfterFailuresAndReportEachCheck() {
        AssertionError error = assertThrows(AssertionError.class, () -> SoftAssertions.assertSoftly(softly ->
            softly.assertThat("v").describedAs("chain").isEqualTo("x").isEqualTo("y").isNotNull()
        ));
        String message = error.getMessage();
        assertTrue(message.startsWith("Multiple Failures (2 failures)"), message);
        assertTrue(message.contains("[chain] expected: <x> but was: <v>"), message);
        assertTrue(message.contains("[chain] expected: <y> but was: <v>"), message);
    }

    @Test
    void passingSoftAssertionsDoNotThrowAndCoverAllOverloads() {
        SoftAssertions.assertSoftly(softly -> {
            softly.assertThat("ok").isEqualTo("ok").isNotNull();
            softly.assertThat(4).isEqualTo(4);
            softly.assertThat(List.of(1, 2)).containsExactly(1, 2);
            softly.assertThat(Optional.of("x")).contains("x");
            softly.assertThat(new RuntimeException("bad")).hasMessageContaining("ad");
            softly.assertThatThrownBy(() -> { throw new IllegalStateException("state"); })
                .isInstanceOf(IllegalStateException.class);
            softly.assertThatCode(() -> { }).doesNotThrowAnyException();
        });
    }

    @Test
    void directInstanceCollectsUntilAssertAll() {
        SoftAssertions softly = new SoftAssertions();
        softly.assertThat("a").isEqualTo("b");
        softly.assertThat(10).isGreaterThan(20);
        assertEquals(2, softly.errorCount());
        AssertionError error = assertThrows(AssertionError.class, softly::assertAll);
        assertTrue(error.getMessage().contains("Multiple Failures (2 failures)"), error.getMessage());
        assertTrue(error.getMessage().contains("expected > 20 but was: 10"), error.getMessage());
    }

    @Test
    void missingThrowableIsOneLogicalFailure() {
        AssertionError error = assertThrows(AssertionError.class, () -> SoftAssertions.assertSoftly(softly ->
            softly.assertThatThrownBy(() -> { }).isInstanceOf(IllegalArgumentException.class)
        ));
        assertTrue(error.getMessage().startsWith("Multiple Failures (1 failure)"), error.getMessage());
        assertTrue(error.getMessage().contains("Expecting code to raise a throwable."), error.getMessage());
    }
}`
  }]);
}

module.exports = { runAssertJSoftAssertionsFidelitySuite };
