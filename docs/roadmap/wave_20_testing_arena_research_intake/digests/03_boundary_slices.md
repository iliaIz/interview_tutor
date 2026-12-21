---
report_title: "In-Process Boundary Slices for Java 21 API and Contract Testing"
source_file: "docs/roadmap/wave_20_testing_arena_research_intake/reports_prose/03_In_Process_Boundary_Slices_for_Java_21_API_and_Contract_Test.prose.md"
source_line_count: 315
code_index: "docs/roadmap/wave_20_testing_arena_research_intake/reports_prose/03_In_Process_Boundary_Slices_for_Java_21_API_and_Contract_Test.code-index.md"
intake_wave: "wave_20_testing_arena_research_intake"
core_thesis: "Reject full @WebMvcTest ApplicationContext boot per isolated mutant; standardize on a pre-warmed, offline standalone classpath (MockMvcBuilders.standaloneSetup / MockMvcTester.of, real Jackson, Hibernate Validator with ParameterMessageInterpolator, offline Draft 2020-12 schema validation) because the report's analytical budget model puts full contexts at ~360.3 MB peak RSS and ~2,800 ms cold latency versus ~195.5 MB peak and ~380 ms cold / ~35 ms warm for standalone JARs inside the 384 MB / 2,500 ms sandbox."
---

# Digest 03 — In-Process Boundary Slices for Java 21 API and Contract Testing

> Read-only intake digest. All `L<n>` citations refer to the source prose extract (315 lines). No repo code was modified.

## 1. Core Thesis

The report argues that InterviewPrep AI's Testing & Mutation Arena should **stop booting a full Spring `ApplicationContext` per mutant** and instead run boundary katas against a **pre-warmed, offline standalone classpath** (`[REAL-CLASSPATH-SPIKE]`): `MockMvcBuilders.standaloneSetup` / `MockMvcTester.of`, the production-configured Jackson `JsonMapper`/`ObjectMapper`, Hibernate Validator with `ParameterMessageInterpolator` (no EL engine), and classpath-mapped JSON Schema Draft 2020-12 validation via `networknt` `SchemaRegistry` or `json-sKema` (L2).

The argument is resource-economic, not stylistic: because JVM class identity is `(ClassLoader, binary name)`, Spring's TestContext cache cannot reuse an `ApplicationContext` across baseline and mutant runs, so baseline + 4–5 mutants force six sequential context boots in isolated classloaders, multiplying classloading, scanning, condition evaluation, and proxy metaspace churn (L19–L20). The report models full `@WebMvcTest` at ~360.3 MB peak RSS / ~2,800 ms cold / ~950 ms per mutant (~7,550 ms for six runs) with only ~23.7 MB OOM headroom, versus standalone at ~185.0 MB steady / ~195.5 MB peak / ~380 ms cold / ~35 ms warm (~555 ms for six runs) (L2, L26, L46).

The report is explicit that the three-profile comparison is an **analytical budget model** projected from verified NMT measurements and Maven Central artifact sizes, not a direct benchmark; a 100-iteration soak test in the real 384 MB / 512 PID container remains mandatory before locking JVM flags (L2, L292).

## 2. Key Empirical and Numeric Facts

### 2.1 Sandbox Envelope and Budget Model

| Metric | Value | Source |
| --- | --- | --- |
| Resident JVM container | 384 MB RAM, 512 PIDs, zero outbound sockets | L2, L19 |
| Hard per-test timeout | 2,500 ms | L2, L19 |
| Evaluation shape | baseline + 4–5 hidden semantic mutants, each in a fresh isolated `ClassLoader`; candidate tests compiled in memory via `javac` | L19–L20 |
| Full `@WebMvcTest` per mutant | ~360.3 MB peak RSS; ~2,800 ms cold; ~950 ms/mutant; ~7,550 ms for 6 runs; ~23.7 MB headroom | L2, L46 |
| Standalone Profile B | ~13.9 MB bundle (~13.94 MB combined); ~185.0 MB steady; ~195.5 MB peak; ~380 ms cold; ~35 ms warm; ~555 ms for 6 runs | L2, L26, L42 |
| NMT starter measurement | 5,642 classes; 76.3 MB non-heap; 209 MB RSS idle; 4.5 s median startup on 1 vCPU | L25 |
| NMT non-heap split | 31.7 MB Metaspace+Class, 10.5 MB Symbol, 14.4 MB Code Cache, 2.6 MB thread stacks, 17.1 MB GC/internal arenas | L25 |
| Scaling law | ~8 MB non-heap and 0.8–0.95 s startup per 1,000 extra loaded classes | L25 |
| 256 MB viability | Spring Boot on Java 21 "struggled severely"; 512 MB recommended (`pvrlabs.xyz`) | L25 |
| In-memory `javac` heap | ~45 MB modeled peak | L25 |
| Generic-stub bridge | ~120 modeled classes, ~2 MB non-heap, ~4 ms/test | L39 |
| Container JVM flags | `-XX:+UseSerialGC`, `-XX:MaxRAMPercentage=55.0`, `-XX:MaxMetaspaceSize=96m`; non-heap retains ~45% of 384 MB | L31 |
| Mandatory soak | 100 iterations in the real 384 MB / 512 PID container, `jcmd VM.native_memory summary`, Metaspace reclamation checks | L292 |

NMT source attribution: `systemi.in`, December 2026, Eclipse Temurin Java 21, Spring Boot 3.5.7, 1 vCPU, SerialGC, `-Xmx256m -Xms256m`, median of 5 container runs (L25).

### 2.2 Maven Central Artifact Footprints

| Artifact | Size | Source |
| --- | --- | --- |
| `spring-webmvc` | 1.0 MB | L26 |
| `jackson-databind` | 1.6 MB (2.18.x); 1.8 MB (3.1.0) | L26 |
| `hibernate-validator` | 1.3 MB | L26 |
| `com.networknt:json-schema-validator` | 517 KB | L26, L45 |
| `com.jayway.jsonpath:json-path` | 270 KB | L26, L45 |
| `org.skyscreamer:jsonassert` | 30 KB | L26, L45 |
| `spring-boot-autoconfigure` (excluded from Profile B) | 2.0 MB | L26 |
| JSONAssert + json-path + networknt combined | under 850 KB | L45 |

### 2.3 Version, Specification, and Advisory Register

| Item | Date / Version | Source |
| --- | --- | --- |
| Spring Framework 7.0 GA | 2025-11-13; late-2026 line 7.0.12 / 7.1.1 | L3 |
| Spring Boot 4.0 GA | 2025-11-20; 4.0.10 API line | L3 |
| Spring Boot 3.5 OSS EOL | 2026-06-30 (BellSoft migration guide) | L3 |
| Jackson 2.x | `2.21.10` LTS, `2.23.1` latest; `2.18.x` LTS closes ~end 2026 (HeroDevs) | L126 |
| Jackson 3.x | `3.0.0` GA 2025-10-03 (closed transitional); `3.1.10` LTS; `3.3.1` | L126 |
| Jakarta Validation 3.1 | Final 2024-03-28; published April 2024; ballot 2024-05-01 | L99 |
| Hibernate Validator 9.x | e.g. `9.1.4.Final` / `9.2.0.Final` | L99 |
| RFC 9457 | 2023-07-31; obsoletes RFC 7807 (2016-03) | L3, L68 |
| RFC 9110 | Current HTTP Semantics; Section 13.1.1 strong `If-Match` only | L82, L302 |
| `draft-ietf-httpapi-idempotency-key-header-09` | 2026-11-21; expires 2027-05-25; not an RFC | L82, L292, L303 |
| JSON Schema Draft 2020-12 | 2022-06-16 | L3, L162 |
| OpenAPI | 3.1.0 (2021-02-15), 3.1.2 (2025-09-19), 3.2.0 (2025-09-19), 3.2.1 (2026-09-10) | L162 |
| `networknt` | `3.0.9` (2026-11-03; adopter logs note Jackson 3 target); `1.5.7`/`1.5.8` (Jackson 2.18.x) | L163, L310 |
| `JSONAssert` | `1.5.3` (2024-06-28) | L310 |
| Pact JVM 4.6.17 | July 2026 migration report: socketless `MockMvcTestTarget` fails with `NoSuchMethodError` on Spring Framework 7 / Boot 4 | L48, L295 |

### 2.4 Security Advisories

| Advisory | Mechanism | Fix / mitigation | Source |
| --- | --- | --- | --- |
| `CVE-2020-10693` (GHSL-2020-020) | EL parser sanitation bypass (`$\A{...}`) when custom validators concatenate untrusted input into violation templates; published 2020-05-06 / advisory 2020-05-11 | Mitigate with `ParameterMessageInterpolator` or `addExpressionVariable` against static templates | L108–L109, L307 |
| `CVE-2017-7525` | `Id.CLASS` / default typing RCE hazard on untrusted JSON | Avoid default typing; strict `PolymorphicTypeValidator` | L137, L308 |
| `CVE-2026-142546` (`GHSA-wvjw-39xc-4jxc`) | `JsonTypeInfo.As.PROPERTY` discriminator placed last in nested polymorphic objects re-buffers preceding tokens into a `TokenBuffer` at every level: O(document size × nesting depth) CPU/memory amplification; 2 MB nested document ~10 s instead of 0.2 s, or 2 GB heap exhaustion; published 2026-12-15 | `2.21.10`, `2.23.1`, `3.1.10`, `3.3.1` | L140, L308 |
| `CVE-2026-150521` (`GHSA-6rrf-47c2-6jh9`) | `JsonTypeInfo.Id.DEDUCTION` fed a JSON array resolves element 0 as a class name, bypassing `DefaultBaseTypeLimitingValidator` unsafe-base checks on `Object`/`Serializable`/`Comparable`; published 2026-12-15 | `2.18.13`, `2.21.10`, `2.23.1`, `3.1.10`, `3.3.1` | L141, L308 |

Primary-source identifiers/URLs stated in the report: `https://datatracker.ietf.org/doc/html/rfc9457`, `https://www.rfc-editor.org/info/rfc9457/`, `https://www.rfc-editor.org/info/rfc9110/`, `https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header`, `https://jakarta.ee/specifications/bean-validation/3.1/`, `https://securitylab.github.com/advisories/GHSL-2020-020-hibernate-validator/`, `https://www.cve.org/CVERecord?id=CVE-2020-10693`, `https://nvd.nist.gov/vuln/detail/cve-2017-7525`, `https://nvd.nist.gov/vuln/detail/CVE-2026-142546`, `https://github.com/FasterXML/jackson-databind/security/advisories/GHSA-6rrf-47c2-6jh9`, `https://json-schema.org/draft/2020-12`, `https://spec.openapis.org/oas/`, `https://github.com/networknt/json-schema-validator/blob/master/doc/migration-2.0.0.md`, `https://github.com/erosb/json-sKema`, `https://jsonassert.skyscreamer.org/apidocs/org/skyscreamer/jsonassert/JSONCompareMode.html` (L301–L310).

## 3. Feasibility Classification Matrix (Exact Tags)

| Capability | Tag | Report rationale |
| --- | --- | --- |
| Plain Java 21 DTO/record tests; basic `MockMvc` happy path in existing custom stub | `[IN-SANDBOX-NOW]` | Runnable today on JDK 21 + existing `runner/stubs`; lacks real Jackson modifiers, polymorphic validators, RFC 9457 negotiation, Hibernate Validator semantics (L38) |
| Generic reflection HTTP dispatcher removing hardcoded kata advice/class names (`@RestControllerAdvice`, `@ExceptionHandler`, `@RequestHeader`, consumes/produces, 415/406/400 dispatch) | `[GENERIC-STUB-ENHANCEMENT]` | Removes current debt (~120 modeled classes, ~2 MB non-heap, ~4 ms/test); cleanup bridge, not a permanent substitute (L39) |
| Generic `ProblemDetail` stub honoring RFC 9457 defaults (`about:blank`, `application/problem+json`, top-level extensions, status parity) | `[GENERIC-STUB-ENHANCEMENT]` | Pure Java 21, <1 ms overhead; stages RFC 9457 katas before the real classpath spike (L40) |
| Generic JSON structural diff (`STRICT`, `LENIENT`, `NON_EXTENSIBLE`, `STRICT_ORDER`) plus raw substring PII checks | `[GENERIC-STUB-ENHANCEMENT]` | Pure JDK tree comparator; bridges until real `jsonassert` (30 KB) is bundled (L41) |
| Real `spring-webmvc` + `spring-test` (`standaloneSetup`, `MockMvcTester.of`, `RestTestClient.bindToController`, `setControllerAdvice`/`setValidator`/`setMessageConverters`/`setApiVersionStrategy`) | `[REAL-CLASSPATH-SPIKE]` | Recommended core upgrade: ~13.94 MB bundle, ~195.5 MB peak, ~380 ms cold / ~35 ms warm (L42) |
| Real Jackson `2.21.10+` LTS or `3.1.10+` LTS (`JsonMapper.builder()`, `ValueSerializerModifier`/`BeanSerializerModifier`, `BasicPolymorphicTypeValidator`, `FAIL_ON_SUBTYPE_CLASS_NOT_REGISTERED`, `STRIP_TRAILING_BIGDECIMAL_ZEROES`, `JacksonTester.initFields`) | `[REAL-CLASSPATH-SPIKE]` | 1.6–1.8 MB JAR; needed for polymorphic security, `List<T>` erasure, BigDecimal laws, `@JsonView`, deep modifiers; pin December 2026 patched versions (L43) |
| Real Jakarta Validation 3.1 + Hibernate Validator 9.x with `ParameterMessageInterpolator` + Spring `LocalValidatorFactoryBean` | `[REAL-CLASSPATH-SPIKE]` | 1.3 MB JAR; real Record validation, `@GroupSequence`, indexed container paths, `addPropertyNode`, no EL footprint (L44) |
| Real `jsonassert` (30 KB) + `json-path` (270 KB) + offline `networknt` `SchemaRegistry` (517 KB) or `json-sKema` | `[REAL-CLASSPATH-SPIKE]` | Combined <850 KB; `networknt` 2.0+/3.x disables external fetches by default; validates Draft 2020-12 and OpenAPI 3.1/3.2 offline (L45) |
| Full `@WebMvcTest` / `@JsonTest` context boot per isolated mutant | `[REAL-CLASSPATH-SPIKE]` *(Rejected after modeling)* | ~360.3 MB peak (+23.7 MB headroom), ~2,800 ms cold, ~950 ms/mutant (~7,550 ms for 6 runs); breaches 2,500 ms (L46) |
| Atlassian `swagger-request-validator-spring-webmvc` | `[REAL-CLASSPATH-SPIKE]` *(Rejected)* | Transitive Guava/Rhino/legacy Jackson 2.11 and `json-schema-validator` 2.2.14 with dense CVE history; historical OpenAPI 3.1 path-parameter gaps (L47) |
| Pact JVM consumer/broker, WireMock HTTP server, Specmatic, Testcontainers, `@SpringBootTest(RANDOM_PORT)` | `[OUT-OF-SCOPE-INFRA]` | Requires TCP sockets, brokers/networks, Docker, or >2,500 ms boot; Pact 4.6.17 `NoSuchMethodError` on Spring 7 / Boot 4 (L48) |

## 4. Boundary Mechanics Captured by the Report

### 4.1 Six-Stage HTTP Pipeline

Direct `controller.createTransfer(dto)` calls execute only stage 4 and bypass five layers: (1) `DispatcherServlet` routing/content negotiation, (2) Jackson deserialization, (3) Jakarta Validation, (5) `@RestControllerAdvice` translation, (6) serialization/PII redaction (L51–L60). The slice assertions therefore observe the final `MockHttpServletResponse` wire bytes, not Java objects.

### 4.2 In-Process Facades

- **`MockMvcBuilders.standaloneSetup`**: no `ApplicationContext`; a bare build omits `@ControllerAdvice`, production `HttpMessageConverter`s (including `ProblemDetailJacksonMixin`), custom `Validator`, and Spring 7 `ApiVersionStrategy`; production-faithful slices must explicitly call `setControllerAdvice`, `setMessageConverters`, `setValidator`, `setContentNegotiationManager`, `setApiVersionStrategy` (L63).
- **`MockMvcTester`** (Spring Framework 6.2+): AssertJ-first, no checked exceptions; `MockMvcTester.of(List.of(controller), builder -> ...)` with `.withHttpMessageConverters(...)`; assertions include `hasStatus`, `hasContentTypeCompatibleWith`, `hasHeader`, `bodyJson().isStrictlyEqualTo/isLenientlyEqualTo/doesNotHavePath`, `bodyText()`, `failure()` (L64). Report notes it runs on both the Boot 3.4/3.5 baseline and Boot 4.0 (L287).
- **`RestTestClient`** (Spring Framework 7.0+): five binding modes (`bindToController`, `bindToMockMvc`, `bindToApplicationContext`, `bindToRouterFunction`, `bindToServer`); `bindToController` needs no context; multipart support still open under `#35569`; unavailable on Boot 3.4/3.5 (L65, L287).
- **`@WebMvcTest`** (Boot 4): moved to `org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest` in `spring-boot-starter-webmvc-test`; `@MockitoBean` supersedes `@MockBean`; rejected only for per-mutant isolated-classloader execution (L65).

### 4.3 RFC 9457 Problem Details

`application/problem+json` is mandatory; an omitted `type` is interpreted as `"about:blank"`; `status` MUST match the HTTP status; `title` SHOULD be stable per problem type; `detail` is occurrence-specific and consumers SHOULD NOT parse it; `instance` defaults to the request path in Spring; extension members sit at top level and consumers MUST ignore unknown ones; Section 5 requires scrubbing stack traces, internal classes, and private data (L70–L79). Only registering `ProblemDetailJacksonMixin` unwraps `setProperty` keys to top level; otherwise Jackson emits nested `"properties"` (L78).

Status semantics (L84–L91): `400` malformed syntax / missing or invalid protocol header; `406` unacceptable `Accept`; `409` state conflict or in-flight idempotent retry; `412` failed `If-Match`/`If-Unmodified-Since` (including weak `W/"v1"`); `415` rejected request `Content-Type`; `422` well-formed but semantically invalid (validation failure, domain invariant, idempotency-key payload mismatch).

Spring Framework 7.0 native versioning: `ApiVersionStrategy` resolves path/header/query/media-type versions, `SemanticApiVersionParser`, `400` for `InvalidApiVersionException`/`MissingApiVersionException`, and `StandardApiVersionDeprecationHandler` emits RFC 9745 `Deprecation`, RFC 8594 `Sunset`, and `Link` headers (L82).

### 4.4 Jakarta Validation 3.1

Class-level cross-field validators must call `disableDefaultConstraintViolation()` and `buildConstraintViolationWithTemplate(...).addPropertyNode(...)`, otherwise violations bind to root `""` (L102). `@GroupSequence` short-circuits: a Phase-1 failure suppresses later groups; unordered groups evaluate non-deterministically (L103). Container-element constraints preserve indices (`items[1].sku`, `parts[1].<list element>`), unordered sets use `[]`, and dropping `@Valid` from `List<@Valid T>` silently disables element validation (L104). Because `validate()` returns an unordered `Set` and one field can violate multiple constraints, `Collectors.toMap` without a merge function throws `IllegalStateException: Duplicate key`; error arrays must be sorted by `(pointer, message)` (L105).

Three distinct HTTP translation paths: `HttpMessageNotReadableException` (Jackson rejects before validation), `MethodArgumentNotValidException` (`BindingResult`), and `HandlerMethodValidationException` for `@RequestParam`/`@PathVariable`/`@RequestHeader`/`List<@Valid T>` (Spring 6.2/7.0 uses `getParameterValidationResults()`, replacing 6.1's `getAllValidationResults()`) (L114–L118).

### 4.5 Jackson 2/3 Boundary Traps

Default flips that tests must account for: `FAIL_ON_UNKNOWN_PROPERTIES`, `WRITE_DATES_AS_TIMESTAMPS`, `SORT_PROPERTIES_ALPHABETICALLY`, `DEFAULT_VIEW_INCLUSION` (L13). JSTEP-1 moves core/databind to `tools.jackson.*` while `jackson-annotations` stays under `com.fasterxml.jackson.annotation`; databind annotations move to `tools.jackson.databind.annotation` and are **silently ignored** if Jackson 2 remains transitively present (L129). JSTEP-4 makes `JacksonException` unchecked, changing `@Transactional` rollback and letting broad handlers misclassify internal serialization bugs as `400` (L130). JSTEP-6 renames `JsonSerializer`→`ValueSerializer`, `SerializerProvider`→`SerializationContext`, `BeanSerializerModifier`→`ValueSerializerModifier` (L130). Boot 4's `@JsonComponent` moved to `org.springframework.boot.jackson2`; Jackson 3 uses `@JacksonComponent`, so an unmigrated `@JsonComponent` compiles but is bypassed (L130).

Records/sealed types: Jackson 3 auto-discovers `permits` implementations annotated `@JsonTypeName`; Jackson 2 still requires `@JsonSubTypes` (L135). Generic collection type erasure: `writeValueAsString(List<PaymentMethod>)` silently drops the discriminator that a single-element write preserves; fix with `writerFor(new TypeReference<List<...>>() {})`, a typed array, or a wrapper record (L136). `@JsonSubTypes` is **not** an allow-list for `Id.CLASS`; `FAIL_ON_SUBTYPE_CLASS_NOT_REGISTERED` arrived in Jackson 2.19 (`#5027`) and 3.0; a custom `BasicPolymorphicTypeValidator` replaces Jackson 3's `DefaultBaseTypeLimitingValidator`, and `allowIfBaseType(Plugin.class)` admits all unlisted subclasses (L137).

Money/time: tree reads coerce floating literals to `double`; `BigDecimal#toString()` emits scientific notation; use string-shaped money or `WRITE_BIGDECIMAL_AS_PLAIN` + `USE_BIG_DECIMAL_FOR_FLOATS` + `STRIP_TRAILING_BIGDECIMAL_ZEROES=false`; Jackson 3 `#5819` briefly bypassed the latter in `valueToTree()` (L144). `ADJUST_DATES_TO_CONTEXT_TIME_ZONE` left enabled collapses `+05:30` to UTC `Z` on `OffsetDateTime` (L145). PII: plain Jackson 2 defaults `DEFAULT_VIEW_INCLUSION=true`; Jackson 3/Spring default false, and `builderWithJackson2Defaults()` does not restore true; resilient designs use a global `@Sensitive` annotation intercepted by `BeanSerializerModifier`/`ValueSerializerModifier`, redacted `toString()`, and scrubbed advice (L146).

### 4.6 Brokerless Contract Verification

`JSONAssert` partitions comparison along extensibility and array ordering (four modes), while Spring's `JsonCompareMode` exposes only `LENIENT` and `STRICT`; `NON_EXTENSIBLE` closes the leaked-field gap (L157). Draft 2020-12 `"format"` is annotation-only by default, so `formatAssertionsEnabled(true)` is required or `"not-a-timestamp"` passes (L164). Three evolution laws: tolerant-reader forward compatibility, additive backward compatibility (v1 schema/LENIENT expectations against live v2), and round-trip equality across empty lists, Unicode, high-scale `BigDecimal`, non-UTC `OffsetDateTime`, and every sealed subtype (L167).

## 5. Failure-Mode Catalog (Ten Traps)

| # | Trap | Root mechanism | Required defense |
| --- | --- | --- | --- |
| 1 | Testing DTOs with `new ObjectMapper()` | Plain Jackson 2 enables unknown-property failure, timestamp dates, view inclusion; misses production modules/naming/PII modifiers | Use the exact production mapper factory or `JacksonTester.initFields(this, prodMapper)` (L179) |
| 2 | `LENIENT` / `content().json()` hiding leaked PII | `MockMvc` `content().json(expected)` defaults to LENIENT | `NON_EXTENSIBLE`/`STRICT` plus raw-body `doesNotContain(secret)` (L180) |
| 3 | Checking `ProblemDetail` status without media type/mixin | `application/json` and nested `"properties"` both pass status-only assertions | Assert problem+json, `$.status` parity, `doesNotHavePath("$.properties")` (L181) |
| 4 | BigDecimal precision/scale/scientific drift | JSONAssert equates `10.5` and `10.50`; tree reads coerce to double; `toString()` emits `5E-8`; Jackson 3 `#5819` | Assert exact text tokens (no `E`/`e`) and `scale()` after round-trip (L182) |
| 5 | Single-element polymorphic test | `List<Base>` erases element types and drops discriminators | Round-trip heterogeneous list via `TypeReference` and wrapper record (L183) |
| 6 | Assuming `@JsonSubTypes`/`allowIfBaseType` blocks spoofing | `@JsonSubTypes` not an allow-list under `Id.CLASS`; `allowIfBaseType` admits all subclasses; `Id.DEDUCTION` array bypass | Prefer `Id.NAME`; test unregistered names, `java.lang.*`, trailing discriminator, array input (L184) |
| 7 | Silent `@JsonComponent`/Jackson 2 annotation bypass in Boot 4 | Jackson 3 converter ignores old annotations/beans that still compile | Exercise custom serializers end-to-end through the real converter (L185) |
| 8 | Unchecked `JacksonException` turns 500 into 400 | JSTEP-4 makes it a `RuntimeException`; broad handler misclassifies | Map `HttpMessageNotReadableException` to 400; assert internal failures are scrubbed 500 (L186) |
| 9 | `Validator.validate()` missing parameter validation and EL injection | Skips `HandlerMethodValidationException`, group wiring, template EL | Run params through `MockMvcTester`, verify group short-circuit, feed `${1+1}` and `$\A{1+1}` (L187) |
| 10 | Draft 2020-12 `"format"` no-op | `format` is annotation-only by default | Enable `formatAssertionsEnabled(true)` and add a negative invalid-format test (L188) |

## 6. Five Senior (L3) Kata Blueprints

All five target `[REAL-CLASSPATH-SPIKE]`, kill 5/5 mutants with golden tests, use an 80% (4/5) L3 pass threshold, and comply with `TestQualityScanner` (zero `Thread.sleep`, zero mocked collections, zero `@Disabled`, zero not-null-only tautologies) (L191).

### BP1 — `HTTP-RFC9457-IDEMPOTENCY`

- **Tag:** `[REAL-CLASSPATH-SPIKE]`; explicitly stageable early under `[GENERIC-STUB-ENHANCEMENT]` once generic advice/header/`ProblemDetail` stubs replace hardcoded mappings (L194).
- **Production scenario:** `PayoutController` + `PayoutProblemAdvice extends ResponseEntityExceptionHandler`; `create`/`update`; `Idempotency-Key`, `If-Match`, quoted `ETag`, RFC 9457 `ProblemDetail` (L195–L199).
- **Candidate strategy:** Wire `MockMvcTester.of` with controller, advice, and production converter (`ProblemDetailJacksonMixin`). Cover missing key → 400; reused key + mismatched payload → 422; in-flight retry → 409 + `Retry-After`; `text/plain` → 415; weak `If-Match: W/"v1"` → 412; strong `If-Match: "v1"` → 200 with quoted ETag; unexpected `RuntimeException` → scrubbed 500. Assert `application/problem+json`, HTTP↔`$.status` parity, top-level extensions (`doesNotHavePath("$.properties")`) (L199).
- **Mutants:** `M1_MEDIA_TYPE_JSON` (JSON instead of problem+json; killed only by content-type assertion); `M2_STATUS_CONFLATION_400_FOR_422` (400 for 422; killed by exact status + `$.status`); `M3_WEAK_ETAG_ACCEPTED` (strips `W/`; killed by 412 on weak `If-Match`); `M4_STACK_MESSAGE_LEAK_500` (`detail = ex.getMessage()`; killed by synthetic DB credentials `bodyText().doesNotContain`); `M5_STATUS_PARITY_OR_EXTENSION_DROP` (`setStatus(400)` on 409 or missing `retryAfterSeconds`; killed by strict `$.status == 409` and top-level extension) (L203–L207).
- **Runtime risks:** Direct controller calls kill only 1/5 (20%), so the slice is mandatory (L209). Standalone must explicitly wire the advice and `ProblemDetailJacksonMixin`, otherwise media type and extension nesting defects pass (L63, L78, L199). Six sequential in-process requests must fit the 2,500 ms budget; Profile B models ~35 ms/test warm but ~380 ms cold setup (L2, L26).

### BP2 — `VAL-GROUPS-EL-SAFETY`

- **Tag:** `[REAL-CLASSPATH-SPIKE]` (`MockMvcTester.of` + `LocalValidatorFactoryBean` + Hibernate Validator 9.x + `ParameterMessageInterpolator`) (L212).
- **Production scenario:** `BookingController` + `BookingValidationAdvice`; records `BookingRequest`/`RoomAllocation`; `@GroupSequence({BasicChecks.class, CrossFieldChecks.class})`; `DateWindowValidator` class-level constraint; `SafeRoomCodeValidator`; `@Min(1) @Max(100) pageSize` query parameter (L213–L216).
- **Candidate strategy:** Prove (1) Phase-1 failure short-circuits Phase-2 `CrossFieldChecks`; (2) valid Phase-1 triggers `DateWindowValidator` mapped to `/checkOut`; (3) `List<@Valid RoomAllocation>` reports `/rooms/1/roomCode` and `/rooms/1/guests` in deterministic sorted order even with two violations on one field; (4) `"${1+1}"` and `"$\\A{1+1}"` in `roomCode` never evaluate to `"2"`; (5) `GET ?pageSize=0` → `HandlerMethodValidationException` → 422; (6) malformed date JSON → `HttpMessageNotReadableException` → 400 (L217).
- **Mutants:** `M1_DROP_GROUP_SEQUENCE` (switch to `@Valid`/unordered groups); `M2_MISSING_ADD_PROPERTY_NODE` (root `/` instead of `/checkOut`); `M3_DROPPED_CONTAINER_VALID` (remove `@Valid` from `List<RoomAllocation>`); `M4_DUPLICATE_KEY_OR_UNSORTED_MAP` (`Collectors.toMap` without merge function or unsorted `HashSet`); `M5_MISSING_HANDLER_METHOD_VALIDATION` (omit `HandlerMethodValidationException`, degrading `?pageSize=0` to 400/500) (L221–L225).
- **Runtime risks:** `LocalValidatorFactoryBean`/`ValidatorFactory` must be closed in `@AfterEach` or `BeanMetaDataManager` can pin mutant classes (L29, L217). No Unified EL JARs on the classpath; `ParameterMessageInterpolator` is the structural defense (L30, L212). Direct `Validator.validate()` kills only 2/5 (fails `M1`, `M4`, `M5`) (L227).

### BP3 — `JACKSON-POLY-MONEY`

- **Tag:** `[REAL-CLASSPATH-SPIKE]` (Jackson `2.21.10+` LTS or `3.1.10+` LTS; optional `JacksonTester.initFields`) (L230).
- **Production scenario:** `LedgerWireCodec` over `sealed interface LedgerEntry permits CardCharge, BankTransfer, InstantVoucher`, plus `SettlementBatch(String batchId, List<LedgerEntry> entries)`; typed writes/reads via `TypeReference` (L231–L234).
- **Candidate strategy:** Never construct a bare `new ObjectMapper()`. Verify heterogeneous `List<LedgerEntry>` round-trips with `"kind"` on every element; `BigDecimal` keeps scale (`"100.00"`), avoids scientific notation (`"0.00000005"` not `"5E-8"`), and preserves 19-digit precision (`"9007199254740993.25"`); `OffsetDateTime +05:30` keeps its offset while `Instant` emits ISO-8601 UTC; unknown discriminator, class-name spoofing, JSON array input, and trailing tokens are rejected (L235).
- **Mutants:** `M1_LIST_TYPE_ERASURE_BUG` (write list without `TypeReference`, dropping `"kind"`); `M2_BIGDECIMAL_SCALE_OR_SCIENTIFIC` (drop string/plain flags or enable trailing-zero stripping); `M3_OFFSET_TIMEZONE_ERASURE` (leave `ADJUST_DATES_TO_CONTEXT_TIME_ZONE` on); `M4_FAIL_ON_INVALID_SUBTYPE_OFF` (return null instead of `InvalidTypeIdException`); `M5_TRAILING_TOKENS_ALLOWED` (accept concatenated JSON) (L239–L243).
- **Runtime risks:** Keep a **single Jackson generation** on the kata classpath; mixing 2.x and 3.x produces silent annotation omission rather than compile errors (L288). Pin December 2026 patched versions against `CVE-2026-142546`/`CVE-2026-150521` (L43, L140–L141). Use per-test mappers so `SerializerCache` does not retain mutant `Class<?>` keys (L29). A bare `new ObjectMapper()` kills 0/5 (L245).

### BP4 — `PII-REDACTION-MODIFIER`

- **Tag:** `[REAL-CLASSPATH-SPIKE]` (`BeanSerializerModifier` on 2.x / `ValueSerializerModifier` on 3.x + standalone `MockMvcTester.of`) (L248).
- **Production scenario:** `AccountHolder` and `PaymentAlias` records with `@Sensitive(MaskType)` (`EMAIL`, `CARD_PAN`, `SSN`, `FULL_REDACT`), `Views.Public`/`Internal extends Public`, custom `toString()`, and a `PiiMaskingModule` wired into the production converter (L249–L253).
- **Candidate strategy:** Verify masked formats `j***@bank.test`, `************9876`, `***-**-6789`, `[REDACTED]`; masking propagates into nested `List<PaymentAlias>`; `Public` excludes both `taxId` (`Internal`) and unannotated `internalFraudNotes` with `DEFAULT_VIEW_INCLUSION=false`; `NON_EXTENSIBLE` rejects extra fields; raw HTTP body and `toString()` contain zero raw PII; `null` sensitive values do not throw (L253).
- **Mutants:** `M1_DEFAULT_VIEW_INCLUSION_TRUE` (leaks `internalFraudNotes`); `M2_NESTED_COLLECTION_UNMASKED` (only root class masked, leaving `aliases[0].contactEmail`/`apiSecret`); `M3_PARTIAL_PAN_PREFIX_LEAK` (`411111******9876` instead of all-but-last-4); `M4_VIEW_INHERITANCE_BROKEN` (`Internal` drops `extends Public` or wrong view attached); `M5_TOSTRING_OR_NULL_REGRESSION` (record default `toString()` or NPE on null) (L257–L261).
- **Runtime risks:** Jackson 2 defaults `DEFAULT_VIEW_INCLUSION=true`, so the false setting must be explicit (L146, L253). The modifier must rewire nested collections, not just the root type (L258). `LENIENT` checks and `jsonPath(...).exists()` miss `M1`–`M3`, so raw-body negative assertions are required (L263).

### BP5 — `SCHEMA-EVOLUTION-CONTRACT`

- **Tag:** `[REAL-CLASSPATH-SPIKE]` (offline `networknt` `SchemaRegistry` v2+/3.x or `1.5.x` + `MockMvcTester.of` + Spring Framework 7.0 `ApiVersionStrategy`; fallback on the 6.2 baseline is header-matched `@GetMapping(headers = "API-Version=1.0")` plus a generic deprecation `HandlerInterceptor`) (L266).
- **Production scenario:** `SubscriptionVersionedController` returning `SubscriptionV1Response`/`SubscriptionV2Response`; `v1.0`/`v2.0` negotiation; RFC 9745 `Deprecation`, RFC 8594 `Sunset`, and `Link` headers via `StandardApiVersionDeprecationHandler` (L267–L270).
- **Candidate strategy:** Configure `setApiVersionStrategy(...)` and an offline Draft 2020-12 `SchemaRegistry` (`formatAssertionsEnabled(true)`, classpath IRI mapping, zero network). Verify `v1.0` validates against `subscription-v1.schema.json` and emits `Deprecation`/`Sunset`; `v2.0` validates against closed v2 **and** v1 (additive compatibility) with no `Deprecation`; frozen v1 DTO reads live v2 JSON; unsupported `API-Version: 9.9` and missing version return 400 problem+json; a negative schema self-check rejects `"renewsAt": "tomorrow"` (L271).
- **Mutants:** `M1_BREAKING_FIELD_RENAME_V2` (`renewsAt`→`renewalDate`); `M2_BAD_DATE_FORMAT_IN_WIRE` (epoch or `"2026/12/19"`, killed only with format assertions); `M3_MISSING_DEPRECATION_HEADERS` (unwired handler); `M4_UNDOCUMENTED_EXTRA_FIELD_V2` (`internalTenantShard` violating `additionalProperties: false`); `M5_UNSUPPORTED_VERSION_FALLBACK` (9.9 silently falls back to v1 200 instead of 400) (L275–L279).
- **Runtime risks:** `formatAssertionsEnabled(true)` is mandatory or `M2` survives (L164, L276). Schema fetching must be offline (`networknt` 2.0+ default) with classpath IRI mapping (L45, L271). `ApiVersionStrategy` exists only on Spring Framework 7.0, so the Boot 3.4/3.5 baseline needs the header-matched fallback (L266, L287). `networknt` version must match the Jackson generation (`3.0.9` → Jackson 3; `1.5.7`/`1.5.8` → Jackson 2.18.x) (L163). This blueprint closes the catalog's zero contract/schema-kata gap (L281).

## 7. Contradictions, Trade-Offs, and Uncertainties

- **Strict vs. lenient JSON assertions is irreducible.** Tolerant Reader favors `LENIENT` for additive producer evolution; privacy/security demands `NON_EXTENSIBLE`/`STRICT`/`additionalProperties: false` to catch leaks. The report's resolution is to **layer by intent**: strict on closed producer boundaries and PII endpoints, lenient only for old consumer subsets against newer additive producers, and pair numeric assertions with exact text or `scale()` because `JSONAssert` equates `3` and `3.0` (L286).
- **Three overlapping test facades.** Classic `MockMvc` is ubiquitous but checked-exception/Hamcrest-heavy; `MockMvcTester` (6.2+) is fluent, AssertJ-based, supports multipart, and works on both Boot 3.4/3.5 and 4.0; `RestTestClient` (7.0+) shares one client across mocked controllers and live servers and supports non-JSON formats, but lacks multipart (`#35569`) and is unavailable on Boot 3.4/3.5 (L287).
- **Jackson 2 vs. 3 classpath coexistence is a trap, not a feature.** Both can coexist while sharing `jackson-annotations` 2.20/2.22, but a candidate auto-importing `com.fasterxml.jackson.databind.annotation.JsonSerialize` into a Jackson 3 kata gets silent omission. The report recommends single-generation tracks: launch on Jackson `2.21.10+` LTS (aligned with the Boot 3.4+ baseline and `networknt` 1.5.x or `json-sKema`), then add an isolated Boot 4 / Jackson `3.1.10+` LTS track after the runner baseline upgrades (L288).
- **In-process schema/golden contracts do not replace a Pact Broker.** Offline schemas and tolerant-reader fixtures verify provider fidelity in milliseconds with zero infrastructure, but they do not provide the cross-repository `can-i-deploy` matrix for coordinating breaking removals across independently deployed consumer teams; that remains `[OUT-OF-SCOPE-INFRA]` for a single-workspace assessment (L289).
- **Evidence uncertainty.** NMT figures and Maven Central JAR sizes are verified data points, but the three-profile comparison is a projection onto the in-memory `javac` + isolated-classloader loop. A 100-iteration soak test with `jcmd VM.native_memory summary` and Metaspace reclamation monitoring is required before promoting Profile B (L292). `draft-ietf-httpapi-idempotency-key-header-09` is an active Internet-Draft expiring 2027-05-25, not a published RFC; Blueprint 1 adopts its 400/422/409 mappings as the leading late-2026 convention (L292).
- **Explicitly rejected:** expanding hardcoded kata mappings in `backend/src/services/sandbox/runner/stubs` long-term (re-implementing `BeanSerializerModifier`, `@JsonView`, `PolymorphicTypeValidator`, `@GroupSequence`, container paths, and `ProblemDetailJacksonMixin` guarantees edge-case drift); full `@WebMvcTest` per mutant (timeout + ~24 MB headroom); Pact JVM/Specmatic (`[OUT-OF-SCOPE-INFRA]`, TCP/Docker/broker, `NoSuchMethodError`); Atlassian `swagger-request-validator-spring-webmvc` (transitive bloat, legacy CVEs, OpenAPI 3.1 gaps) (L295).
- **Internal scope gap:** the report references a "three-profile comparison" (L292) but the prose explicitly names only **Profile B** (L26); the full `@WebMvcTest` profile and the third profile are not labeled in the prose. Treat profile naming as an intake item, not a settled taxonomy.
- **Kata-count tension (repo vs. report):** the report states the catalog has one basic `@WebMvcTest`/`MockMvc` kata, one basic Jackson slice kata, and zero contract/schema katas (L191), while `docs/architecture/specs/02_TESTING_AND_MUTATION_ARENA.md` describes a 42-kata catalog. Reconcile whether the report's count is boundary-slice-specific before using it as a gap metric.

## 8. Root-Cause Recommendations for the 384 MB / 512 PID / No-Network / 2,500 ms Sandbox

1. **Do not re-implement framework semantics in stubs as the destination.** Stub drift on serializer modifiers, view inclusion, polymorphic validators, group sequences, container paths, and problem-detail mixins penalizes senior candidates; `[GENERIC-STUB-ENHANCEMENT]` exists only to strip hardcoded kata names while the offline JAR spike proceeds (L295).
2. **Pre-warm once in the resident parent loader.** Load the ~13.9 MB real-artifact bundle once; do not boot `spring-boot-autoconfigure` condition evaluation or embedded Tomcat per mutant (L26).
3. **Break parent-to-child retention.** Never share a parent `ObjectMapper`/`JsonMapper` or `ValidatorFactory` across mutant runs if caches hold `Class<?>` keys; construct lightweight per-test instances and `close()` factories in teardown (L29).
4. **Remove Unified EL structurally.** `ParameterMessageInterpolator` both trims Metaspace/loaded classes and eliminates the EL injection surface (`CVE-2020-10693`) (L30, L109).
5. **Use container-aware JVM flags.** `-XX:+UseSerialGC`, `-XX:MaxRAMPercentage=55.0`, `-XX:MaxMetaspaceSize=96m`, leaving ~45% of the 384 MB limit for non-heap (L31).
6. **Wire standalone builders explicitly.** `standaloneSetup` is not production-faithful by default; set advice, message converters, validator, content negotiation, and API version strategy (L63).
7. **Assert the wire, not the object.** Media type, HTTP↔`$.status` parity, top-level extensions, exact ETag quoting, exact BigDecimal text, and raw-body PII absence are the kill vectors (L72–L79, L182, L263).
8. **Pin patched dependencies and keep one Jackson generation per kata track.** `2.21.10+`/`3.1.10+` cover the December 2026 advisories; mixed generations cause silent annotation bypass (L43, L288).
9. **Validate the model before locking flags.** Run the 100-iteration soak test and confirm Metaspace reclamation and zero classloader leaks (L292).
10. **Budget check.** Profile B's modeled six-run cost is ~555 ms (~380 ms cold + warm tests), well under 2,500 ms; full `@WebMvcTest` is ~7,550 ms and breaches it. The existing arena spec's 2,000 ms JVM cap (`02_TESTING_AND_MUTATION_ARENA.md` §5) is stricter still; reconcile the two timeouts during intake (L2, L46, L292).

## 9. What to Reuse in InterviewPrep AI

- **Target architecture:** adopt **Profile B** (`[REAL-CLASSPATH-SPIKE]` standalone offline JARs) for all new boundary katas. Keep `[IN-SANDBOX-NOW]` and `[GENERIC-STUB-ENHANCEMENT]` as a migration bridge only (L26, L38–L42, L295).
- **Existing stub surface:** the report explicitly names `backend/src/services/sandbox/runner/stubs` as the hardcoded surface to retire (L295). The repo tree matches that description: hand-written `org.springframework.test.web.servlet.MockMvc`, `MockMvcRequestBuilders`, `ProblemDetail`, `com.fasterxml.jackson.databind.annotation.JsonSerialize`, and `jakarta.validation` stubs. The report models this bridge at ~120 classes / ~2 MB non-heap / ~4 ms per test (L39), not as a production-faithful MVC engine.
- **Runner integration points (repo observation):** `SandboxClassLoader.java`, `ResidentSandboxDaemon.java`, `MutationPipelineRunner.java`, `CompilerService.java`, and `SpringTestInjector.java` are the natural seams for a pre-warmed parent classpath, per-test mapper/validator lifecycle, and explicit standalone wiring. The report's classloader-retention and `close()` requirements map directly onto these seams (L29).
- **Blueprint sequencing:** BP1 is the only blueprint explicitly stageable under `[GENERIC-STUB-ENHANCEMENT]` before the JAR spike (L194); BP5 closes the zero contract/schema-kata gap (L281); BP2/BP3/BP4 are orthogonal and can be authored against the same standalone harness factory. The report's 80% (4/5) L3 threshold aligns with the existing Senior Standard ≥80% in `02_TESTING_AND_MUTATION_ARENA.md` §2.2.
- **Harness factory reuse:** one generic standalone builder that accepts controller(s), advice, converters, validator, and version strategy removes the hardcoded kata-name mappings and serves all five blueprints (L46, L63).
- **Jackson track:** keep the current Boot 3.4+ baseline on Jackson `2.21.10+` LTS for now; defer a separate Boot 4 / Jackson `3.1.10+` track until the runner baseline upgrades. Do not put both databind generations on one assessment classpath (L288).
- **Schema/contract reuse:** bundle `jsonassert` (30 KB), `json-path` (270 KB), and `networknt` `SchemaRegistry` (517 KB) once; they cover golden JSON, strict/lenient comparison, and offline Draft 2020-12 validation under 850 KB (L45, L157, L163).
- **Resource guardrails to encode:** 384 MB / 512 PIDs / no sockets / 2,500 ms; SerialGC, 55% max RAM, 96 MB Metaspace; per-test timeout accounting must include ~380 ms cold setup, not only ~35 ms warm assertions (L2, L26, L31).
- **Validation before rollout:** 100-iteration soak with `jcmd VM.native_memory summary`; assert zero parent-to-child classloader leaks from Jackson `SerializerCache` and Hibernate `BeanMetaDataManager` (L29, L292).
- **Open reconciliation:** report's "two boundary katas / zero contract katas" claim (L191) versus the 42-kata spec; report's 2,500 ms per-test timeout versus the spec's 2,000 ms JVM cap. Resolve both before ticket decomposition.

## 10. Citation Map and Intake Gaps

| Topic | Prose lines |
| --- | --- |
| Thesis, budget headline, mandatory soak caveat | L1–L4 |
| Capability taxonomy (mid-level vs. senior) | L6–L16 |
| Feasibility matrix and resource economics | L18–L48 |
| Six-stage boundary pipeline | L50–L60 |
| `MockMvc` / `MockMvcTester` / `RestTestClient` / `@WebMvcTest` mechanics | L62–L65 |
| RFC 9457 normative table | L67–L79 |
| RFC 9110 statuses, ETag, Idempotency-Key, API versioning | L81–L91 |
| Code Pair 1 (HTTP/RFC 9457) | L93–L96 (code block 102 lines) |
| Jakarta Validation 3.1 mechanics | L98–L118 |
| Code Pair 2 (validation groups/container paths) | L120–L123 (code block 149 lines) |
| Jackson 2/3 structural shifts | L125–L132 |
| Records, type erasure, subtype security, December 2026 CVEs | L134–L141 |
| BigDecimal, ISO-8601, PII redaction | L143–L146 |
| Code Pair 3 (mapper/PII/polymorphism) | L148–L151 (code block 107 lines) |
| JSONAssert modes and offline Draft 2020-12 | L153–L164 |
| Tolerant-reader/additive/round-trip laws | L166–L167 |
| Code Pair 4 (schema evolution) | L169–L172 (code block 98 lines) |
| Ten failure modes | L174–L188 |
| Five blueprints | L190–L281 |
| Contradictions, uncertainty, rejected alternatives | L283–L295 |
| Primary-source register | L297–L310 |

**Intake gaps to resolve before design lock:** (1) the unnamed third budget profile (L292); (2) no independent public benchmark for `standaloneSetup` vs. `@WebMvcTest` inside a 384 MB isolated-classloader runner (L2); (3) no measured per-blueprint runtime, only the shared Profile B model; (4) report kata counts vs. the 42-kata spec; (5) 2,500 ms report timeout vs. 2,000 ms arena spec cap.
