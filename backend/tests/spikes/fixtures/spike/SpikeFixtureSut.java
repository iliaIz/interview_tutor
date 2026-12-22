package spike;

import java.util.ArrayList;
import java.util.List;

/** Representative source class #2 under test; five deterministic mutants are derived from it. */
public class SpikeFixtureSut {

    public long totalCents(SpikeFixtureModel item) {
        if (item == null) {
            return 0L;
        }
        if (item.quantity() <= 0) {
            return 0L;
        }
        long gross = item.quantity() * item.unitPriceCents();
        if (item.quantity() >= 10) {
            gross = gross - (gross / 10);
        }
        return gross;
    }

    public List<String> skus(List<SpikeFixtureModel> items) {
        List<String> out = new ArrayList<>();
        if (items == null) {
            return out;
        }
        for (SpikeFixtureModel item : items) {
            if (item != null && item.sku() != null && !item.sku().isEmpty()) {
                out.add(item.sku());
            }
        }
        return out;
    }
}
