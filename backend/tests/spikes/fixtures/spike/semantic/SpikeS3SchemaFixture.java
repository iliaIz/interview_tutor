package spike.semantic;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jayway.jsonpath.JsonPath;
import com.networknt.schema.Error;
import com.networknt.schema.InputFormat;
import com.networknt.schema.Schema;
import com.networknt.schema.SchemaLocation;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.SchemaRegistryConfig;
import com.networknt.schema.SpecificationVersion;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.skyscreamer.jsonassert.JSONAssert;
import org.skyscreamer.jsonassert.JSONCompareMode;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * S3 #30 semantic gate fixture: offline Draft 2020-12 schema validation from classpath IRIs
 * with format assertions, deterministic closed-v2 errors, tolerant reader, JSONAssert and
 * JsonPath offline, and unsupported schema version 400 plus Deprecation/Sunset/Link headers.
 */
public class SpikeS3SchemaFixture {

    public static final List<String> EVENTS = new ArrayList<>();
    public static final List<String> CLOSED = new ArrayList<>();

    private static void event(String value) {
        if (!EVENTS.contains(value)) {
            EVENTS.add(value);
        }
    }

    private static final String V1_LOCATION = "classpath:/spike/s3/schema/order-v1.schema.json";
    private static final String V2_LOCATION = "classpath:/spike/s3/schema/order-v2-closed.schema.json";

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TolerantOrder(String orderId, String email, String createdOn, BigDecimal amount, String status) {
    }

    public record StrictOrder(String orderId, BigDecimal amount) {
    }

    @RestController
    public static class SchemaController {
        private static final Set<String> SUPPORTED_VERSIONS = Set.of("v1", "v2");

        @PostMapping("/orders")
        public ResponseEntity<Object> create(
                @RequestHeader(value = "X-Schema-Version", required = false) String version,
                @RequestBody Map<String, Object> body) {
            if (version == null || !SUPPORTED_VERSIONS.contains(version)) {
                event("schema:unsupported-version-400");
                ProblemDetail problem = ProblemDetail.forStatus(400);
                problem.setTitle("Bad Request");
                problem.setDetail("unsupported-schema-version");
                return ResponseEntity.status(400)
                    .contentType(MediaType.APPLICATION_PROBLEM_JSON)
                    .body(problem);
            }
            event("schema:headers");
            return ResponseEntity.status(200)
                .header("Deprecation", "true")
                .header("Sunset", "Wed, 31 Dec 2026 23:59:59 GMT")
                .header("Link", "<https://api.example.com/orders/v2>; rel=\"successor-version\"")
                .eTag("\"v2\"")
                .body(body);
        }
    }

    private ObjectMapper mapper;
    private SchemaRegistry registry;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mapper = new ObjectMapper();
        mapper.enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
        registry = SchemaRegistry.withDefaultDialect(SpecificationVersion.DRAFT_2020_12,
            builder -> builder
                .schemaRegistryConfig(SchemaRegistryConfig.builder().formatAssertionsEnabled(true).build())
                .schemaLoader(loader -> loader.fetchRemoteResources(false)));
        mvc = MockMvcBuilders.standaloneSetup(new SchemaController())
            .setMessageConverters(new MappingJackson2HttpMessageConverter(mapper))
            .build();
    }

    @AfterEach
    void tearDown() {
        mapper.clearCaches();
        CLOSED.add("schema:cleanup");
    }

    private static List<String> errorTuples(List<Error> errors) {
        List<String> out = new ArrayList<>();
        for (Error error : errors) {
            out.add(error.getKeyword() + "|" + error.getInstanceLocation() + "|" + error.getProperty());
        }
        return out;
    }

    @Test
    void exercisesOfflineSchemaValidationAndVersionHeaders() throws Exception {
        assertThat(SpikeS3SchemaFixture.class.getResourceAsStream("/spike/s3/schema/order-v1.schema.json"))
            .isNotNull();
        assertThat(SpikeS3SchemaFixture.class.getResourceAsStream("/spike/s3/schema/order-v2-closed.schema.json"))
            .isNotNull();
        Schema v1 = registry.getSchema(SchemaLocation.of(V1_LOCATION));
        Schema v2 = registry.getSchema(SchemaLocation.of(V2_LOCATION));
        assertThat(v1).isNotNull();
        assertThat(v2).isNotNull();
        event("schema:classpath-loaded");

        String validJson = "{\"orderId\":\"o-1\",\"email\":\"buyer@example.com\","
            + "\"createdOn\":\"2026-12-22\",\"amount\":10.5}";
        assertThat(v1.validate(validJson, InputFormat.JSON)).isEmpty();
        JSONAssert.assertEquals(
            "{\"orderId\":\"o-1\",\"email\":\"buyer@example.com\",\"createdOn\":\"2026-12-22\",\"amount\":10.5}",
            "{\"amount\":10.5,\"createdOn\":\"2026-12-22\",\"email\":\"buyer@example.com\",\"orderId\":\"o-1\"}",
            JSONCompareMode.STRICT);
        String orderId = JsonPath.read(validJson, "$.orderId");
        assertThat(orderId).isEqualTo("o-1");
        event("schema:v1-valid");

        String closedV2 = "{\"orderId\":\"o-1\",\"email\":\"buyer@example.com\","
            + "\"createdOn\":\"2026-12-22\",\"amount\":10.5,\"status\":\"new\",\"extra\":\"x\"}";
        List<Error> firstRun = v2.validate(closedV2, InputFormat.JSON);
        List<Error> secondRun = v2.validate(closedV2, InputFormat.JSON);
        assertThat(errorTuples(secondRun)).isEqualTo(errorTuples(firstRun));
        Error extraError = firstRun.stream()
            .filter(error -> "extra".equals(error.getProperty()))
            .findFirst()
            .orElseThrow(() -> new AssertionError("closed-v2 additionalProperties error for 'extra' missing: "
                + errorTuples(firstRun)));
        assertThat(extraError.getKeyword()).isEqualTo("additionalProperties");
        assertThat(extraError.getInstanceLocation().toString()).isEmpty();
        event("schema:closed-v2-rejected");

        String tolerantJson = "{\"orderId\":\"o-2\",\"email\":\"buyer@example.com\","
            + "\"createdOn\":\"2026-12-22\",\"amount\":10.50,\"futureField\":\"ignored\"}";
        TolerantOrder tolerant = mapper.readValue(tolerantJson, TolerantOrder.class);
        assertThat(tolerant.orderId()).isEqualTo("o-2");
        assertThat(tolerant.amount().scale()).isEqualTo(2);
        Object readAmount = JsonPath.read(mapper.writeValueAsString(tolerant), "$.amount");
        assertThat(((Number) readAmount).doubleValue()).isEqualTo(10.5);
        assertThatThrownBy(() -> mapper.readValue(tolerantJson, StrictOrder.class))
            .isInstanceOf(JsonProcessingException.class);
        event("schema:tolerant-reader");

        String invalidEmail = "{\"orderId\":\"o-3\",\"email\":\"not-an-email\","
            + "\"createdOn\":\"2026-12-22\",\"amount\":1}";
        List<Error> formatErrors = v1.validate(invalidEmail, InputFormat.JSON).stream()
            .filter(error -> "format".equals(error.getKeyword()))
            .toList();
        assertThat(formatErrors).isNotEmpty();
        assertThat(formatErrors).anySatisfy(error -> {
            assertThat(error.getKeyword()).isEqualTo("format");
            assertThat(error.getInstanceLocation().toString()).isEqualTo("/email");
        });
        event("schema:format-assertion");

        MvcResult unsupported = mvc.perform(post("/orders")
            .header("X-Schema-Version", "v9")
            .contentType(MediaType.APPLICATION_JSON)
            .content(validJson)).andReturn();
        MockHttpServletResponse unsupportedResponse = unsupported.getResponse();
        assertThat(unsupportedResponse.getStatus()).isEqualTo(400);
        assertThat(unsupportedResponse.getContentType()).startsWith("application/problem+json");
        assertThat(unsupportedResponse.getContentAsString())
            .contains("\"status\":400")
            .contains("unsupported-schema-version");

        MvcResult missingVersion = mvc.perform(post("/orders")
            .contentType(MediaType.APPLICATION_JSON)
            .content(validJson)).andReturn();
        assertThat(missingVersion.getResponse().getStatus()).isEqualTo(400);

        MvcResult accepted = mvc.perform(post("/orders")
            .header("X-Schema-Version", "v2")
            .contentType(MediaType.APPLICATION_JSON)
            .content(validJson)).andReturn();
        MockHttpServletResponse acceptedResponse = accepted.getResponse();
        assertThat(acceptedResponse.getStatus()).isEqualTo(200);
        assertThat(acceptedResponse.getHeader("Deprecation")).isEqualTo("true");
        assertThat(acceptedResponse.getHeader("Sunset")).isEqualTo("Wed, 31 Dec 2026 23:59:59 GMT");
        assertThat(acceptedResponse.getHeader("Link")).contains("rel=\"successor-version\"");
        assertThat(acceptedResponse.getHeader("ETag")).isEqualTo("\"v2\"");
        event("schema:headers");
    }
}
