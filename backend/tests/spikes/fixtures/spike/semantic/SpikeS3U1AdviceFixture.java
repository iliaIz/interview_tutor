package spike.semantic;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import com.fasterxml.jackson.annotation.JsonAnyGetter;
import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * S3 U1 semantic gate fixture: RFC 9457 ProblemDetail advice and media type, idempotency key
 * with ETag/If-Match/weak-412, scrubbed 500 and strict consumes check via standalone MockMvc.
 */
public class SpikeS3U1AdviceFixture {

    public static final List<String> EVENTS = new ArrayList<>();
    public static final List<String> CLOSED = new ArrayList<>();

    private static void event(String value) {
        if (!EVENTS.contains(value)) {
            EVENTS.add(value);
        }
    }

    @JsonInclude(JsonInclude.Include.NON_EMPTY)
    public interface ProblemMixin {
        @JsonAnyGetter
        Map<String, Object> getProperties();

        @JsonAnySetter
        void setProperty(String name, Object value);
    }

    static class ApiException extends RuntimeException {
        private final int status;

        ApiException(int status, String message) {
            super(message);
            this.status = status;
        }

        int status() {
            return status;
        }
    }

    @RestController
    static class OrderController {
        private final Map<String, Map<String, Object>> created = new LinkedHashMap<>();

        @PostMapping(value = "/orders", consumes = MediaType.APPLICATION_JSON_VALUE)
        public ResponseEntity<Map<String, Object>> create(
                @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
                @RequestBody Map<String, Object> body) {
            if (idempotencyKey == null || idempotencyKey.isBlank()) {
                throw new ApiException(400, "idempotency-key-required");
            }
            Map<String, Object> stored = created.get(idempotencyKey);
            if (stored != null) {
                event("u1:idempotency-replay");
                return ResponseEntity.ok().header("ETag", "\"v1\"").body(stored);
            }
            Map<String, Object> response = new LinkedHashMap<>();
            response.put("orderId", body.get("orderId"));
            response.put("status", "created");
            created.put(idempotencyKey, response);
            event("u1:idempotency-first");
            return ResponseEntity.status(201).header("ETag", "\"v1\"").body(response);
        }

        @PutMapping(value = "/orders/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
        public ResponseEntity<Map<String, Object>> update(
                @PathVariable("id") String id,
                @RequestHeader(value = "If-Match", required = false) String ifMatch,
                @RequestBody Map<String, Object> body) {
            if (!"\"v1\"".equals(ifMatch)) {
                throw new ApiException(412, "precondition-failed");
            }
            event("u1:etag-if-match");
            Map<String, Object> response = new LinkedHashMap<>();
            response.put("orderId", id);
            response.put("status", "updated");
            return ResponseEntity.ok().header("ETag", "\"v2\"").body(response);
        }

        @GetMapping("/boom")
        public Map<String, Object> boom() {
            throw new IllegalStateException("jdbc:postgresql://db/prod password=top-secret-123");
        }
    }

    @RestControllerAdvice
    static class ProblemAdvice {

        @ExceptionHandler(ApiException.class)
        public ResponseEntity<ProblemDetail> handleApi(ApiException ex) {
            if (ex.status() == 412) {
                event("u1:weak-etag-412");
            }
            return problem(ex.status(), "Request failed", ex.getMessage());
        }

        @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
        public ResponseEntity<ProblemDetail> handleMediaType(HttpMediaTypeNotSupportedException ex) {
            event("u1:strict-media-type");
            return problem(415, "Unsupported Media Type", "strict-media-type-required");
        }

        @ExceptionHandler(HttpMessageNotReadableException.class)
        public ResponseEntity<ProblemDetail> handleUnreadable(HttpMessageNotReadableException ex) {
            return problem(400, "Bad Request", "malformed-json");
        }

        @ExceptionHandler(Exception.class)
        public ResponseEntity<ProblemDetail> handleUnexpected(Exception ex) {
            event("u1:scrubbed-500");
            return problem(500, "Internal Server Error", "Unexpected error");
        }

        private ResponseEntity<ProblemDetail> problem(int status, String title, String detail) {
            event("u1:problem-detail-media-type");
            ProblemDetail problem = ProblemDetail.forStatus(status);
            problem.setTitle(title);
            problem.setDetail(detail);
            return ResponseEntity.status(status)
                .contentType(MediaType.APPLICATION_PROBLEM_JSON)
                .body(problem);
        }
    }

    private ObjectMapper mapper;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mapper = new ObjectMapper();
        mapper.addMixIn(ProblemDetail.class, ProblemMixin.class);
        mvc = MockMvcBuilders.standaloneSetup(new OrderController())
            .setControllerAdvice(new ProblemAdvice())
            .setMessageConverters(new MappingJackson2HttpMessageConverter(mapper))
            .build();
    }

    @AfterEach
    void tearDown() {
        mapper.clearCaches();
        CLOSED.add("u1:advice-cleanup");
    }

    @Test
    void exercisesRfc9457AdviceIdempotencyAndEtags() throws Exception {
        MvcResult first = mvc.perform(post("/orders")
            .contentType(MediaType.APPLICATION_JSON)
            .header("Idempotency-Key", "key-1")
            .content("{\"orderId\":\"o-1\"}")).andReturn();
        MockHttpServletResponse firstResponse = first.getResponse();
        assertThat(firstResponse.getStatus()).isEqualTo(201);
        assertThat(firstResponse.getHeader("ETag")).isEqualTo("\"v1\"");
        assertThat(firstResponse.getContentType()).startsWith("application/json");
        String firstBody = firstResponse.getContentAsString();

        MvcResult replay = mvc.perform(post("/orders")
            .contentType(MediaType.APPLICATION_JSON)
            .header("Idempotency-Key", "key-1")
            .content("{\"orderId\":\"o-1\"}")).andReturn();
        MockHttpServletResponse replayResponse = replay.getResponse();
        assertThat(replayResponse.getStatus()).isEqualTo(200);
        assertThat(replayResponse.getHeader("ETag")).isEqualTo("\"v1\"");
        assertThat(replayResponse.getContentAsString()).isEqualTo(firstBody);

        MvcResult updated = mvc.perform(put("/orders/o-1")
            .contentType(MediaType.APPLICATION_JSON)
            .header("If-Match", "\"v1\"")
            .content("{\"orderId\":\"o-1\"}")).andReturn();
        assertThat(updated.getResponse().getStatus()).isEqualTo(200);
        assertThat(updated.getResponse().getHeader("ETag")).isEqualTo("\"v2\"");

        MvcResult weak = mvc.perform(put("/orders/o-1")
            .contentType(MediaType.APPLICATION_JSON)
            .header("If-Match", "W/\"v2\"")
            .content("{\"orderId\":\"o-1\"}")).andReturn();
        MockHttpServletResponse weakResponse = weak.getResponse();
        assertThat(weakResponse.getStatus()).isEqualTo(412);
        assertThat(weakResponse.getContentType()).startsWith("application/problem+json");
        assertThat(weakResponse.getContentAsString()).contains("\"status\":412");

        MvcResult missingKey = mvc.perform(post("/orders")
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"orderId\":\"o-2\"}")).andReturn();
        assertThat(missingKey.getResponse().getStatus()).isEqualTo(400);
        assertThat(missingKey.getResponse().getContentType()).startsWith("application/problem+json");
        assertThat(missingKey.getResponse().getContentAsString()).contains("\"status\":400");

        MvcResult badMediaType = mvc.perform(post("/orders")
            .contentType(MediaType.TEXT_PLAIN)
            .header("Idempotency-Key", "key-2")
            .content("plain")).andReturn();
        assertThat(badMediaType.getResponse().getStatus()).isEqualTo(415);
        assertThat(badMediaType.getResponse().getContentType()).startsWith("application/problem+json");

        MvcResult boom = mvc.perform(get("/boom")).andReturn();
        MockHttpServletResponse boomResponse = boom.getResponse();
        assertThat(boomResponse.getStatus()).isEqualTo(500);
        assertThat(boomResponse.getContentType()).startsWith("application/problem+json");
        assertThat(boomResponse.getContentAsString())
            .contains("\"status\":500")
            .contains("Unexpected error")
            .doesNotContain("top-secret-123")
            .doesNotContain("jdbc:");
    }
}
