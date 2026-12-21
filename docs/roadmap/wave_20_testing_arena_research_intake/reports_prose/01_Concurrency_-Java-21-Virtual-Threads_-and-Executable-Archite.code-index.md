### Block line 116 (15 lines)
@Test
void brittleCounterIncrement() throws Exception {
    assertThat(counter.value()).isEqualTo(100);

### Block line 136 (28 lines)
@Test
void concurrentIncrementsPreserveExactCount() throws Exception {
    assertThat(counter.value()).isEqualTo(threads * rounds);

### Block line 171 (16 lines)
@Test
void flakyPinningCheckWithRecordingStream() throws Exception {
    assertThat(pinned.get()).isZero(); // false pass even when synchronized pinned the carrier

### Block line 192 (65 lines)
@Test
void blockingGatewayCallMustNotPinVirtualThreadCarrier() throws Exception {
                assertThat(enteredGateway.await(500, TimeUnit.MILLISECONDS)).isTrue();
                assertThat(vt.getState())
            assertThat(vt.isAlive()).isFalse();
            assertThat(failure.get()).isNull();
        assertThat(pinnedInSut)

### Block line 264 (10 lines)
@Test
void hangingDeadlockTest() {
    assertThat(acctA.balance() + acctB.balance()).isEqualTo(200);

### Block line 279 (47 lines)
// STRONG [IN-SANDBOX-NOW]: Bounded platform-thread deadlock assertion + interruptible cleanup
@Test
void opposingTransfersNeverDeadlockAndConserveFunds() throws Exception {
        assertThat(f1.isDone() && f2.isDone())
        assertThat(exec.awaitTermination(500, TimeUnit.MILLISECONDS))
    assertThat(acctA.balance() + acctB.balance()).isEqualTo(initialTotal);

### Block line 333 (10 lines)
@Test
void brittleDomainPurityRule() {
            .should().haveSimpleNameEndingWith("Helper"); // misses real call-site coupling in method bodies

### Block line 348 (37 lines)
@Test
void domainClassesMustNotInvokeSystemClockDirectly() {
        public void check(JavaClass javaClass, ConditionEvents events) {
            .should(notCallSystemClock)

### Block line 409 (76 lines)
public final class VirtualThreadPriceAggregator {
    public interface PricingGateway {
    public VirtualThreadPriceAggregator(PricingGateway gateway, int maxConcurrentCalls) {
    public Map<String, Long> fetchAll(List<String> skus) throws InterruptedException {
    public int availablePermits() {
    public List<String> completedAudit() {

### Block line 504 (64 lines)
public final class LockFreeQuotaLedger {
    public record Snapshot(long available, long reserved, long epoch) {}
    public LockFreeQuotaLedger(long capacity) {
    public Snapshot snapshot() {
    public boolean reserve(long amount) {
    public boolean commitIfEpochMatches(long expectedEpoch, long amount) {
    public void release(long amount) {
    public long capacity() {

### Block line 587 (65 lines)
public final class OrderedTransferService {
    public static final class Account {
        public Account(long id, long initialBalance) {
        public long id() { return id; }
        public ReentrantLock lock() { return lock; }
        public long balance() {
        void debitUnlocked(long amount) { balance -= amount; }
        void creditUnlocked(long amount) { balance += amount; }
    public boolean transfer(Account from, Account to, long amount) throws InterruptedException {

### Block line 671 (30 lines)
// com.arena.shop.orders.domain.OrderPolicy          (pure domain service, injected Clock, record DTOs)
// com.arena.shop.billing.api.BillingFacade          (public slice API)
public final class OrderPolicy {
    public OrderPolicy(Clock clock) {
    public OrderReceipt approve(OrderId id, long totalCents) {
    public record OrderId(String value) {}
    public record OrderReceipt(OrderId id, long totalCents, Instant approvedAt) {}

### Block line 721 (66 lines)
public final class WorkerCoordinator implements AutoCloseable {
    public WorkerCoordinator(ThreadFactory threadFactory) {
    public CompletableFuture<String> getOrCompute(String key, Callable<String> loader) {
    public void close() {