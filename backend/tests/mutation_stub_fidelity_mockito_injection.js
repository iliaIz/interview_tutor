/**
 * Spec 75 4.3 / 6.3 (T18): Mockito fidelity cases for @InjectMocks constructor/field injection,
 * generic captor typing/multiple captures and matcher-stack hygiene.
 * Invoked from mutation_stub_fidelity.js so test:mutation:stubs remains the blocking gate.
 */

async function runMockitoInjectionCaptorHygieneFidelitySuite(harness) {
  console.log('  --- Mockito @InjectMocks, captors and matcher hygiene (Spec 75 4.3) ---');

  await harness('Mockito @InjectMocks constructor and field injection lifecycle', [{
    path: 'src/test/java/com/stubs/MockitoInjectMocksFidelityTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Captor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
public class MockitoInjectMocksFidelityTest {
    public interface Repo { String load(String id); }
    public interface Clock { long now(); }
    public interface Formatter { String format(String value); }

    public static class RealFormatter implements Formatter {
        int calls;
        public String format(String value) {
            calls++;
            return "[" + value + "]";
        }
    }

    public static class ReportService {
        final Repo repo;
        final Clock clock;
        final Formatter formatter;
        final String ctor;

        public ReportService() {
            this(null, null, null, "noarg");
        }

        public ReportService(Repo repo) {
            this(repo, null, null, "Repo");
        }

        public ReportService(Repo repo, Clock clock) {
            this(repo, clock, null, "Repo,Clock");
        }

        public ReportService(Repo repo, Clock clock, Formatter formatter) {
            this.repo = repo;
            this.clock = clock;
            this.formatter = formatter;
            this.ctor = "Repo,Clock,Formatter";
        }

        private ReportService(Repo repo, Clock clock, Formatter formatter, String ctor) {
            this.repo = repo;
            this.clock = clock;
            this.formatter = formatter;
            this.ctor = ctor;
        }

        public String report(String id) {
            return formatter.format(repo.load(id) + "@" + clock.now());
        }
    }

    public static class FieldService {
        private Repo repo;
        private Clock clock;

        public String describe(String id) {
            return repo.load(id) + "#" + clock.now();
        }
    }

    @Mock
    private Repo repo;

    @Mock
    private Clock clock;

    @Spy
    private Formatter formatter = new RealFormatter();

    @InjectMocks
    private ReportService reportService;

    @InjectMocks
    private FieldService fieldService;

    @Captor
    private ArgumentCaptor<String> idCaptor;

    @Test
    public void constructorInjectionPicksBiggestResolvableConstructorWithSpyAndMock() {
        when(repo.load("r-1")).thenReturn("payload");
        when(clock.now()).thenReturn(42L);

        assertEquals("Repo,Clock,Formatter", reportService.ctor);
        assertEquals("[payload@42]", reportService.report("r-1"));

        verify(repo).load(idCaptor.capture());
        assertEquals("r-1", idCaptor.getValue());

        ArgumentCaptor<String> inline = ArgumentCaptor.forClass(String.class);
        reportService.report("r-1");
        verify(repo, Mockito.times(2)).load(inline.capture());
        assertEquals(2, inline.getAllValues().size());
        assertEquals("r-1", inline.getAllValues().get(0));
        assertEquals("r-1", inline.getAllValues().get(1));
    }

    @Test
    public void fieldInjectionPopulatesDeclaredFieldsOnNoArgTarget() {
        when(repo.load("f-9")).thenReturn("field-payload");
        when(clock.now()).thenReturn(7L);

        assertEquals("field-payload#7", fieldService.describe("f-9"));
        verify(repo).load("f-9");
        verify(clock).now();
    }

    @Test
    public void lifecycleCreatesFreshMocksAndCaptorsPerTest() {
        assertNotNull(repo);
        assertNotNull(clock);
        assertNotNull(formatter);
        assertNotNull(reportService);
        assertNotNull(fieldService);
        assertNotNull(idCaptor);
        assertNull(repo.load("unstubbed"), "fresh mock per test must not inherit previous stubbing");
    }
}`
  }]);

  await harness('Mockito generic captor typing and multiple captures', [{
    path: 'src/test/java/com/stubs/MockitoGenericCaptorFidelityTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.verify;

public class MockitoGenericCaptorFidelityTest {
    public static class Payload {
        final String value;
        Payload(String value) { this.value = value; }
    }

    public static class Envelope<T> {
        final T payload;
        final String id;
        Envelope(T payload, String id) {
            this.payload = payload;
            this.id = id;
        }
    }

    public interface EventBus {
        void publish(Envelope<Payload> envelope, String topic);
        void record(Envelope<Payload> envelope);
    }

    private static String firstPayloadValue(ArgumentCaptor<Envelope<Payload>> captor) {
        Envelope<Payload> typed = captor.getAllValues().get(0);
        return typed.payload.value;
    }

    @Test
    public void forClassCaptorKeepsGenericTypeAcrossMultipleCaptures() {
        EventBus bus = Mockito.mock(EventBus.class);
        ArgumentCaptor<Envelope<Payload>> captor = ArgumentCaptor.forClass(Envelope.class);

        bus.publish(new Envelope<>(new Payload("alpha"), "1"), "events");
        bus.publish(new Envelope<>(new Payload("beta"), "2"), "events");

        verify(bus, Mockito.times(2)).publish(captor.capture(), Mockito.eq("events"));
        List<Envelope<Payload>> all = captor.getAllValues();
        assertEquals(2, all.size());

        Envelope<Payload> first = all.get(0);
        Envelope<Payload> last = captor.getValue();
        assertEquals("alpha", first.payload.value);
        assertEquals("1", first.id);
        assertEquals("beta", last.payload.value);
        assertEquals("2", last.id);
        assertEquals("alpha", firstPayloadValue(captor));
    }

    @Test
    public void captorAtSecondArgumentPositionCapturesOnlyMatchingInvocations() {
        EventBus bus = Mockito.mock(EventBus.class);
        ArgumentCaptor<Envelope<Payload>> captor = ArgumentCaptor.forClass(Envelope.class);

        bus.record(new Envelope<>(new Payload("one"), "x"));
        bus.publish(new Envelope<>(new Payload("skip"), "bad"), "other");
        bus.publish(new Envelope<>(new Payload("two"), "y"), "events");

        verify(bus, Mockito.times(1)).publish(captor.capture(), Mockito.eq("events"));
        assertEquals("two", captor.getValue().payload.value);
        assertEquals("y", captor.getValue().id);
    }
}`
  }]);

  await harness('Mockito matcher-stack hygiene across tests and threads', [{
    path: 'src/test/java/com/stubs/MockitoMatcherHygieneFidelityTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.exceptions.misusing.InvalidUseOfMatchersException;
import org.mockito.junit.jupiter.MockitoExtension;
import org.junit.jupiter.api.extension.ExtendWith;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
public class MockitoMatcherHygieneFidelityTest {
    public interface Collaborator {
        String send(String first, String second);
        String ping();
    }

    @Mock
    private Collaborator collaborator;

    @Test
    public void mixedMatcherAndRawArgumentsThrowInvalidUseOfMatchersException() {
        assertThrows(InvalidUseOfMatchersException.class,
            () -> Mockito.when(collaborator.send(Mockito.anyString(), "raw")).thenReturn("x"));
        assertThrows(InvalidUseOfMatchersException.class,
            () -> Mockito.verify(collaborator).send(Mockito.anyString(), "raw"));
        assertThrows(InvalidUseOfMatchersException.class, () -> {
            Mockito.anyString();
            Mockito.anyLong();
            collaborator.ping();
        });

        collaborator.send("clean", "args");
        verify(collaborator).send("clean", "args");
    }

    @Test
    public void leftoverMatchersAreRejectedAndClearedInFinallyStyleValidation() {
        Mockito.anyString();
        Mockito.anyInt();
        assertThrows(InvalidUseOfMatchersException.class, Mockito::validateMockitoUsage);

        collaborator.send("after", "reset");
        verify(collaborator).send("after", "reset");
        Mockito.validateMockitoUsage();
    }

    @Test
    public void nextTestAndSiblingThreadObserveCleanMatcherStackAfterFailure() throws Exception {
        InvalidUseOfMatchersException lastError = null;
        try {
            Mockito.when(collaborator.send(Mockito.eq("ok"), "mixed")).thenReturn("bad");
        } catch (InvalidUseOfMatchersException ex) {
            lastError = ex;
        }
        assertNotNull(lastError, "invalid mixed matcher must fail the test body");
        Mockito.validateMockitoUsage();

        ExecutorService pool = Executors.newSingleThreadExecutor();
        AtomicReference<Throwable> siblingError = new AtomicReference<>();
        Future<?> sibling = pool.submit(() -> {
            try {
                Collaborator other = Mockito.mock(Collaborator.class);
                when(other.send(Mockito.anyString(), Mockito.anyString())).thenReturn("sibling");
                assertEquals("sibling", other.send("a", "b"));
                verify(other).send(Mockito.anyString(), Mockito.anyString());
            } catch (Throwable t) {
                siblingError.set(t);
            }
        });
        sibling.get();
        pool.shutdown();
        assertNull(siblingError.get(), "sibling thread must start with an empty matcher stack");

        when(collaborator.send("plain", "call")).thenReturn("next");
        assertEquals("next", collaborator.send("plain", "call"));
        verify(collaborator).send("plain", "call");
    }
}`
  }]);
}

module.exports = { runMockitoInjectionCaptorHygieneFidelitySuite };
