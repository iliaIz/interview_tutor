package spike;

import java.util.List;

/** Immutable bundle definition for the Spec 76 spike harness (S1, S2a, S2b). */
final class SpikeBundle {

    static final String S1 = "S1";
    static final String S2A = "S2a";
    static final String S2B = "S2b";

    final String id;
    final int soak;
    final String testFixtureRelPath;
    final String semanticFixtureRelPath;
    final String semanticClassName;
    final String capability;
    final List<String> expectedEvents;
    final List<String> expectedClosed;

    private SpikeBundle(String id, int soak, String testFixtureRelPath, String semanticFixtureRelPath,
                        String semanticClassName, String capability, List<String> expectedEvents,
                        List<String> expectedClosed) {
        this.id = id;
        this.soak = soak;
        this.testFixtureRelPath = testFixtureRelPath;
        this.semanticFixtureRelPath = semanticFixtureRelPath;
        this.semanticClassName = semanticClassName;
        this.capability = capability;
        this.expectedEvents = expectedEvents;
        this.expectedClosed = expectedClosed;
    }

    static SpikeBundle parse(String id) {
        if (id == null || id.isBlank()) {
            throw new IllegalArgumentException("Bundle id is required (S1, S2a, S2b)");
        }
        return switch (id) {
            case S1 -> new SpikeBundle(
                S1, 100,
                "spike/SpikeFixtureTest.java",
                "spike/semantic/SpikeSemanticFixture.java",
                "spike.semantic.SpikeSemanticFixture",
                "@RegisterExtension @Order onion + ExtensionContext.Store AutoCloseable cleanup + AssertJ SoftAssertions "
                    + "(JUnit 6.1.3 / AssertJ 3.27.7)",
                List.of("outer:afterAll", "test:two"),
                List.of("class-cleanup"));
            case S2A -> new SpikeBundle(
                S2A, 100,
                "spike/s2a/SpikeFixtureTest.java",
                "spike/semantic/SpikeS2aSemanticFixture.java",
                "spike.semantic.SpikeS2aSemanticFixture",
                "Mockito 5.25.0 mockito-proxy interfaces-only dynamic proxy stubbing, ArgumentCaptor.captor "
                    + "and concrete-class rejection (no ByteBuddy instrumentation)",
                List.of("proxy:interface-stub", "proxy:argument-captor", "proxy:concrete-rejected",
                    "proxy:jdk-proxy-class", "proxy:framework-noop"),
                List.of("proxy:cleanup"));
            case S2B -> new SpikeBundle(
                S2B, 1000,
                "spike/s2b/SpikeFixtureTest.java",
                "spike/semantic/SpikeS2bSemanticFixture.java",
                "spike.semantic.SpikeS2bSemanticFixture",
                "Mockito 5.25.0 inline ByteBuddy MockedConstruction<LegacyComplianceClient> try-with-resources "
                    + "construction counting and deterministic cleanup",
                List.of("construction:counted", "construction:initializer", "construction:closed",
                    "construction:real-after-close", "construction:sealed-pattern"),
                List.of("construction:closed"));
            default -> throw new IllegalArgumentException("Unsupported spike bundle: " + id);
        };
    }

    boolean isS2a() {
        return S2A.equals(id);
    }

    boolean isS2b() {
        return S2B.equals(id);
    }

    boolean isS1() {
        return S1.equals(id);
    }
}
