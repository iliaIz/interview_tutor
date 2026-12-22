package spike;

import java.util.Arrays;
import java.util.Collections;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * S2a fixture: real JUnit 6.1.3 + AssertJ 3.27.7 + Mockito 5.25.0 mockito-proxy
 * (interfaces only). Kills the same five SUT mutants as the S1 fixture.
 */
public class SpikeFixtureTest {

    public interface LineItem {
        String sku();
        int quantity();
        long unitPriceCents();
    }

    public interface ItemCatalog {
        LineItem find(String sku);
    }

    public interface AuditSink {
        void record(String sku, long totalCents);
    }

    private static ItemCatalog catalog;
    private static LineItem item;
    private static AuditSink audit;
    private final SpikeFixtureSut sut = new SpikeFixtureSut();

    @BeforeAll
    static void createInterfaceMocks() {
        catalog = mock(ItemCatalog.class);
        item = mock(LineItem.class);
        audit = mock(AuditSink.class);
    }

    @Test
    void handlesNullAndNonPositiveQuantities() {
        assertThat(sut.totalCents(null)).isZero();
        assertThat(sut.totalCents(new SpikeFixtureModel("A", 0, 250L))).isZero();
        assertThat(sut.totalCents(new SpikeFixtureModel("A", -3, 250L))).isZero();
        when(item.quantity()).thenReturn(0);
        when(item.unitPriceCents()).thenReturn(250L);
        assertThat(item.quantity()).isZero();
        assertThat(item.unitPriceCents()).isEqualTo(250L);
        when(catalog.find("C")).thenReturn(item);
        assertThat(catalog.find("C")).isSameAs(item);
    }

    @Test
    void appliesBulkDiscountFromTenUnits() {
        assertThat(sut.totalCents(new SpikeFixtureModel("A", 9, 200L))).isEqualTo(1800L);
        assertThat(sut.totalCents(new SpikeFixtureModel("B", 10, 200L))).isEqualTo(1800L);
        assertThat(sut.totalCents(new SpikeFixtureModel("C", 20, 100L))).isEqualTo(1800L);
        when(item.quantity()).thenReturn(10);
        when(item.unitPriceCents()).thenReturn(200L);
        when(item.sku()).thenReturn("B");
        assertThat(item.quantity()).isEqualTo(10);
        assertThat(item.unitPriceCents()).isEqualTo(200L);
        assertThat(item.sku()).isEqualTo("B");
    }

    @Test
    void computesRegularTotalAndExtractsSkus() {
        assertThat(sut.totalCents(new SpikeFixtureModel("A", 5, 100L))).isEqualTo(500L);
        assertThat(sut.skus(Collections.singletonList(new SpikeFixtureModel("A", 1, 1L))))
            .containsExactly("A");
        assertThat(sut.skus(Arrays.asList(new SpikeFixtureModel("A", 1, 1L),
            new SpikeFixtureModel(null, 1, 1L), new SpikeFixtureModel("", 1, 1L))))
            .containsExactly("A");
        audit.record("A", 500L);
        ArgumentCaptor<String> skuCaptor = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<Long> totalCaptor = ArgumentCaptor.forClass(Long.class);
        verify(audit, atLeastOnce()).record(skuCaptor.capture(), totalCaptor.capture());
        assertThat(skuCaptor.getValue()).isEqualTo("A");
        assertThat(totalCaptor.getValue()).isEqualTo(500L);
        verify(audit, atLeastOnce()).record(eq("A"), eq(500L));
    }
}
