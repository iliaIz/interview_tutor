### Block line 153 (77 lines)
public final class OrderDiscountService {
    private static final BigDecimal BULK_THRESHOLD = new BigDecimal("100.00");
    private static final BigDecimal BULK_BONUS_RATE = new BigDecimal("0.05");
    private static final BigDecimal MAX_RATE = new BigDecimal("0.50");
    public record LineItem(String sku, BigDecimal unitPrice, int quantity) {}
    public record DiscountQuote(
    public interface AuditLedger {
        void recordDiscount(String orderId, BigDecimal discountAmount);
    public static final class InvalidOrderException extends IllegalArgumentException {
        public InvalidOrderException(String errorCode, String message) {
        public String errorCode() {
    public OrderDiscountService(AuditLedger ledger) {
    public DiscountQuote applyDiscount(String orderId, List<LineItem> items, BigDecimal promoRate) {

### Block line 236 (69 lines)
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
class AiGreenwashedOrderDiscountServiceTest {
    @Test
    void appliesBulkAndCapsRate() {
        assertThat(quote.bulkTierApplied()).isTrue();
        assertThat(quote.finalTotal()).isEqualByComparingTo("100.00"); // Kills M5 only
    @Test
    void appliesZeroDiscountBelowBulkThreshold() {
        assertThat(quote.bulkTierApplied()).isFalse();
        assertThat(quote.discount()).isEqualByComparingTo("0.00");
        assertThat(quote.finalTotal()).isEqualByComparingTo("25.00");
    @Test
    void rejectsEveryInvalidGuardBranch() {
        assertThatThrownBy(() -> service.applyDiscount(null, validItems, BigDecimal.ZERO))
        assertThatThrownBy(() -> service.applyDiscount("  ", validItems, BigDecimal.ZERO))
        assertThatThrownBy(() -> service.applyDiscount("ORD-102", null, BigDecimal.ZERO))
        assertThatThrownBy(() -> service.applyDiscount("ORD-102", List.of(), BigDecimal.ZERO))
        assertThatThrownBy(() -> service.applyDiscount("ORD-103", validItems, null))
        assertThatThrownBy(() -> service.applyDiscount("ORD-103", validItems, new BigDecimal("-0.01")))
        assertThatThrownBy(() -> service.applyDiscount("ORD-103", validItems, new BigDecimal("0.60")))

### Block line 311 (81 lines)
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.SoftAssertions.assertSoftly;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
class RiprCompleteOrderDiscountServiceTest {
    @ParameterizedTest(name = "price={0}, promo={1} -> bulk={2}, discount={3}, total={4}")
    void computesDiscountAndRecordsLedgerSideEffect(
        assertSoftly(softly -> {
            softly.assertThat(quote.bulkTierApplied()).as("bulk tier").isEqualTo(expectedBulk);
            softly.assertThat(quote.discount()).as("discount").isEqualByComparingTo(expectedDiscount);
            softly.assertThat(quote.finalTotal()).as("final total").isEqualByComparingTo(expectedTotal);
        verify(ledger).recordDiscount("ORD-200", new BigDecimal(expectedDiscount)); // KILLS M3
    @Test
    void doesNotRecordLedgerEntryWhenDiscountIsZero() {
        assertSoftly(softly -> {
            softly.assertThat(quote.discount()).isEqualByComparingTo("0.00");
            softly.assertThat(quote.finalTotal()).isEqualByComparingTo("50.00");
    @ParameterizedTest
    void rejectsOutOfRangePromoRatesWithContractErrorCode(String badRate) {
        assertThatThrownBy(() -> sut.applyDiscount("ORD-202", items, new BigDecimal(badRate)))
                        ex -> assertThat(ex.errorCode()).isEqualTo("INVALID_PROMO_RATE")); // KILLS M4

### Block line 399 (58 lines)
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
class RegexBypassingAntiPatternTest {
    @Test
    void tautologicalAliasSelfAssertion() {
        assertEquals(expected, actual);
    @Test
    void rottenGreenLoopGatedAssertion() {
        // Loop runs 0 times; test is green while assertion never executes
            assertThat(item.unitPrice()).isPositive();
        assertThat(service).isNotSameAs(new OrderDiscountService(ledger));
    @Test
    void swallowedExceptionWithoutFail() {
            assertThat(ignored.getMessage()).isNotBlank();
    @Test
    void overBroadMultiStatementAssertThrows() {
        assertThrows(RuntimeException.class, () -> {

### Block line 463 (290 lines)
public final class JavacAstTestQualityAnalyzer {
    public enum Severity { ERROR, WARNING }
    public record Finding(String ruleId, Severity severity, long line, String message) {}
    private static final Set<String> BROAD_EXCEPTIONS = Set.of(
    private static final Set<String> BANNED_MOCK_TYPES = Set.of(
    public List<Finding> analyzeAndGenerate(JavacTask task) throws IOException {
        task.generate(); // Emits .class bytes to the sandbox's in-memory file manager
    private static final class TestMethodScanner extends TreePathScanner<Void, Void> {
        public Void visitMethod(MethodTree node, Void p) {
        public Void visitVariable(VariableTree node, Void p) {
        public Void visitAssert(AssertTree node, Void p) {
                        "Java 'assert' keyword is disabled unless -ea is set; use JUnit/AssertJ assertions.");
        public Void visitIf(IfTree node, Void p) {
        public Void visitEnhancedForLoop(EnhancedForLoopTree node, Void p) {
        public Void visitTry(TryTree node, Void p) {
                            "try/catch inside @Test lacks fail(); if no exception is thrown, the test passes silently.");
                                "Broad catch (" + caughtType + ") can swallow AssertionError from assertions in try block.");
        public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
            if (("assertEquals".equals(methodName) || "assertSame".equals(methodName))
                    && "assertThat".equals(extractMethodName(receiver))
                    && !"assertSoftly".equals(methodName) && !"assertAll".equals(methodName)) {
                        "Assertion '" + methodName + "' is gated by if/loop; ensure non-empty guard or use @ParameterizedTest.");
            // 3. Broad Exception Oracle & Multi-Statement assertThrows Lambda
            if ("assertThrows".equals(methodName) && node.getArguments().size() >= 2) {
        private void checkSelfAssertion(Tree site, ExpressionTree left, ExpressionTree right) {
        private void checkAssertThrows(MethodInvocationTree node) {
                            "assertThrows targets overly broad '" + exName + "'; assert the exact contract exception subtype.");
                        "assertThrows lambda contains " + block.getStatements().size()
        private void checkMockTarget(Tree site, ExpressionTree arg) {
        private static boolean catchesBroadException(TypeMirror caughtType) {