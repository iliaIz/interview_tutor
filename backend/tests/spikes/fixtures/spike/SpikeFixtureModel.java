package spike;

/** Representative source class #1 for the S1 spike fixture (immutable line item). */
public final class SpikeFixtureModel {
    private final String sku;
    private final int quantity;
    private final long unitPriceCents;

    public SpikeFixtureModel(String sku, int quantity, long unitPriceCents) {
        this.sku = sku;
        this.quantity = quantity;
        this.unitPriceCents = unitPriceCents;
    }

    public String sku() {
        return sku;
    }

    public int quantity() {
        return quantity;
    }

    public long unitPriceCents() {
        return unitPriceCents;
    }
}
