package com.acme.s3;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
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
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Valid;
import jakarta.validation.Validator;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.hibernate.validator.messageinterpolation.ParameterMessageInterpolator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.skyscreamer.jsonassert.JSONAssert;
import org.skyscreamer.jsonassert.JSONCompareMode;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.validation.beanvalidation.LocalValidatorFactoryBean;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * S3 real-classpath semantic slice: standalone MockMvc + Hibernate Validator 9.2.0.Final
 * ParameterMessageInterpolator (EL template literal), single Jackson 2.22.1 generation
 * (polymorphism + BigDecimal), offline networknt Draft 2020-12 schema from classpath IRI.
 */
public class FrameworkSliceTest {

    public record OrderPayload(
        @NotBlank(message = "order-id-required") String orderId,
        @NotNull(message = "amount-required")
        @DecimalMin(value = "0.0", message = "amount-negative") BigDecimal amount,
        @Size(max = 3, message = "literal ${1+1} and $\\A{1+1}") String note
    ) {
    }

    public record Money(BigDecimal amount) {
    }

    @JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
    @JsonSubTypes({
        @JsonSubTypes.Type(value = CardPayment.class, name = "card"),
        @JsonSubTypes.Type(value = BankTransfer.class, name = "bank")
    })
    public interface Payment {
    }

    public static class CardPayment implements Payment {
        public String last4;
    }

    public static class BankTransfer implements Payment {
        public String iban;
    }

    @RestController
    public static class OrderController {
        @PostMapping(value = "/orders", consumes = MediaType.APPLICATION_JSON_VALUE)
        public ResponseEntity<Map<String, Object>> create(@Valid @RequestBody OrderPayload payload) {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("orderId", payload.orderId());
            body.put("amount", payload.amount());
            return ResponseEntity.ok(body);
        }
    }

    private ObjectMapper mapper;
    private LocalValidatorFactoryBean validatorFactory;
    private Validator validator;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mapper = new ObjectMapper();
        mapper.enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
        validatorFactory = new LocalValidatorFactoryBean();
        validatorFactory.setMessageInterpolator(new ParameterMessageInterpolator());
        validatorFactory.afterPropertiesSet();
        validator = validatorFactory.getValidator();
        mvc = MockMvcBuilders.standaloneSetup(new OrderController())
            .setMessageConverters(new MappingJackson2HttpMessageConverter(mapper))
            .setValidator(validatorFactory)
            .build();
    }

    @AfterEach
    void tearDown() {
        validatorFactory.close();
        mapper.clearCaches();
    }

    @Test
    void standaloneMockMvcValidatesAndPreservesBigDecimalScale() throws Exception {
        MockHttpServletResponse ok = mvc.perform(post("/orders")
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"orderId\":\"o-1\",\"amount\":10.50}")).andReturn().getResponse();
        assertThat(ok.getStatus()).isEqualTo(200);
        assertThat(ok.getContentAsString()).contains("\"orderId\":\"o-1\"").contains("\"amount\":10.50");
        JSONAssert.assertEquals(
            "{\"orderId\":\"o-1\",\"amount\":10.50}",
            ok.getContentAsString(),
            JSONCompareMode.STRICT);
        assertThat((String) JsonPath.read(ok.getContentAsString(), "$.orderId")).isEqualTo("o-1");

        MockHttpServletResponse invalid = mvc.perform(post("/orders")
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"orderId\":\"\",\"amount\":-1}")).andReturn().getResponse();
        assertThat(invalid.getStatus()).isEqualTo(400);

        OrderPayload parsed = mapper.readValue("{\"orderId\":\"o-1\",\"amount\":10.50}", OrderPayload.class);
        assertThat(parsed.amount().scale()).isEqualTo(2);
        assertThat(parsed.amount()).isEqualByComparingTo(new BigDecimal("10.50"));
    }

    @Test
    void parameterMessageInterpolatorKeepsElTemplateLiteral() {
        Set<ConstraintViolation<OrderPayload>> violations =
            validator.validate(new OrderPayload("o-2", BigDecimal.ONE, "toolong"));
        assertThat(violations).hasSize(1);
        ConstraintViolation<OrderPayload> violation = violations.iterator().next();
        assertThat(violation.getPropertyPath().toString()).isEqualTo("note");
        assertThat(violation.getMessage()).isEqualTo("literal ${1+1} and $\\A{1+1}");
    }

    @Test
    void singleJacksonGenerationAndPolymorphism() throws Exception {
        String version = ObjectMapper.class.getPackage().getImplementationVersion();
        assertThat(version).isNotNull().startsWith("2.22");
        assertThatThrownBy(() -> Class.forName("tools.jackson.databind.ObjectMapper"))
            .isInstanceOf(ClassNotFoundException.class);

        Payment card = mapper.readValue("{\"type\":\"card\",\"last4\":\"4242\"}", Payment.class);
        assertThat(card).isInstanceOf(CardPayment.class);
        assertThat(((CardPayment) card).last4).isEqualTo("4242");
        assertThat(mapper.writeValueAsString(card)).contains("\"type\":\"card\"");

        Payment bank = mapper.readValue("{\"type\":\"bank\",\"iban\":\"DE00\"}", Payment.class);
        assertThat(bank).isInstanceOf(BankTransfer.class);
        assertThatThrownBy(() -> mapper.readValue("{\"type\":\"unknown\"}", Payment.class))
            .isInstanceOf(JsonProcessingException.class);

        Money money = mapper.readValue("{\"amount\":10.50}", Money.class);
        assertThat(money.amount().scale()).isEqualTo(2);
    }

    @Test
    void offlineNetworkntSchemaFromClasspathIri() throws Exception {
        ClassLoader loader = Thread.currentThread().getContextClassLoader();
        assertThat(loader.getResourceAsStream("s3/schema/order-v1.schema.json")).isNotNull();

        SchemaRegistry registry = SchemaRegistry.withDefaultDialect(
            SpecificationVersion.DRAFT_2020_12,
            builder -> builder
                .schemaRegistryConfig(SchemaRegistryConfig.builder().formatAssertionsEnabled(true).build())
                .schemaLoader(schemaLoader -> schemaLoader.fetchRemoteResources(false)));
        Schema schema = registry.getSchema(SchemaLocation.of("classpath:/s3/schema/order-v1.schema.json"));
        assertThat(schema).isNotNull();

        String valid = "{\"orderId\":\"o-1\",\"email\":\"buyer@example.com\","
            + "\"createdOn\":\"2026-12-22\",\"amount\":10.5}";
        assertThat(schema.validate(valid, InputFormat.JSON)).isEmpty();

        String invalid = "{\"orderId\":\"o-3\",\"email\":\"not-an-email\","
            + "\"createdOn\":\"2026-12-22\",\"amount\":1,\"extra\":\"x\"}";
        List<Error> errors = schema.validate(invalid, InputFormat.JSON);
        assertThat(errors).anySatisfy(error -> {
            assertThat(error.getKeyword()).isEqualTo("format");
            assertThat(error.getInstanceLocation().toString()).isEqualTo("/email");
        });
        assertThat(errors).anySatisfy(error -> assertThat(error.getKeyword()).isEqualTo("additionalProperties"));
    }

    @Test
    void loaderIsolationFromStubsAndS1OnlyClasses() {
        ClassLoader child = getClass().getClassLoader();
        assertThatThrownBy(() -> Class.forName("com.assessment.sandbox.CompilerService", false, child))
            .isInstanceOf(ClassNotFoundException.class);
        assertThatThrownBy(() -> Class.forName("com.assessment.sandbox.realclasspath.s1.S1Bridge", false, child))
            .isInstanceOf(ClassNotFoundException.class);
    }
}
