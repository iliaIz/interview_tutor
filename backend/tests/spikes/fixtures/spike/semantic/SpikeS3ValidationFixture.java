package spike.semantic;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import com.fasterxml.jackson.annotation.JsonAnyGetter;
import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.GroupSequence;
import jakarta.validation.Payload;
import jakarta.validation.Valid;
import jakarta.validation.Validator;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import jakarta.validation.groups.Default;
import org.hibernate.validator.messageinterpolation.ParameterMessageInterpolator;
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
import org.springframework.validation.beanvalidation.LocalValidatorFactoryBean;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * S3 #28 semantic gate fixture: {@code @GroupSequence} short-circuit, cross-field constraint,
 * indexed List container element paths, EL-literal message safety and 422/400 advice through
 * standalone MockMvc with Hibernate Validator ParameterMessageInterpolator (no Unified EL).
 */
public class SpikeS3ValidationFixture {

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

    public interface Step1 {
    }

    public interface Step2 {
    }

    @Retention(RetentionPolicy.RUNTIME)
    @Target(ElementType.TYPE)
    @Constraint(validatedBy = OrderTotalValidator.class)
    public @interface ValidOrder {
        String message() default "total-exceeds-limit";

        Class<?>[] groups() default {};

        Class<? extends Payload>[] payload() default {};
    }

    public static class LineItem {
        @NotBlank(message = "line-sku-required")
        private final String sku;
        @Min(value = 1, message = "line-qty-min")
        private final int quantity;

        public LineItem(String sku, int quantity) {
            this.sku = sku;
            this.quantity = quantity;
        }

        public int quantity() {
            return quantity;
        }
    }

    @GroupSequence({Step1.class, Step2.class, OrderRequest.class})
    @ValidOrder
    public static class OrderRequest {
        @NotBlank(message = "sku-required", groups = Step1.class)
        private final String sku;
        @Min(value = 1, message = "quantity-too-small", groups = Step2.class)
        private final int quantity;
        @Size(max = 5, message = "literal ${1+1} and $\\A{1+1}", groups = Default.class)
        private final String note;
        private final List<@Valid LineItem> items;

        public OrderRequest(String sku, int quantity, String note, List<LineItem> items) {
            this.sku = sku;
            this.quantity = quantity;
            this.note = note;
            this.items = items;
        }

        public List<LineItem> items() {
            return items;
        }
    }

    public static class OrderTotalValidator implements ConstraintValidator<ValidOrder, OrderRequest> {
        @Override
        public boolean isValid(OrderRequest value, ConstraintValidatorContext context) {
            if (value == null) {
                return true;
            }
            int total = 0;
            List<LineItem> items = value.items();
            if (items != null) {
                for (LineItem item : items) {
                    if (item != null) {
                        total += item.quantity();
                    }
                }
            }
            return total <= 10;
        }
    }

    @RestController
    public static class ValidationController {
        @GetMapping("/search")
        public Map<String, Object> search(
                @RequestParam(name = "q") @NotBlank(message = "query-required") String q) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("query", q);
            return out;
        }

        @PostMapping(value = "/orders", consumes = MediaType.APPLICATION_JSON_VALUE)
        public Map<String, Object> create(@RequestBody Map<String, Object> body) {
            return body;
        }
    }

    @RestControllerAdvice
    public static class ValidationAdvice {

        @ExceptionHandler(HandlerMethodValidationException.class)
        public ResponseEntity<ProblemDetail> handleMethodValidation(HandlerMethodValidationException ex) {
            event("validation:query-param-422");
            List<String> messages = new ArrayList<>();
            for (Object result : ex.getParameterValidationResults()) {
                for (Object error : resolvableErrors(result)) {
                    messages.add(defaultMessage(error));
                }
            }
            return problem(422, "Validation failed", String.join(", ", messages));
        }

        @ExceptionHandler(HttpMessageNotReadableException.class)
        public ResponseEntity<ProblemDetail> handleUnreadable(HttpMessageNotReadableException ex) {
            event("validation:malformed-json-400");
            return problem(400, "Bad Request", "malformed-json");
        }

        private ResponseEntity<ProblemDetail> problem(int status, String title, String detail) {
            ProblemDetail problem = ProblemDetail.forStatus(status);
            problem.setTitle(title);
            problem.setDetail(detail);
            return ResponseEntity.status(status)
                .contentType(MediaType.APPLICATION_PROBLEM_JSON)
                .body(problem);
        }

        @SuppressWarnings("unchecked")
        private static List<Object> resolvableErrors(Object result) {
            try {
                Method method = result.getClass().getMethod("getResolvableErrors");
                return new ArrayList<>((List<Object>) method.invoke(result));
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException("Cannot read resolvable validation errors", e);
            }
        }

        private static String defaultMessage(Object error) {
            try {
                Method method = error.getClass().getMethod("getDefaultMessage");
                Object value = method.invoke(error);
                return value == null ? "" : value.toString();
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException("Cannot read validation default message", e);
            }
        }
    }

    private ObjectMapper mapper;
    private LocalValidatorFactoryBean validatorFactory;
    private Validator validator;
    private MockMvc mvc;

    @BeforeEach
    void setUp() throws Exception {
        mapper = new ObjectMapper();
        mapper.addMixIn(ProblemDetail.class, ProblemMixin.class);
        validatorFactory = new LocalValidatorFactoryBean();
        validatorFactory.setMessageInterpolator(new ParameterMessageInterpolator());
        mvc = MockMvcBuilders.standaloneSetup(new ValidationController())
            .setControllerAdvice(new ValidationAdvice())
            .setMessageConverters(new MappingJackson2HttpMessageConverter(mapper))
            .setValidator(validatorFactory)
            .build();
        validator = validatorFactory.getValidator();
    }

    @AfterEach
    void tearDown() {
        validatorFactory.close();
        mapper.clearCaches();
        CLOSED.add("validation:validator-closed");
    }

    @Test
    void exercisesGroupSequencePathsElSafetyAndAdvice() throws Exception {
        List<ConstraintViolation<OrderRequest>> step1 = sorted(
            validator.validate(new OrderRequest("", 0, "ok", List.of(new LineItem("A", 11)))));
        assertThat(step1).hasSize(1);
        assertThat(step1.get(0).getPropertyPath().toString()).isEqualTo("sku");
        assertThat(step1.get(0).getMessage()).isEqualTo("sku-required");
        event("validation:group-sequence-short-circuit");

        List<ConstraintViolation<OrderRequest>> elLiteral = sorted(
            validator.validate(new OrderRequest("SKU-1", 1, "123456", List.of(new LineItem("A", 1)))));
        assertThat(elLiteral).hasSize(1);
        assertThat(elLiteral.get(0).getMessage()).isEqualTo("literal ${1+1} and $\\A{1+1}");
        event("validation:el-literal");

        List<ConstraintViolation<OrderRequest>> crossField = sorted(
            validator.validate(new OrderRequest("SKU-1", 1, "ok",
                List.of(new LineItem("A", 6), new LineItem("B", 5)))));
        assertThat(crossField).hasSize(1);
        assertThat(crossField.get(0).getMessage()).isEqualTo("total-exceeds-limit");
        event("validation:cross-field");

        List<ConstraintViolation<OrderRequest>> indexed = sorted(
            validator.validate(new OrderRequest("SKU-1", 1, "ok",
                List.of(new LineItem("", 1), new LineItem("B", 0)))));
        assertThat(indexed).hasSize(2);
        Map<String, String> byPath = new LinkedHashMap<>();
        for (ConstraintViolation<OrderRequest> violation : indexed) {
            byPath.put(violation.getPropertyPath().toString(), violation.getMessage());
        }
        assertThat(new ArrayList<>(byPath.keySet())).containsExactly("items[0].sku", "items[1].quantity");
        assertThat(byPath.get("items[0].sku")).isEqualTo("line-sku-required");
        assertThat(byPath.get("items[1].quantity")).isEqualTo("line-qty-min");
        event("validation:indexed-paths");

        MvcResult badQuery = mvc.perform(get("/search").param("q", "")).andReturn();
        MockHttpServletResponse queryResponse = badQuery.getResponse();
        assertThat(queryResponse.getStatus()).isEqualTo(422);
        assertThat(queryResponse.getContentType()).startsWith("application/problem+json");
        assertThat(queryResponse.getContentAsString())
            .contains("\"status\":422")
            .contains("query-required");

        MvcResult badJson = mvc.perform(post("/orders")
            .contentType(MediaType.APPLICATION_JSON)
            .content("{not-json")).andReturn();
        MockHttpServletResponse jsonResponse = badJson.getResponse();
        assertThat(jsonResponse.getStatus()).isEqualTo(400);
        assertThat(jsonResponse.getContentType()).startsWith("application/problem+json");
        assertThat(jsonResponse.getContentAsString()).contains("\"status\":400");
    }

    private static List<ConstraintViolation<OrderRequest>> sorted(
            java.util.Set<ConstraintViolation<OrderRequest>> violations) {
        List<ConstraintViolation<OrderRequest>> list = new ArrayList<>(violations);
        list.sort((a, b) -> a.getPropertyPath().toString().compareTo(b.getPropertyPath().toString()));
        return list;
    }
}
