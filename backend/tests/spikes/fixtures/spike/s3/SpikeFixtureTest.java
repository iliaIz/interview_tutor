package spike;

import java.lang.reflect.Field;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.Collections;
import java.util.Set;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import org.hibernate.validator.messageinterpolation.ParameterMessageInterpolator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.validation.beanvalidation.LocalValidatorFactoryBean;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * S3 soak fixture: real JUnit 6.1.3 + AssertJ 3.27.7 + Jackson 2.22.1 + Hibernate Validator
 * 9.2.0.Final with ParameterMessageInterpolator on every test. Creates and releases an
 * ObjectMapper and a ValidatorFactory per test, killing the same five SUT mutants as S1.
 */
public class SpikeFixtureTest {

    public static int MAPPERS_CREATED;
    public static int MAPPERS_RELEASED;
    public static int VALIDATORS_CREATED;
    public static int VALIDATORS_CLOSED;
    public static int INTERPOLATOR_INSTANCES;
    public static boolean INTERPOLATOR_CONFIGURED = true;

    public record OrderDraft(@NotBlank(message = "sku-required") String sku,
                             @Min(value = 1, message = "quantity-too-small") int quantity) {
    }

    private final SpikeFixtureSut sut = new SpikeFixtureSut();
    private ObjectMapper mapper;
    private LocalValidatorFactoryBean validatorFactory;
    private Validator validator;

    @BeforeEach
    void createPerTestInfrastructure() throws Exception {
        mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        mapper.disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
        MAPPERS_CREATED++;
        ParameterMessageInterpolator interpolator = new ParameterMessageInterpolator();
        validatorFactory = new LocalValidatorFactoryBean();
        validatorFactory.setMessageInterpolator(interpolator);
        validatorFactory.afterPropertiesSet();
        validator = validatorFactory.getValidator();
        VALIDATORS_CREATED++;
        if (unwrapTargetInterpolator(validatorFactory) instanceof ParameterMessageInterpolator) {
            INTERPOLATOR_INSTANCES++;
        } else {
            INTERPOLATOR_CONFIGURED = false;
        }
        assertThat(INTERPOLATOR_CONFIGURED).isTrue();
    }

    @AfterEach
    void releasePerTestInfrastructure() {
        validatorFactory.close();
        VALIDATORS_CLOSED++;
        mapper.clearCaches();
        MAPPERS_RELEASED++;
    }

    private static Object unwrapTargetInterpolator(LocalValidatorFactoryBean factory) throws Exception {
        Object current = factory.getMessageInterpolator();
        for (int depth = 0; depth < 3 && current != null; depth++) {
            if (current instanceof ParameterMessageInterpolator) {
                return current;
            }
            Field target = findField(current.getClass(), "targetInterpolator");
            if (target == null) {
                return current;
            }
            target.setAccessible(true);
            current = target.get(current);
        }
        return current;
    }

    private static Field findField(Class<?> type, String name) {
        Class<?> current = type;
        while (current != null && current != Object.class) {
            try {
                return current.getDeclaredField(name);
            } catch (NoSuchFieldException e) {
                current = current.getSuperclass();
            }
        }
        return null;
    }

    private void exerciseJsonAndValidation() throws Exception {
        OrderDraft draft = new OrderDraft("SKU-1", 2);
        String json = mapper.writeValueAsString(draft);
        assertThat(json).isEqualTo("{\"sku\":\"SKU-1\",\"quantity\":2}");
        OrderDraft roundTripped = mapper.readValue(json, OrderDraft.class);
        assertThat(roundTripped.sku()).isEqualTo("SKU-1");
        assertThat(roundTripped.quantity()).isEqualTo(2);
        BigDecimal amount = new BigDecimal("10.50");
        assertThat(mapper.writeValueAsString(amount)).isEqualTo("10.50");
        Set<ConstraintViolation<OrderDraft>> ok = validator.validate(draft);
        assertThat(ok).isEmpty();
        Set<ConstraintViolation<OrderDraft>> bad = validator.validate(new OrderDraft("", 0));
        assertThat(bad).hasSize(2);
        assertThat(mapper.readValue("{\"sku\":\"SKU-2\",\"quantity\":1}", OrderDraft.class).sku())
            .isEqualTo("SKU-2");
    }

    @Test
    void handlesNullAndNonPositiveQuantities() throws Exception {
        assertThat(sut.totalCents(null)).isZero();
        assertThat(sut.totalCents(new SpikeFixtureModel("A", 0, 250L))).isZero();
        assertThat(sut.totalCents(new SpikeFixtureModel("A", -3, 250L))).isZero();
        exerciseJsonAndValidation();
    }

    @Test
    void appliesBulkDiscountFromTenUnits() throws Exception {
        assertThat(sut.totalCents(new SpikeFixtureModel("A", 9, 200L))).isEqualTo(1800L);
        assertThat(sut.totalCents(new SpikeFixtureModel("B", 10, 200L))).isEqualTo(1800L);
        assertThat(sut.totalCents(new SpikeFixtureModel("C", 20, 100L))).isEqualTo(1800L);
        assertThat(mapper.writeValueAsString(OffsetDateTime.parse("2026-12-22T10:15:30+03:00")))
            .isEqualTo("\"2026-12-22T10:15:30+03:00\"");
        exerciseJsonAndValidation();
    }

    @Test
    void computesRegularTotalAndExtractsSkus() throws Exception {
        assertThat(sut.totalCents(new SpikeFixtureModel("C", 5, 200L))).isEqualTo(1000L);
        assertThat(sut.totalCents(new SpikeFixtureModel("D", 1, 999L))).isEqualTo(999L);
        assertThat(sut.skus(Arrays.asList(
            new SpikeFixtureModel("C", 1, 1L),
            null,
            new SpikeFixtureModel("", 1, 1L),
            new SpikeFixtureModel("D", 1, 1L)))).containsExactly("C", "D");
        assertThat(sut.skus(Collections.emptyList())).isEmpty();
        exerciseJsonAndValidation();
    }
}
