### Block line 74 (83 lines)
import static org.assertj.core.api.Assertions.assertThat;
final class MutableClock extends Clock {
    static MutableClock of(Instant initial, ZoneId zone) {
    void advance(Duration delta) {
    void setInstant(Instant next) {
    @Override public ZoneId getZone() { return zone; }
    @Override public Clock withZone(ZoneId newZone) { return new MutableClock(current, newZone); }
    @Override public Instant instant() { return current.get(); }
class SessionLeaseAndCutoffTest {
    @Test
    void expiresExactlyAtTtlBoundaryAndCatchesSystemClockAndZoneLeaks() {
        assertThat(nyStore.issuedLocalDate("sess-1")).isEqualTo(LocalDate.of(2020, 2, 28));
        assertThat(nzStore.issuedLocalDate("sess-2")).isEqualTo(LocalDate.of(2020, 2, 29));
        assertThat(nyStore.isActive("sess-1")).isTrue();
        assertThat(nyStore.isActive("sess-1")).isFalse();
    @Test
    void resolvesSpringForwardGapAndFallBackOverlapExplicitly() {
        assertThat(ny.getRules().getValidOffsets(gapLocal)).isEmpty();
        assertThat(resolvedGap).isEqualTo(ZonedDateTime.parse("2026-03-08T03:30:00-04:00[America/New_York]"));
        assertThat(ny.getRules().getValidOffsets(overlapLocal))
        assertThat(Duration.between(earlier.toInstant(), later.toInstant())).isEqualTo(Duration.ofHours(1));

### Block line 160 (20 lines)
class WeakSessionLeaseTest {
    @Test
    void weakCheckThatPassesEvenWhenProductionCallsInstantNow() {
        assertThat(store.isActive("sess-1")).isTrue();

### Block line 199 (83 lines)
import static org.assertj.core.api.Assertions.assertThat;
class DeterministicUuidAndJitterTest {
    static int compareUnsigned128(UUID a, UUID b) {
    static long extractEpochMillis(UUID u) {
    @Test
    void enforcesRfc9562LayoutMonotonicityAndClockRollbackPinning() {
        assertThat(u1.version()).isEqualTo(7);
        assertThat(u1.variant()).isEqualTo(2);
        assertThat(extractEpochMillis(u1)).isEqualTo(t0.toEpochMilli());
        assertThat(extractEpochMillis(u2)).isEqualTo(t0.toEpochMilli());
        assertThat(compareUnsigned128(u1, u2)).isLessThan(0);
        assertThat(u1.toString().compareTo(u2.toString())).isNegative();
        assertThat(extractEpochMillis(u3)).isEqualTo(t0.toEpochMilli());
        assertThat(compareUnsigned128(u2, u3)).isLessThan(0);
        assertThat(new MonotonicUuidV7Generator(replayClock, replayRng).next()).isEqualTo(u1);
    @Test
    void provesFullJitterBoundsAndNonDegenerateSpreadDeterministically() {
        assertThat(BackoffMath.fullJitterMillis(6, 100, 5_000, minRng)).isEqualTo(0L);
        assertThat(BackoffMath.fullJitterMillis(6, 100, 5_000, maxRng)).isEqualTo(5_000L);
            assertThat(d).isBetween(0L, 1_600L);
        assertThat(mean).isBetween(727.0, 873.0);
        assertThat(unique.size()).isGreaterThan(500);
    private static final class BoundaryRandomGenerator implements RandomGenerator {
        @Override public long nextLong() { return max ? Long.MAX_VALUE : 0L; }
        @Override public long nextLong(long origin, long bound) { return max ? bound - 1 : origin; }
        @Override public int nextInt(int bound) { return max ? bound - 1 : 0; }

### Block line 285 (24 lines)
class WeakUuidAndJitterTest {
    @Test
    void weakUuidCheckPassesEvenForBrokenUuidV4OrReversedOrder() {
        assertThat(id).isNotNull();
        assertThat(id.toString()).hasSize(36);
    @Test
    void flakyUnseededJitterCheckSurvivesNoJitterMutant() {
        assertThat(delay).isBetween(0L, 1_600L);

### Block line 336 (48 lines)
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
class HardenedAsyncDispatchTest {
    @Test
    void deliversExactlyOnceAndFailsFastOnTerminalError() {
                        assertThat(dispatcher.statusOf("order-99")).isEqualTo(Status.DELIVERED);
                        assertThat(dispatcher.deliveryCount("order-99")).isEqualTo(1);

### Block line 387 (20 lines)
class FlakyAsyncDispatchTest {
    @Test
    void looksRightButMasksExceptionsAndMissesDuplicateDelivery() {

### Block line 434 (82 lines)
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
final class ScriptedCall<T> implements Supplier<T> {
    public T get() {
class DeterministicRetryOrchestratorTest {
    @Test
    void enforcesCappedBackoffProgressionInZeroWallTime() {
        assertThat(result).isEqualTo("OK");
        assertThat(remote.invocations()).isEqualTo(5);
        assertThat(recordedSleeps).containsExactly(
    @Test
    void failsFastWithZeroSleepsOnNonRetryableClientError() {
        assertThatThrownBy(() -> executor.execute(remote))
        assertThat(remote.invocations()).isEqualTo(1);
        assertThat(recordedSleeps).isEmpty();

### Block line 519 (19 lines)
class WeakRetryTest {
    @Test
    void slowAndBlindToBackoffCapAndNonRetryableClassification() {
        assertThat(executor.execute(remote)).isEqualTo("OK");

### Block line 563 (52 lines)
public final class BillingCutoffScheduler {
    public BillingCutoffScheduler(Clock clock) {
    public LocalDate billingDateForCycle(LocalDate anchorDate, int cycleIndex) {
    public ZonedDateTime resolveCutoff(LocalDate billingDate, LocalTime localCutoffTime) {
    public boolean isPastGraceDeadline(LocalDate billingDate, LocalTime localCutoffTime, Duration grace) {
    public ZonedDateTime nextDailyRenewal(ZonedDateTime previousRenewal) {
    public LocalDate todayInBillingZone() {

### Block line 635 (46 lines)
public final class MonotonicUuidV7Generator {
    private static final long MAX_TS_48 = (1L << 48) - 1;
    private static final int MAX_COUNTER_12 = 0xFFF; // 4095
    private static final int SEED_GUARD_MASK = 0x7FF; // clears top bit -> >= 2048 increments/ms
    public MonotonicUuidV7Generator(InstantSource clock, RandomGenerator random) {
    public synchronized UUID next() {

### Block line 701 (141 lines)
public final class SlidingWindowCircuitBreaker {
    public enum State { CLOSED, OPEN, HALF_OPEN }
    public static final class CallNotPermittedException extends RuntimeException {
        public CallNotPermittedException(String msg) { super(msg); }
    public SlidingWindowCircuitBreaker(Clock clock, int windowSeconds, int minCalls,
    public synchronized State state() { return state; }
    public <T> T execute(Supplier<T> call) {
    private synchronized void acquirePermission() {
    private synchronized void onIgnoredException() {
    private synchronized void onOutcome(boolean failed) {
    private void evaluateClosedWindow(long nowSec) {
    private void transitionToOpen(Instant now) {
    private void transitionToClosed() {

### Block line 862 (82 lines)
public final class JitteredRetryOrchestrator {
    public static final class RetryableException extends RuntimeException {
        public RetryableException(String msg, Duration retryAfter) {
        public Optional<Duration> retryAfter() { return Optional.ofNullable(retryAfter); }
    public JitteredRetryOrchestrator(int maxAttempts, Duration baseDelay, Duration maxDelay,
    public <T> T execute(Supplier<T> action) {
    public int retriesConsumed() { return retriesConsumed; }

### Block line 964 (102 lines)
public final class IdempotentOutboxProcessor {
    public record Command(String idempotencyKey, String payloadHash, String aggregateId, String eventPayload) {}
    public record Receipt(String receiptId, boolean replayed) {}
    public enum OutboxStatus { PENDING, PUBLISHED, DEAD_LETTER }
    public static final class PayloadMismatchException extends RuntimeException {} // HTTP 422
    public static final class ConcurrentRequestException extends RuntimeException {} // HTTP 409
    public static final class PermanentBrokerException extends RuntimeException {} // Poison pill
    public static final class TransientBrokerException extends RuntimeException {} // Retryable 503
    public interface DomainExecutor { String execute(Command cmd); }
    public interface MessageBroker { void publish(String eventId, String aggregateId, String payload); }
    public static final class OutboxEntry {
        public final String eventId;
        public final String aggregateId;
        public final String payload;
        public OutboxStatus status = OutboxStatus.PENDING;
        public int deliveryAttempts = 0;
    private record IdempotencyRecord(String payloadHash, boolean inProgress, String receiptId, Instant expiresAt) {}
    public IdempotentOutboxProcessor(Clock clock, Duration keyTtl, int maxDeliveryAttempts,
    public Receipt handle(Command cmd) {
            // Atomic local commit: record COMPLETED + append PENDING outbox event
    public int relayPendingOnce() {
    public List<OutboxEntry> outboxSnapshot() { return List.copyOf(outbox); }