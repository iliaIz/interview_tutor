package spike.semantic;

import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.mockito.exceptions.base.MockitoException;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * S2a semantic gate fixture: Mockito 5.25.0 mockito-proxy interfaces-only capabilities
 * (JDK dynamic proxy type, string/eq/captor stubbing and verification, concrete-class
 * rejection, framework clearInlineMocks no-op). Compilation against the Wave A stub
 * baseline fails because ArgumentCaptor.captor() and Mockito.framework() do not exist there.
 */
public class SpikeS2aSemanticFixture {

    public static final List<String> EVENTS = new ArrayList<>();
    public static final List<String> CLOSED = new ArrayList<>();

    public interface ComplianceGateway {
        String submit(String payload);

        long balance(String account);
    }

    public static class ConcreteGateway {
        public String submit(String payload) {
            return payload;
        }
    }

    private static ComplianceGateway gateway;

    @Test
    void exercisesInterfacesOnlyProxyFidelity() {
        gateway = Mockito.mock(ComplianceGateway.class);
        assertThat(Proxy.isProxyClass(gateway.getClass())).isTrue();
        EVENTS.add("proxy:jdk-proxy-class");

        when(gateway.submit("record-1")).thenReturn("accepted");
        assertThat(gateway.submit("record-1")).isEqualTo("accepted");
        when(gateway.balance("acc-7")).thenReturn(4200L);
        assertThat(gateway.balance("acc-7")).isEqualTo(4200L);
        EVENTS.add("proxy:interface-stub");

        ArgumentCaptor<String> payloadCaptor = ArgumentCaptor.captor();
        verify(gateway).submit(payloadCaptor.capture());
        assertThat(payloadCaptor.getValue()).isEqualTo("record-1");
        verify(gateway).balance(Mockito.eq("acc-7"));
        EVENTS.add("proxy:argument-captor");

        assertThatThrownBy(() -> Mockito.mock(ConcreteGateway.class))
            .isInstanceOf(MockitoException.class);
        EVENTS.add("proxy:concrete-rejected");

        Mockito.framework().clearInlineMocks();
        Mockito.clearAllCaches();
        Mockito.validateMockitoUsage();
        EVENTS.add("proxy:framework-noop");
    }

    @AfterAll
    static void cleanup() {
        Mockito.framework().clearInlineMocks();
        Mockito.clearAllCaches();
        Mockito.validateMockitoUsage();
        CLOSED.add("proxy:cleanup");
    }
}
