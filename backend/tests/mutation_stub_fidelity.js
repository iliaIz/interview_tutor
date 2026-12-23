const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');
const { runTimeStubFidelitySuite } = require('./mutation_stub_fidelity_time');
const { runAwaitilityStubFidelitySuite } = require('./mutation_stub_fidelity_awaitility');
const { runMockitoStubFidelitySuite } = require('./mutation_stub_fidelity_mockito');
const { runMockitoMatcherSpyFidelitySuite } = require('./mutation_stub_fidelity_mockito_matchers');
const { runMockitoInjectionCaptorHygieneFidelitySuite } = require('./mutation_stub_fidelity_mockito_injection');
const { runAssertJStubFidelitySuite } = require('./mutation_stub_fidelity_assertj');
const { runAssertJSoftAssertionsFidelitySuite } = require('./mutation_stub_fidelity_assertj_soft');
const { runJUnitAnnotationsFidelitySuite } = require('./mutation_stub_fidelity_junit');
const { runArchUnitBytecodeFidelitySuite } = require('./mutation_stub_fidelity_archunit');
const { runArchUnitAdvancedFidelitySuite } = require('./mutation_stub_fidelity_archunit_advanced');
const { runArchUnitArchitectureFidelitySuite } = require('./mutation_stub_fidelity_archunit_architecture');

/**
 * JVM stub fidelity suite (Spec 66 T4 / #248).
 * Each case compiles a real Java test against the sandbox stubs and requires all @Test methods to pass.
 */
async function runStubFidelitySuite() {
  console.log('\n=== 4. JVM Stub Fidelity (ThreadLocal Mockito, ArchUnit, JacksonTester, MockMvc) ===');

  const harness = async (name, files) => {
    const result = await JvmExecutionService.execute({ files, timeoutMs: 20000 });
    const failures = (result.testResults || []).filter((t) => t.status !== 'PASSED');
    if (!result.success || failures.length > 0) {
      const detail = failures.map((f) => `${f.testName}: ${f.failureReason || f.status}`).join(' | ');
      throw new Error(`${name} -> ${detail || result.error || 'sandbox execution failed'}`);
    }
    console.log(`  ✓ ${name} (${result.passedCount} passed)`);
  };

  await harness('Mockito.reset() is isolated per thread', [{
    path: 'src/test/java/com/stubs/MockitoResetIsolationTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public class MockitoResetIsolationTest {
    public interface Collaborator { String ping(); }

    @Test
    public void resetInSiblingThreadMustNotWipeThisThreadsMocks() throws Exception {
        Collaborator mainMock = Mockito.mock(Collaborator.class);
        mainMock.ping();

        ExecutorService pool = Executors.newSingleThreadExecutor();
        Future<?> sibling = pool.submit(() -> {
            Collaborator siblingMock = Mockito.mock(Collaborator.class);
            siblingMock.ping();
            Mockito.reset();
        });
        sibling.get();
        pool.shutdown();

        Mockito.verify(mainMock).ping();
    }
}`
  }]);

  await harness('verifyNoMoreInteractions() reports unverified calls', [{
    path: 'src/test/java/com/stubs/MockitoVerifyNoMoreInteractionsTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class MockitoVerifyNoMoreInteractionsTest {
    public interface Collaborator { String ping(); String pong(); }

    @Test
    public void detectsUnverifiedInvocation() {
        Collaborator c = Mockito.mock(Collaborator.class);
        c.ping();
        c.pong();
        Mockito.verify(c).ping();
        boolean failed = false;
        try {
            Mockito.verifyNoMoreInteractions(c);
        } catch (AssertionError expected) {
            failed = true;
        }
        assertTrue(failed, "verifyNoMoreInteractions must report unverified pong()");
    }

    @Test
    public void passesWhenAllInvocationsVerified() {
        Collaborator c = Mockito.mock(Collaborator.class);
        c.ping();
        Mockito.verify(c).ping();
        Mockito.verifyNoMoreInteractions(c);
    }
}`
  }]);

  await harness('Mockito.spy() delegates partially for interface types', [{
    path: 'src/test/java/com/stubs/MockitoGenericSpyTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import static org.junit.jupiter.api.Assertions.assertEquals;

public class MockitoGenericSpyTest {
    public interface Greeter { String greet(String name); }

    public static class RealGreeter implements Greeter {
        public String greet(String name) { return "Hello, " + name; }
    }

    @Test
    public void spyDelegatesThenStubs() {
        Greeter spy = Mockito.spy(new RealGreeter());
        assertEquals("Hello, Ada", spy.greet("Ada"));

        Mockito.when(spy.greet("Bob")).thenReturn("Stubbed Bob");
        assertEquals("Stubbed Bob", spy.greet("Bob"));
    }
}`
  }]);

  await harness('mockStatic(Instant) honors CALLS_REAL_METHODS', [{
    path: 'src/test/java/com/stubs/MockitoMockStaticInstantTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;
import org.mockito.Mockito;
import org.mockito.internal.MockableInstant;
import java.time.Instant;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

public class MockitoMockStaticInstantTest {
    @Test
    public void plainMockStaticDoesNotCallRealMethods() {
        try (MockedStatic<Instant> ignored = Mockito.mockStatic(Instant.class)) {
            assertNull(MockableInstant.now(), "un-stubbed MockableInstant.now() must be null without CALLS_REAL_METHODS");
        }
        assertNotNull(MockableInstant.now(), "after close MockableInstant.now() must be real again");
    }

    @Test
    public void callsRealMethodsDelegatesAndHonorsStub() {
        Instant fixed = Instant.parse("2026-04-01T10:00:00Z");
        try (MockedStatic<Instant> mock = Mockito.mockStatic(Instant.class, Mockito.CALLS_REAL_METHODS)) {
            assertNotNull(MockableInstant.now());
            mock.when(Instant::now).thenReturn(fixed);
            assertEquals(fixed, MockableInstant.now());
            assertEquals(fixed.plusSeconds(3600), MockableInstant.now().plusSeconds(3600));
        }
        assertFalse(fixed.equals(MockableInstant.now()), "after close MockableInstant.now() must be real again");
    }
}`
  }]);

  await harness('SlicesRuleDefinition detects arbitrary SCC cycles', [
    { path: 'src/test/java/com/stubs/DynamicSlicesTest.java', content: `package com.stubs;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.library.dependencies.SlicesRuleDefinition;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class DynamicSlicesTest {
    @Test
    public void detectsThreeNodeCycle() {
        JavaClasses classes = new ClassFileImporter().importPackages("com.stubs.cyc");
        boolean violated = false;
        try {
            SlicesRuleDefinition.slices().matching("com.stubs.cyc.(*)..").should().beFreeOfCycles().check(classes);
        } catch (AssertionError expected) {
            violated = true;
        }
        assertTrue(violated, "alpha -> beta -> gamma -> alpha must be detected as a cycle");
    }

    @Test
    public void acceptsAcyclicSlices() {
        JavaClasses classes = new ClassFileImporter().importPackages("com.stubs.acyc");
        SlicesRuleDefinition.slices().matching("com.stubs.acyc.(*)..").should().beFreeOfCycles().check(classes);
    }
}` },
    { path: 'src/main/java/com/stubs/cyc/alpha/AlphaService.java', content: `package com.stubs.cyc.alpha;
import com.stubs.cyc.beta.BetaService;
public class AlphaService { private BetaService beta; }` },
    { path: 'src/main/java/com/stubs/cyc/beta/BetaService.java', content: `package com.stubs.cyc.beta;
import com.stubs.cyc.gamma.GammaService;
public class BetaService { private GammaService gamma; }` },
    { path: 'src/main/java/com/stubs/cyc/gamma/GammaService.java', content: `package com.stubs.cyc.gamma;
import com.stubs.cyc.alpha.AlphaService;
public class GammaService { private AlphaService alpha; }` },
    { path: 'src/main/java/com/stubs/acyc/alpha/AAlphaService.java', content: `package com.stubs.acyc.alpha;
import com.stubs.acyc.beta.BBetaService;
public class AAlphaService { private BBetaService beta; }` },
    { path: 'src/main/java/com/stubs/acyc/beta/BBetaService.java', content: `package com.stubs.acyc.beta;
public class BBetaService { private String value; }` }
  ]);

  await harness('Architectures layered rules are dynamic', [
    { path: 'src/test/java/com/stubs/DynamicLayeredArchitectureTest.java', content: `package com.stubs;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.library.Architectures;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class DynamicLayeredArchitectureTest {
    private JavaClasses classes(String root) {
        return new ClassFileImporter().importPackages(root);
    }

    private Architectures.LayeredArchitecture layered(String root) {
        return Architectures.layeredArchitecture()
            .consideringAllDependencies()
            .layer("Controller").definedBy(root + ".controller..")
            .layer("Service").definedBy(root + ".service..")
            .layer("Repository").definedBy(root + ".repository..")
            .whereLayer("Controller").mayNotBeAccessedByAnyLayer()
            .whereLayer("Service").mayOnlyBeAccessedByLayers("Controller")
            .whereLayer("Repository").mayOnlyBeAccessedByLayers("Service");
    }

    @Test
    public void cleanLayersPass() {
        layered("com.stubs.clean").check(classes("com.stubs.clean"));
    }

    @Test
    public void controllerAccessingRepositoryMustBeReported() {
        boolean violated = false;
        try {
            layered("com.stubs.bad").check(classes("com.stubs.bad"));
        } catch (AssertionError expected) {
            violated = true;
        }
        assertTrue(violated, "Controller -> Repository must violate mayOnlyBeAccessedByLayers");
    }
}` },
    { path: 'src/main/java/com/stubs/clean/controller/CleanController.java', content: `package com.stubs.clean.controller;
import com.stubs.clean.service.CleanService;
public class CleanController { private CleanService service; }` },
    { path: 'src/main/java/com/stubs/clean/service/CleanService.java', content: `package com.stubs.clean.service;
import com.stubs.clean.repository.CleanRepository;
public class CleanService { private CleanRepository repository; }` },
    { path: 'src/main/java/com/stubs/clean/repository/CleanRepository.java', content: `package com.stubs.clean.repository;
public class CleanRepository { }` },
    { path: 'src/main/java/com/stubs/bad/controller/BadController.java', content: `package com.stubs.bad.controller;
import com.stubs.bad.repository.BadRepository;
public class BadController { private BadRepository repository; }` },
    { path: 'src/main/java/com/stubs/bad/service/BadService.java', content: `package com.stubs.bad.service;
import com.stubs.bad.repository.BadRepository;
public class BadService { private BadRepository repository; }` },
    { path: 'src/main/java/com/stubs/bad/repository/BadRepository.java', content: `package com.stubs.bad.repository;
public class BadRepository { }` }
  ]);

  await harness('JacksonTester emits raw numbers and null JSONPath values', [{
    path: 'src/test/java/com/stubs/JacksonTesterFidelityTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.json.JacksonTester;
import org.springframework.boot.test.json.JsonContent;
import java.io.IOException;
import java.math.BigDecimal;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class JacksonTesterFidelityTest {
    public record SampleDto(BigDecimal amount, double ratio, int count, String label, String missing) {}

    @Test
    public void numericFieldsAreUnquotedAndNullFieldsAreEmpty() throws IOException {
        JacksonTester<SampleDto> tester = new JacksonTester<>();
        JsonContent<SampleDto> content = tester.write(
            new SampleDto(new BigDecimal("12.50"), 1.5d, 7, "ok", null));

        String json = content.getJson();
        assertTrue(json.contains("\\"amount\\":12.50"), "BigDecimal must be unquoted: " + json);
        assertTrue(json.contains("\\"ratio\\":1.5"), "double must be unquoted: " + json);
        assertTrue(json.contains("\\"count\\":7"), "int must be unquoted: " + json);
        assertTrue(json.contains("\\"label\\":\\"ok\\""), "String must stay quoted: " + json);
        assertFalse(json.contains("\\"amount\\":\\"12.50\\""), "numeric value must not be quoted: " + json);

        content.extractingJsonPathNumberValue("$.amount").isEqualByComparingTo(new BigDecimal("12.50"));
        content.extractingJsonPathStringValue("$.label").isEqualTo("ok");
        content.hasEmptyJsonPathValue("$.missing");
    }
}`
  }]);

  await harness('MockMvc survives a throwing @RestControllerAdvice', [{
    path: 'src/test/java/com/stubs/MockMvcAdviceResilienceTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

public class MockMvcAdviceResilienceTest {
    public static class ResourceNotFoundException extends RuntimeException {
        public ResourceNotFoundException(String message) { super(message); }
    }

    public static class ThrowingController {
        @org.springframework.web.bind.annotation.GetMapping("/api/items/{id}")
        public org.springframework.http.ResponseEntity<Object> get(@org.springframework.web.bind.annotation.PathVariable String id) {
            throw new ResourceNotFoundException("missing " + id);
        }
    }

    @RestControllerAdvice
    public static class MutatedAdvice {
        @ExceptionHandler(ResourceNotFoundException.class)
        public Object handle(ResourceNotFoundException ex) {
            throw new IllegalStateException("mutated advice blew up");
        }
    }

    @Test
    public void throwingAdviceMustFallBackToExceptionDerivedStatus() throws Exception {
        MockMvc mvc = new MockMvc(new ThrowingController(), new MutatedAdvice());
        mvc.perform(get("/api/items/42"))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.status").value(404));
    }

    @RestControllerAdvice
    public static class NullReturningAdvice {
        @ExceptionHandler(ResourceNotFoundException.class)
        public Object handle(ResourceNotFoundException ex) { return null; }
    }

    @Test
    public void nullReturningAdviceMustFallBackToExceptionDerivedStatus() throws Exception {
        MockMvc mvc = new MockMvc(new ThrowingController(), new NullReturningAdvice());
        var actions = mvc.perform(get("/api/items/42"));
        var response = actions.getResponse();
        if (response.getStatus() != 404) {
            throw new AssertionError("status=" + response.getStatus() + " body=[" + response.getContentAsString() + "]");
        }
        actions.andExpect(jsonPath("$.status").value(404));
    }
}`
  }]);

  await runTimeStubFidelitySuite(harness);
  await runAwaitilityStubFidelitySuite(harness);
  await runMockitoStubFidelitySuite(harness);
  await runMockitoMatcherSpyFidelitySuite(harness);
  await runMockitoInjectionCaptorHygieneFidelitySuite(harness);
  await runAssertJStubFidelitySuite(harness);
  await runAssertJSoftAssertionsFidelitySuite(harness);
  await runJUnitAnnotationsFidelitySuite();
  await runArchUnitBytecodeFidelitySuite(harness);
  await runArchUnitAdvancedFidelitySuite(harness);
  await runArchUnitArchitectureFidelitySuite(harness);
}

module.exports = { runStubFidelitySuite };
