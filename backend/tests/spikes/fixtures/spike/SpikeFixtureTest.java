package spike;

import java.util.Arrays;
import java.util.Collections;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

/** Real JUnit Jupiter + AssertJ fixture executed against the pinned S1 bundle. */
public class SpikeFixtureTest {

    private final SpikeFixtureSut sut = new SpikeFixtureSut();

    @Test
    void handlesNullAndNonPositiveQuantities() {
        assertThat(sut.totalCents(null)).isZero();
        assertThat(sut.totalCents(new SpikeFixtureModel("A", 0, 250L))).isZero();
        assertThat(sut.totalCents(new SpikeFixtureModel("A", -3, 250L))).isZero();
    }

    @Test
    void appliesBulkDiscountFromTenUnits() {
        assertThat(sut.totalCents(new SpikeFixtureModel("A", 9, 200L))).isEqualTo(1800L);
        assertThat(sut.totalCents(new SpikeFixtureModel("B", 10, 200L))).isEqualTo(1800L);
        assertThat(sut.totalCents(new SpikeFixtureModel("C", 20, 100L))).isEqualTo(1800L);
    }

    @Test
    void computesRegularTotalAndExtractsSkus() {
        assertThat(sut.totalCents(new SpikeFixtureModel("C", 5, 200L))).isEqualTo(1000L);
        assertThat(sut.totalCents(new SpikeFixtureModel("D", 1, 999L))).isEqualTo(999L);
        assertThat(sut.skus(Arrays.asList(
            new SpikeFixtureModel("C", 1, 1L),
            null,
            new SpikeFixtureModel("", 1, 1L),
            new SpikeFixtureModel("D", 1, 1L)))).containsExactly("C", "D");
        assertThat(sut.skus(Collections.emptyList())).isEmpty();
    }
}
