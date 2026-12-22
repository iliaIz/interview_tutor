package spike.semantic;

import java.util.ArrayList;
import java.util.List;
import org.assertj.core.api.SoftAssertions;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.junit.jupiter.api.extension.AfterAllCallback;
import org.junit.jupiter.api.extension.AfterEachCallback;
import org.junit.jupiter.api.extension.BeforeAllCallback;
import org.junit.jupiter.api.extension.BeforeEachCallback;
import org.junit.jupiter.api.extension.Extension;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.junit.jupiter.api.extension.RegisterExtension;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * S1 semantic gate fixture: exercises real JUnit 6.1.3/AssertJ 3.27.7 capabilities that do not
 * exist in the Wave A stub baseline (@RegisterExtension @Order onion, ExtensionContext.Store,
 * AutoCloseable store cleanup, AssertJ SoftAssertions). Compilation against the stub baseline fails.
 */
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
public class SpikeSemanticFixture {

    public static final List<String> EVENTS = new ArrayList<>();
    public static final List<String> CLOSED = new ArrayList<>();
    static final ExtensionContext.Namespace NS = ExtensionContext.Namespace.create("spike-semantic");

    public static class OuterExtension implements BeforeAllCallback, BeforeEachCallback,
        AfterEachCallback, AfterAllCallback {
        @Override
        public void beforeAll(ExtensionContext context) {
            EVENTS.add("outer:beforeAll");
            context.getStore(NS).put("classCleanup", (AutoCloseable) () -> CLOSED.add("class-cleanup"));
        }

        @Override
        public void beforeEach(ExtensionContext context) {
            EVENTS.add("outer:beforeEach");
        }

        @Override
        public void afterEach(ExtensionContext context) {
            EVENTS.add("outer:afterEach");
        }

        @Override
        public void afterAll(ExtensionContext context) {
            EVENTS.add("outer:afterAll");
        }
    }

    public static class InnerExtension implements BeforeEachCallback, AfterEachCallback {
        @Override
        public void beforeEach(ExtensionContext context) {
            EVENTS.add("inner:beforeEach");
            context.getStore(NS).put("methodCleanup",
                (AutoCloseable) () -> CLOSED.add("method-cleanup:" + context.getDisplayName()));
        }

        @Override
        public void afterEach(ExtensionContext context) {
            EVENTS.add("inner:afterEach");
        }
    }

    @RegisterExtension
    @Order(1)
    static Extension outer = new OuterExtension();

    @RegisterExtension
    @Order(2)
    static Extension inner = new InnerExtension();

    @Test
    @Order(1)
    void extensionOnionEntersOuterThenInner() {
        assertThat(EVENTS).containsExactly("outer:beforeAll", "outer:beforeEach", "inner:beforeEach");
        EVENTS.add("test:one");
    }

    @Test
    @Order(2)
    void storeAutoCloseableCleanupRunsAndSoftAssertionsWork() {
        assertThat(EVENTS).containsExactly(
            "outer:beforeAll",
            "outer:beforeEach", "inner:beforeEach", "test:one", "inner:afterEach", "outer:afterEach",
            "outer:beforeEach", "inner:beforeEach");
        assertThat(CLOSED).hasSize(1);
        assertThat(CLOSED.get(0)).startsWith("method-cleanup:");
        SoftAssertions.assertSoftly(softly -> {
            softly.assertThat(EVENTS).hasSize(8);
            softly.assertThat(CLOSED).hasSize(1);
            softly.assertThat(2 + 2).isEqualTo(4);
        });
        EVENTS.add("test:two");
    }
}
