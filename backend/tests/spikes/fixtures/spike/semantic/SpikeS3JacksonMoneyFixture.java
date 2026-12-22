package spike.semantic;

import java.io.IOException;
import java.math.BigDecimal;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import com.fasterxml.jackson.annotation.JsonView;
import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.BeanDescription;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonSerializer;
import com.fasterxml.jackson.databind.MapperFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationConfig;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.SerializerProvider;
import com.fasterxml.jackson.databind.module.SimpleModule;
import com.fasterxml.jackson.databind.ser.BeanPropertyWriter;
import com.fasterxml.jackson.databind.ser.BeanSerializerModifier;
import com.fasterxml.jackson.databind.ser.std.StdSerializer;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * S3 #29/U2 semantic gate fixture: sealed polymorphic BigDecimal scale and OffsetDateTime
 * preservation, TypeReference, trailing-token rejection, PII masking via a serializer
 * modifier and non-extensible unknown-property rejection.
 */
public class SpikeS3JacksonMoneyFixture {

    public static final List<String> EVENTS = new ArrayList<>();
    public static final List<String> CLOSED = new ArrayList<>();

    private static void event(String value) {
        if (!EVENTS.contains(value)) {
            EVENTS.add(value);
        }
    }

    @Retention(RetentionPolicy.RUNTIME)
    @Target({ElementType.METHOD, ElementType.FIELD})
    public @interface Sensitive {
    }

    public interface PublicView {
    }

    @JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "type")
    @JsonSubTypes({
        @JsonSubTypes.Type(value = CardPayment.class, name = "card"),
        @JsonSubTypes.Type(value = BankTransfer.class, name = "bank")
    })
    public sealed interface PaymentMethod permits CardPayment, BankTransfer {
    }

    public record CardPayment(String last4) implements PaymentMethod {
    }

    public record BankTransfer(String iban) implements PaymentMethod {
    }

    public record OrderSnapshot(String orderId, BigDecimal total) {
    }

    public static class PaymentCard {
        private final String id;
        private final String brand;
        private final String pan;
        private final String cvc;

        public PaymentCard(String id, String brand, String pan, String cvc) {
            this.id = id;
            this.brand = brand;
            this.pan = pan;
            this.cvc = cvc;
        }

        @JsonView(PublicView.class)
        public String getId() {
            return id;
        }

        @JsonView(PublicView.class)
        public String getBrand() {
            return brand;
        }

        @Sensitive
        public String getPan() {
            return pan;
        }

        @Sensitive
        public String getCvc() {
            return cvc;
        }
    }

    private static final JsonSerializer<Object> MASKING_SERIALIZER = new StdSerializer<Object>(Object.class) {
        @Override
        public void serialize(Object value, JsonGenerator gen, SerializerProvider provider) throws IOException {
            gen.writeString("***");
        }
    };

    private ObjectMapper mapper;

    @BeforeEach
    void setUp() {
        mapper = new ObjectMapper();
        mapper.registerModule(new JavaTimeModule());
        mapper.registerModule(piiMaskingModule());
        mapper.enable(SerializationFeature.WRITE_BIGDECIMAL_AS_PLAIN);
        mapper.disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
        mapper.disable(DeserializationFeature.ADJUST_DATES_TO_CONTEXT_TIME_ZONE);
        mapper.enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
        mapper.enable(DeserializationFeature.FAIL_ON_INVALID_SUBTYPE);
        mapper.enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
        mapper.disable(MapperFeature.DEFAULT_VIEW_INCLUSION);
    }

    @AfterEach
    void tearDown() {
        mapper.clearCaches();
        CLOSED.add("jackson:cleanup");
    }

    private static SimpleModule piiMaskingModule() {
        SimpleModule module = new SimpleModule("pii-mask");
        module.setSerializerModifier(new BeanSerializerModifier() {
            @Override
            public List<BeanPropertyWriter> changeProperties(SerializationConfig config, BeanDescription beanDesc,
                                                             List<BeanPropertyWriter> beanProperties) {
                for (BeanPropertyWriter writer : beanProperties) {
                    if (writer.getAnnotation(Sensitive.class) != null) {
                        writer.assignSerializer(MASKING_SERIALIZER);
                    }
                }
                return beanProperties;
            }
        });
        return module;
    }

    @Test
    void exercisesJacksonMoneyPolymorphismAndPii() throws Exception {
        PaymentMethod parsed = mapper.readValue("{\"type\":\"card\",\"last4\":\"4242\"}", PaymentMethod.class);
        assertThat(parsed).isInstanceOf(CardPayment.class);
        assertThat(((CardPayment) parsed).last4()).isEqualTo("4242");
        assertThat(mapper.writeValueAsString(parsed)).isEqualTo("{\"type\":\"card\",\"last4\":\"4242\"}");
        assertThatThrownBy(() -> mapper.readValue("{\"type\":\"crypto\",\"wallet\":\"x\"}", PaymentMethod.class))
            .isInstanceOf(JsonProcessingException.class);
        event("jackson:polymorphic-type");

        BigDecimal money = new BigDecimal("10.50");
        assertThat(mapper.writeValueAsString(money)).isEqualTo("10.50");
        BigDecimal moneyRoundTrip = mapper.readValue("10.50", BigDecimal.class);
        assertThat(moneyRoundTrip.scale()).isEqualTo(2);
        assertThat(moneyRoundTrip).isEqualByComparingTo("10.50");
        assertThat(mapper.writeValueAsString(new BigDecimal("12345678901234567890.123456789")))
            .isEqualTo("12345678901234567890.123456789");
        event("jackson:money-scale");

        OffsetDateTime timestamp = OffsetDateTime.parse("2026-12-22T10:15:30+03:00");
        String timestampJson = mapper.writeValueAsString(timestamp);
        assertThat(timestampJson).isEqualTo("\"2026-12-22T10:15:30+03:00\"");
        OffsetDateTime timestampRoundTrip = mapper.readValue(timestampJson, OffsetDateTime.class);
        assertThat(timestampRoundTrip.getOffset().getTotalSeconds()).isEqualTo(10800);
        assertThat(timestampRoundTrip.isEqual(timestamp)).isTrue();
        event("jackson:offset-preserved");

        List<PaymentMethod> methods = mapper.readValue(
            "[{\"type\":\"bank\",\"iban\":\"DE89\"},{\"type\":\"card\",\"last4\":\"1111\"}]",
            new TypeReference<List<PaymentMethod>>() {
            });
        assertThat(methods).hasSize(2);
        assertThat(methods.get(0)).isInstanceOf(BankTransfer.class);
        assertThat(methods.get(1)).isInstanceOf(CardPayment.class);
        assertThat(((BankTransfer) methods.get(0)).iban()).isEqualTo("DE89");
        event("jackson:type-reference");

        assertThatThrownBy(() -> mapper.readValue("{\"orderId\":\"o-1\",\"total\":1.00} {}", OrderSnapshot.class))
            .isInstanceOf(JsonProcessingException.class);
        event("jackson:trailing-rejected");

        PaymentCard card = new PaymentCard("c-1", "visa", "4111111111111111", "737");
        String masked = mapper.writeValueAsString(card);
        assertThat(masked)
            .contains("\"id\":\"c-1\"")
            .contains("\"brand\":\"visa\"")
            .contains("\"pan\":\"***\"")
            .contains("\"cvc\":\"***\"")
            .doesNotContain("4111111111111111")
            .doesNotContain("737");
        String publicView = mapper.writerWithView(PublicView.class).writeValueAsString(card);
        assertThat(publicView)
            .contains("\"id\":\"c-1\"")
            .contains("\"brand\":\"visa\"")
            .doesNotContain("\"pan\"")
            .doesNotContain("\"cvc\"");
        event("jackson:pii-masked");

        OrderSnapshot snapshot = mapper.readValue("{\"orderId\":\"o-1\",\"total\":10.50}", OrderSnapshot.class);
        assertThat(snapshot.orderId()).isEqualTo("o-1");
        assertThat(snapshot.total().scale()).isEqualTo(2);
        assertThatThrownBy(() -> mapper.readValue(
            "{\"orderId\":\"o-1\",\"total\":10.50,\"extra\":1}", OrderSnapshot.class))
            .isInstanceOf(JsonProcessingException.class);
        event("jackson:non-extensible");
    }
}
