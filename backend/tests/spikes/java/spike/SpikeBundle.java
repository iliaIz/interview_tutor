package spike;

import java.util.List;

/** Immutable bundle definition for the Spec 76 spike harness (S1, S2a, S2b, S3). */
final class SpikeBundle {

    static final String S1 = "S1";
    static final String S2A = "S2a";
    static final String S2B = "S2b";
    static final String S3 = "S3";

    /** One semantic-gate fixture compiled for the bundle with its expected evidence. */
    record SemanticFixture(String relPath, String className, List<String> expectedEvents,
                           List<String> expectedClosed) {
    }

    final String id;
    final int soak;
    final String testFixtureRelPath;
    final List<SemanticFixture> semanticFixtures;
    final String capability;

    private SpikeBundle(String id, int soak, String testFixtureRelPath,
                        List<SemanticFixture> semanticFixtures, String capability) {
        this.id = id;
        this.soak = soak;
        this.testFixtureRelPath = testFixtureRelPath;
        this.semanticFixtures = semanticFixtures;
        this.capability = capability;
    }

    static SpikeBundle parse(String id) {
        if (id == null || id.isBlank()) {
            throw new IllegalArgumentException("Bundle id is required (S1, S2a, S2b, S3)");
        }
        return switch (id) {
            case S1 -> new SpikeBundle(
                S1, 100,
                "spike/SpikeFixtureTest.java",
                List.of(new SemanticFixture(
                    "spike/semantic/SpikeSemanticFixture.java",
                    "spike.semantic.SpikeSemanticFixture",
                    List.of("outer:afterAll", "test:two"),
                    List.of("class-cleanup"))),
                "@RegisterExtension @Order onion + ExtensionContext.Store AutoCloseable cleanup + AssertJ SoftAssertions "
                    + "(JUnit 6.1.3 / AssertJ 3.27.7)");
            case S2A -> new SpikeBundle(
                S2A, 100,
                "spike/s2a/SpikeFixtureTest.java",
                List.of(new SemanticFixture(
                    "spike/semantic/SpikeS2aSemanticFixture.java",
                    "spike.semantic.SpikeS2aSemanticFixture",
                    List.of("proxy:interface-stub", "proxy:argument-captor", "proxy:concrete-rejected",
                        "proxy:jdk-proxy-class", "proxy:framework-noop"),
                    List.of("proxy:cleanup"))),
                "Mockito 5.25.0 mockito-proxy interfaces-only dynamic proxy stubbing, ArgumentCaptor.captor "
                    + "and concrete-class rejection (no ByteBuddy instrumentation)");
            case S2B -> new SpikeBundle(
                S2B, 1000,
                "spike/s2b/SpikeFixtureTest.java",
                List.of(new SemanticFixture(
                    "spike/semantic/SpikeS2bSemanticFixture.java",
                    "spike.semantic.SpikeS2bSemanticFixture",
                    List.of("construction:counted", "construction:initializer", "construction:closed",
                        "construction:real-after-close", "construction:sealed-pattern"),
                    List.of("construction:closed"))),
                "Mockito 5.25.0 inline ByteBuddy MockedConstruction<LegacyComplianceClient> try-with-resources "
                    + "construction counting and deterministic cleanup");
            case S3 -> new SpikeBundle(
                S3, 100,
                "spike/s3/SpikeFixtureTest.java",
                List.of(
                    new SemanticFixture(
                        "spike/semantic/SpikeS3U1AdviceFixture.java",
                        "spike.semantic.SpikeS3U1AdviceFixture",
                        List.of("u1:problem-detail-media-type", "u1:idempotency-first", "u1:idempotency-replay",
                            "u1:etag-if-match", "u1:weak-etag-412", "u1:scrubbed-500", "u1:strict-media-type"),
                        List.of("u1:advice-cleanup")),
                    new SemanticFixture(
                        "spike/semantic/SpikeS3ValidationFixture.java",
                        "spike.semantic.SpikeS3ValidationFixture",
                        List.of("validation:group-sequence-short-circuit", "validation:el-literal",
                            "validation:cross-field", "validation:indexed-paths", "validation:query-param-422",
                            "validation:malformed-json-400"),
                        List.of("validation:validator-closed")),
                    new SemanticFixture(
                        "spike/semantic/SpikeS3JacksonMoneyFixture.java",
                        "spike.semantic.SpikeS3JacksonMoneyFixture",
                        List.of("jackson:polymorphic-type", "jackson:money-scale", "jackson:offset-preserved",
                            "jackson:type-reference", "jackson:trailing-rejected", "jackson:pii-masked",
                            "jackson:non-extensible"),
                        List.of("jackson:cleanup")),
                    new SemanticFixture(
                        "spike/semantic/SpikeS3SchemaFixture.java",
                        "spike.semantic.SpikeS3SchemaFixture",
                        List.of("schema:classpath-loaded", "schema:v1-valid", "schema:closed-v2-rejected",
                            "schema:tolerant-reader", "schema:format-assertion", "schema:unsupported-version-400",
                            "schema:headers"),
                        List.of("schema:cleanup"))),
                "Standalone Spring WebMvc 7.1.1 + single Jackson 2.22.1 + Hibernate Validator 9.2.0.Final "
                    + "with ParameterMessageInterpolator + JSONAssert/json-path/networknt 2.0.8 offline "
                    + "(no full ApplicationContext, no network)");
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

    boolean isS3() {
        return S3.equals(id);
    }
}
