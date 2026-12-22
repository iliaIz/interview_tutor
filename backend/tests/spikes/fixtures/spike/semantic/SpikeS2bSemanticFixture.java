package spike.semantic;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.mockito.MockedConstruction;
import org.mockito.Mockito;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

/**
 * S2b semantic gate fixture: Mockito 5.25.0 inline ByteBuddy
 * MockedConstruction&lt;LegacyComplianceClient&gt; with try-with-resources construction
 * counting, mock initializer, sealed pattern matching and deterministic cleanup.
 * Compilation against the Wave A stub baseline fails because Mockito.mockConstruction and
 * MockedConstruction do not exist there.
 */
public class SpikeS2bSemanticFixture {

    public static final List<String> EVENTS = new ArrayList<>();
    public static final List<String> CLOSED = new ArrayList<>();

    public static class LegacyComplianceClient {
        private final String endpoint;
        private final int timeoutMs;

        public LegacyComplianceClient(String endpoint, int timeoutMs) {
            this.endpoint = endpoint;
            this.timeoutMs = timeoutMs;
        }

        public String endpoint() {
            return endpoint;
        }

        public int timeoutMs() {
            return timeoutMs;
        }

        public boolean pushRecord(String id, long amountCents) {
            throw new IllegalStateException("real LegacyComplianceClient must not be invoked while mocked");
        }
    }

    public sealed interface PaymentDecision permits Approved, Declined, ManualReview {
    }

    public record Approved(String reference) implements PaymentDecision {
    }

    public record Declined(String reason) implements PaymentDecision {
    }

    public record ManualReview(String id, long amountCents) implements PaymentDecision {
    }

    static PaymentDecision decide(boolean approved, String id, long amountCents) {
        if (approved) {
            return new Approved("ref-" + id);
        }
        if (amountCents > 10_000L) {
            return new ManualReview(id, amountCents);
        }
        return new Declined("insufficient");
    }

    static String summarize(PaymentDecision decision) {
        return switch (decision) {
            case Approved a -> "approved:" + a.reference();
            case Declined d -> "declined:" + d.reason();
            case ManualReview m -> "review:" + m.id() + ":" + m.amountCents();
        };
    }

    @Test
    void mockedConstructionCountsAndCleansUp() {
        LegacyComplianceClient real = new LegacyComplianceClient("https://real.example", 1000);
        assertThat(real.endpoint()).isEqualTo("https://real.example");

        MockedConstruction<LegacyComplianceClient> construction = Mockito.mockConstruction(
            LegacyComplianceClient.class, (mock, context) -> {
                when(mock.endpoint()).thenReturn((String) context.arguments().get(0));
                when(mock.timeoutMs()).thenReturn((Integer) context.arguments().get(1));
                when(mock.pushRecord(anyString(), anyLong())).thenReturn(true);
            });
        try (construction) {
            LegacyComplianceClient first = new LegacyComplianceClient("https://a.example", 500);
            LegacyComplianceClient second = new LegacyComplianceClient("https://b.example", 750);
            assertThat(construction.constructed()).containsExactly(first, second);
            EVENTS.add("construction:counted");

            assertThat(first.endpoint()).isEqualTo("https://a.example");
            assertThat(first.timeoutMs()).isEqualTo(500);
            assertThat(second.endpoint()).isEqualTo("https://b.example");
            assertThat(first.pushRecord("rec-1", 900L)).isTrue();
            Mockito.verify(first).pushRecord("rec-1", 900L);
            EVENTS.add("construction:initializer");

            assertThat(summarize(decide(true, "A1", 900L))).isEqualTo("approved:ref-A1");
            assertThat(summarize(decide(false, "B2", 25_000L))).isEqualTo("review:B2:25000");
            assertThat(summarize(decide(false, "C3", 100L))).isEqualTo("declined:insufficient");
            EVENTS.add("construction:sealed-pattern");
        }

        assertThat(construction.isClosed()).isTrue();
        assertThat(construction.constructed()).isEmpty();
        EVENTS.add("construction:closed");
        CLOSED.add("construction:closed");

        LegacyComplianceClient after = new LegacyComplianceClient("https://after.example", 300);
        assertThat(after.endpoint()).isEqualTo("https://after.example");
        assertThat(after.timeoutMs()).isEqualTo(300);
        EVENTS.add("construction:real-after-close");
    }
}
