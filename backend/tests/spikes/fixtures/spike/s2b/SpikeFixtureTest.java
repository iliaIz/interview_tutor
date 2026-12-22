package spike;

import java.util.Arrays;
import java.util.Collections;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * S2b fixture: real JUnit 6.1.3 + AssertJ 3.27.7 + Mockito 5.25.0 inline ByteBuddy
 * (concrete and final class mocks). Kills the same five SUT mutants as the S1 fixture.
 */
public class SpikeFixtureTest {

    public static class AuditLedger {
        private final String name;

        public AuditLedger(String name) {
            this.name = name;
        }

        public String name() {
            return name;
        }

        public void append(String sku, long totalCents) {
            throw new IllegalStateException("real ledger must not be invoked by a mock");
        }
    }

    public static class CompliancePolicy {
        public boolean requiresReview(long totalCents) {
            return totalCents > 1_000_000L;
        }

        public String level(int score) {
            return score > 50 ? "high" : "low";
        }
    }

    private static AuditLedger ledger;
    private static CompliancePolicy policy;
    private static SpikeFixtureModel model;
    private final SpikeFixtureSut sut = new SpikeFixtureSut();

    @BeforeAll
    static void createConcreteMocks() {
        ledger = mock(AuditLedger.class);
        policy = mock(CompliancePolicy.class);
        model = mock(SpikeFixtureModel.class);
    }

    @Test
    void handlesNullAndNonPositiveQuantities() {
        assertThat(sut.totalCents(null)).isZero();
        assertThat(sut.totalCents(new SpikeFixtureModel("A", 0, 250L))).isZero();
        assertThat(sut.totalCents(new SpikeFixtureModel("A", -3, 250L))).isZero();
        when(model.quantity()).thenReturn(0);
        when(model.unitPriceCents()).thenReturn(250L);
        assertThat(sut.totalCents(model)).isZero();
    }

    @Test
    void appliesBulkDiscountFromTenUnits() {
        assertThat(sut.totalCents(new SpikeFixtureModel("A", 9, 200L))).isEqualTo(1800L);
        assertThat(sut.totalCents(new SpikeFixtureModel("B", 10, 200L))).isEqualTo(1800L);
        assertThat(sut.totalCents(new SpikeFixtureModel("C", 20, 100L))).isEqualTo(1800L);
        when(model.quantity()).thenReturn(10);
        when(model.unitPriceCents()).thenReturn(200L);
        assertThat(sut.totalCents(model)).isEqualTo(1800L);
    }

    @Test
    void computesRegularTotalAndExtractsSkus() {
        assertThat(sut.totalCents(new SpikeFixtureModel("A", 5, 100L))).isEqualTo(500L);
        assertThat(sut.skus(Collections.singletonList(new SpikeFixtureModel("A", 1, 1L))))
            .containsExactly("A");
        assertThat(sut.skus(Arrays.asList(new SpikeFixtureModel("A", 1, 1L),
            new SpikeFixtureModel(null, 1, 1L), new SpikeFixtureModel("", 1, 1L))))
            .containsExactly("A");
        when(policy.requiresReview(eq(500L))).thenReturn(true);
        assertThat(policy.requiresReview(500L)).isTrue();
        ledger.append("A", 500L);
        ArgumentCaptor<String> skuCaptor = ArgumentCaptor.captor();
        verify(ledger).append(skuCaptor.capture(), eq(500L));
        assertThat(skuCaptor.getValue()).isEqualTo("A");
    }
}
