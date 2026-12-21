### Block line 72 (41 lines)
@Test
void executesTransferOnlyWhenBalanceSufficient() {
    when(ledger.findBalance("acc-42")).thenReturn(10_000L);
    assertThat(status).isEqualTo(PayoutStatus.DISPATCHED);
    verify(gateway).transfer("acc-42", 4_500L); // Убивает мутанты искажения суммы и accountId
@Test
void blocksGatewayCallWhenBalanceInsufficient() {
    when(ledger.findBalance("acc-42")).thenReturn(1_000L);
    assertThat(status).isEqualTo(PayoutStatus.INSUFFICIENT_FUNDS);
    verify(gateway, never()).transfer(anyString(), anyLong()); // Убивает мутант пропущенного return
@Test
void brittleAndBlindPayoutTest() {
    when(ledger.findBalance("acc-42")).thenReturn(10_000L);
    verify(ledger).findBalance("acc-42");             // ЛОМАЕТ РЕФАКТОРИНГ: кэш/batch-чтение уронит тест
    verify(gateway).transfer(anyString(), anyLong()); // МУТАНТ ВЫЖИВАЕТ: transfer("acc-42", 0L) пройдет!

### Block line 118 (34 lines)
class TieredFeeCalculatorStrongTest {
    @Test
    void normalizesCurrencyBeforeQueryingFeeTable() {
        when(rates.feeBps("USD", 10_000L)).thenReturn(250);
        assertThat(fee).isEqualTo(250L);
        // немедленный PotentialStubbingProblem еще до проверки assertThat(0L).isEqualTo(250L).
class TieredFeeCalculatorWeakTest {
    @Test
    void lenientHidesArgumentMismatchOnZeroFeeFallback() {
        when(rates.feeBps("USD", 10_000L)).thenReturn(0);   // Льготный тариф 0 б.п.
        when(rates.feeBps("EUR", 10_000L)).thenReturn(150); // Мертвый стаб не вызывает ошибку
        assertThat(fee).isZero();

### Block line 157 (30 lines)
@Test
void flushesExactChunksBeforeBufferReuse() {
    }).when(transport).sendBatch(anyList());
    assertThat(snapshots).containsExactly(List.of("e1", "e2"), List.of("e3"));
@Test
void captorSeesClearedBufferAndMissesPayloadMutants() {
    verify(transport, times(2)).sendBatch(captor.capture());
    assertThat(captor.getAllValues()).hasSize(2);

### Block line 192 (32 lines)
@Test
void reservesEachLegAroundPaymentChargeWithoutBlockingMetrics() {
    order.verify(inventory, calls(1)).reserve("leg-1");
    order.verify(payment).charge(5_000L);
    order.verify(inventory, calls(1)).reserve("leg-2");
@Test
void greedyInOrderAndLeadingCallBlindSpot() {
    order.verify(inventory, times(1)).reserve(anyString());

### Block line 230 (27 lines)
@Test
void overridesExternalLookupWithoutTriggeringRealSideEffect() {
    doReturn(150L).when(spy).fetchExternalTariff("EU");
    doNothing().when(spy).recordAuditTrail(anyString());
    assertThat(total).isEqualTo(1_150L);
    verify(spy).recordAuditTrail("EU:1150");
// СКРЫТЫЙ АНТИПАТТЕРН: when(spy.foo()) дергает реальный метод + проверка исходного объекта вместо копии
@Test
void whenOnSpyFiresRealMethodAndOriginalInstanceDiverges() {
    when(spy.fetchExternalTariff("EU")).thenReturn(150L);
    assertThat(real.getQuotesComputed()).isEqualTo(1); // Падает: фактически 0

### Block line 262 (31 lines)
// СИЛЬНЫЙ ТЕСТ: eq() для согласованности стека + assertArg с полной диагностикой всех полей
@Test
void publishesComplianceAlertWithAllMandatoryFields() {
    verify(client).publish(
        assertArg(payload -> assertThat(payload).satisfies(
            p -> assertThat(p.tenantId()).isEqualTo("tenant-9"),
            p -> assertThat(p.code()).isEqualTo("AML_04"),
            p -> assertThat(p.riskScore()).isEqualTo(92)
@Test
void corruptedMatcherStackAndMisusedArgThat() {
    verify(client).publish("HIGH", argThat(p -> {
        assertThat(p.code()).isEqualTo("AML_04");