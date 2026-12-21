### Block line 167 (54 lines)
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.DynamicTest.dynamicTest;
class DynamicIsolationPairsTest {
    // @BeforeEach runs ONCE before the @TestFactory method, NOT before each DynamicTest.
    void initSharedLedger() {
    @TestFactory
                    assertThat(sharedLedger).containsExactly(entry); // Fails on "beta"
    record AppendCase(String entry) implements NamedExecutable {
        public String getName() {
        public void execute() {
            assertThat(localLedger).containsExactly(entry);
    @TestFactory

### Block line 227 (51 lines)
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeout;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
class TimeoutThreadLocalPairsTest {
    private static final ThreadLocal<String> TENANT_CTX = new ThreadLocal<>();
    void bindTenant() {
    void clearTenant() {
    @Test
    void antiPatternPreemptiveBreaksThreadLocal() {
        assertTimeoutPreemptively(Duration.ofMillis(200), this::resolveTenantScopedReport);
    // SAME_THREAD preserves ThreadLocal state; cooperative assertTimeout returns value cleanly.
    @Test
    void strongSameThreadPreservesContext() {
        String report = assertTimeout(Duration.ofMillis(200), this::resolveTenantScopedReport);
        assertThat(report).isEqualTo("report:tenant-42");

### Block line 284 (38 lines)
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;
class AssumptionsMutantMaskingPairsTest {
    record Quote(int cents) {}
    @Test
    void antiPatternAssumptionMasksBrokenMutant() {
        assertThat(maybeQuote.get().cents()).isEqualTo(500);
    @Test
    void strongExplicitContractAssertion() {
        assertThat(maybeQuote)

### Block line 328 (53 lines)
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.SoftAssertions.assertSoftly;
import static org.junit.jupiter.params.ArgumentCountValidationMode.STRICT;
class DiagnosticsPairsTest {
    record InvoiceSummary(int subtotal, int tax, int total) {}
    @Test
    void antiPatternLoopAndTrailingDescription() {
            assertThat(actual.subtotal()).isEqualTo(c[2]).as("subtotal"); // Dead .as()!
            assertThat(actual.tax()).isEqualTo(c[3]);
            assertThat(actual.total()).isEqualTo(c[4]);
    // assertSoftly reports EVERY mismatched field simultaneously with .as() BEFORE assertion.
    @ParameterizedTest(name = "unit={0}, qty={1}", argumentCountValidation = STRICT)
    void strongParameterizedSoftDiagnostics(
        assertSoftly(softly -> {
            softly.assertThat(actual.subtotal()).as("subtotal").isEqualTo(expectedSub);
            softly.assertThat(actual.tax()).as("tax").isEqualTo(expectedTax);
            softly.assertThat(actual.total()).as("total").isEqualTo(expectedTotal);

### Block line 387 (64 lines)
import static org.assertj.core.api.Assertions.assertThat;
class LifecycleIsolationPairsTest {
    @TestInstance(Lifecycle.PER_CLASS)
    class AntiPatternPerClassLeak {
        void loadConfig() {
        @Test
        void appendsFirst() {
            assertThat(buffer).hasSize(1); // Fails if appendsSecond runs first!
        @Test
        void appendsSecond() {
            assertThat(buffer).hasSize(1); // Fails if appendsFirst runs first!
    // Keeps default PER_METHOD isolation for mutable fields while sharing immutable static setup.
    class StrongPerMethodWithStaticBeforeAll {
        private static String immutableConfig;
        static void loadConfig() {
        @Test
        void appendsFirst() {
            assertThat(buffer).containsExactly("v1:a");
        @Test
        void appendsSecond() {
            assertThat(buffer).containsExactly("v1:b");

### Block line 457 (73 lines)
import static org.assertj.core.api.Assertions.assertThat;
class ExtensionLifecyclePairsTest {
    static final class ScopedPool implements AutoCloseable {
        public void close() {
    static final class PoolExtension implements BeforeAllCallback, ParameterResolver {
        private static final Namespace NS = Namespace.create(PoolExtension.class);
        public void beforeAll(ExtensionContext context) {
        public boolean supportsParameter(ParameterContext pCtx, ExtensionContext eCtx) {
        public Object resolveParameter(ParameterContext pCtx, ExtensionContext eCtx) {
    // Non-static @RegisterExtension: BeforeAllCallback is SILENTLY NOT INVOKED!
    // Static @RegisterExtension honors BeforeAllCallback and closes ScopedPool on class exit.
    static final PoolExtension STRONG_EXT = new PoolExtension("clearing-pool");
    @Test
    void receivesInitializedScopedPool(ScopedPool pool) {
        assertThat(pool).isNotNull();
        assertThat(pool.name).isEqualTo("clearing-pool");
        assertThat(pool.closed.get()).isFalse();

### Block line 536 (62 lines)
import static org.assertj.core.api.Assertions.assertThat;
class ArgumentConverterPairsTest {
    record Money(String currency, BigDecimal amount) {}
    static final class SilentFallbackConverter extends TypedArgumentConverter<String, Money> {
    static final class StrictMoneyConverter extends TypedArgumentConverter<String, Money> {
    @ParameterizedTest
    void parsesStrictMoney(@ConvertWith(StrictMoneyConverter.class) Money money) {
        assertThat(money.amount()).isGreaterThanOrEqualTo(BigDecimal.ZERO);