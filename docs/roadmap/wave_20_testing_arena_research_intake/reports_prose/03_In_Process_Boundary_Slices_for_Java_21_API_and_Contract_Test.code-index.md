### Block line 95 (102 lines)
class TransferControllerWeakTest {
    @Test
    void createTransfer_missesEntireHttpBoundary() {
        when(service.execute(any(), any())).thenThrow(new IdempotencyInProgressException("key-9f3a", 5));
        assertThatThrownBy(() -> controller.create("key-9f3a", new TransferRequest("ACC-1", "10.00")))
class TransferControllerBoundaryTest {
    void setUp() {
    @Test
    void concurrentIdempotencyRetry_returnsRfc9457ConflictWithTopLevelExtensions() {
        when(transferService.execute(eq("key-9f3a"), any()))
        assertThat(result)
        assertThat(result).bodyJson().doesNotHavePath("$.properties");
    @Test
    void unexpectedInternalFailure_returnsScrubbed500ProblemDetailWithoutStackOrSqlLeak() {
        when(transferService.execute(any(), any()))
        assertThat(result)
        // RFC 9457 Section 5: assert sensitive internals never leak into raw response text
        assertThat(result).bodyText()

### Block line 224 (149 lines)
class OrderValidationWeakTest {
    @Test
    void invalidOrder_flakyAndIncomplete() {
            assertThat(violations).isNotEmpty();
            assertThat(violations.iterator().next().getMessage()).isNotBlank();
class OrderValidationBoundaryTest {
    void setUp() {
    void tearDown() {
    @Test
    void phase1Failure_shortCircuitsCrossFieldPhase2_andReportsIndexedContainerPathsDeterministically() {
        assertThat(result)
    @Test
    void elPayloadInRejectedField_isNeverEvaluatedInErrorResponse() {
        assertThat(result)
    @Test
    void invalidQueryParameter_triggersHandlerMethodValidationExceptionMappedTo422() {
        assertThat(result)
    @Test
    void malformedJsonType_triggersHttpMessageNotReadableMappedTo400Not422() {
        assertThat(result)

### Block line 401 (107 lines)
class PaymentWireWeakTest {
    @Test
    void serializePayment_passesWhileHidingThreeProductionBugs() throws Exception {
        assertThat(JsonPath.<String>read(json, "$.email")).isNotNull();
class PaymentWireContractTest {
    @Test
    void customerProfile_masksPiiAcrossRootNestedAndCollections_withZeroRawSubstringLeak() throws Exception {
        // 1. Positive contract assertions on masked format
        assertThat(JsonPath.<String>read(json, "$.email")).isEqualTo("a***@corp.test");
        assertThat(JsonPath.<String>read(json, "$.billing.cardNumber")).isEqualTo("************4242");
        assertThat(JsonPath.<String>read(json, "$.billing.recoveryEmails[0]")).isEqualTo("b***@corp.test");
        JSONAssert.assertEquals("""
        assertThat(json)
        // 3. Prove record toString() does not leak raw PII into logs or exception messages
        assertThat(profile.toString()).doesNotContain(rawPan).doesNotContain(rawEmail);
    @Test
    void heterogeneousPolymorphicList_preservesDiscriminatorsAndExactMonetaryScale() throws Exception {
        assertThat(json)
        assertThat(roundTripped).isEqualTo(instruments);
    @Test
    void unregisteredOrSpoofedSubtype_isRejectedBeforeInstantiation() {
        assertThatThrownBy(() -> mapper.readValue(spoofed, PaymentInstrument.class))
        assertThatThrownBy(() -> mapper.readValue(arrayAttack, PaymentInstrument.class))

### Block line 529 (98 lines)
// === SUBTLE ANTI-PATTERN: Format assertions left off under Draft 2020-12 ===
class ContractEvolutionWeakTest {
    @Test
    void responseMatchesSchema_falseGreenOnInvalidDateTimeFormat() {
        assertThat(schema.validate(brokenResponse, InputFormat.JSON)).isEmpty();
// === STRONG PATTERN: Offline SchemaRegistry with format assertions enabled, classpath IRI mapping,
class InvoiceContractEvolutionTest {
    private static Schema invoiceV1Schema;
    private static ObjectMapper mapper;
    static void initContractSchema() {
        // map canonical https:// schema IDs to bundled classpath resources and enable format assertions.
    @Test
    void v2Response_satisfiesV1SchemaWithLiveFormatAssertions() throws Exception {
        assertThat(result)
        assertThat(invoiceV1Schema.validate(wireJson, InputFormat.JSON)).isEmpty();
        assertThat(invoiceV1Schema.validate(malformedTimestamp, InputFormat.JSON)).isNotEmpty();
        assertThat(result).bodyJson().isLenientlyEqualTo("""
    @Test
    void tolerantReader_acceptsFutureV3AdditiveFieldsWithoutBreakingV1Deserialization() throws Exception {
        assertThat(parsed.invoiceId()).isEqualTo("INV-42");
        assertThat(parsed.totalAmount()).isEqualByComparingTo("149.95");
        assertThat(parsed.totalAmount().scale()).isEqualTo(2);

### Block line 653 (96 lines)
public class PayoutController {
    public PayoutController(PayoutService service) { this.service = service; }
    public ResponseEntity<PayoutResponse> create(
    public ResponseEntity<PayoutResponse> update(
public class PayoutProblemAdvice extends ResponseEntityExceptionHandler {

### Block line 767 (69 lines)
public interface BasicChecks {}
public interface CrossFieldChecks {}
@GroupSequence({ BasicChecks.class, CrossFieldChecks.class })
public interface BookingValidationOrder {}
public record BookingRequest(
public record RoomAllocation(
public class DateWindowValidator implements ConstraintValidator<ValidDateWindow, BookingRequest> {
    public boolean isValid(BookingRequest req, ConstraintValidatorContext ctx) {
public class SafeRoomCodeValidator implements ConstraintValidator<SafeRoomCode, String> {
    private static final Pattern ROOM = Pattern.compile("RM-[0-9]{3}");
    public boolean isValid(String value, ConstraintValidatorContext ctx) {
public class BookingController {
    public BookingController(BookingService service) { this.service = service; }
    public ResponseEntity<BookingSummary> book(@Validated(BookingValidationOrder.class) @RequestBody BookingRequest req) {
    public List<BookingSummary> list(@RequestParam @Min(1) @Max(100) int pageSize) {

### Block line 854 (69 lines)
public sealed interface LedgerEntry permits CardCharge, BankTransfer, InstantVoucher {}
public record CardCharge(
public record BankTransfer(
public record InstantVoucher(
public record SettlementBatch(String batchId, List<LedgerEntry> entries) {}
public final class LedgerWireCodec {
    public LedgerWireCodec() {
    public String writeEntries(List<LedgerEntry> entries) throws JsonProcessingException {
    public List<LedgerEntry> readEntries(String json) throws JsonProcessingException {
    public String writeBatch(SettlementBatch batch) throws JsonProcessingException {
    public SettlementBatch readBatch(String json) throws JsonProcessingException {

### Block line 941 (49 lines)
public @interface Sensitive {
    enum MaskType { EMAIL, CARD_PAN, SSN, FULL_REDACT }
public final class Views {
    public interface Public {}
    public interface Internal extends Public {}
public record AccountHolder(
    @Override public String toString() {
public record PaymentAlias(
public class PiiMaskingSerializerModifier extends BeanSerializerModifier {
    public List<BeanPropertyWriter> changeProperties(

### Block line 1008 (31 lines)
public record SubscriptionV1Response(String subscriptionId, String plan, Instant renewsAt, String status) {}
public record SubscriptionV2Response(
public class SubscriptionVersionedController {
    public SubscriptionVersionedController(SubscriptionService service) { this.service = service; }
    public SubscriptionV1Response getV1(@PathVariable String id) {
    public SubscriptionV2Response getV2(@PathVariable String id) {