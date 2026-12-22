const assert = require('assert');
const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');

async function runJUnitAnnotationsFidelitySuite() {
  console.log('\n--- JUnit annotations, TempDir, RepeatedTest, Assumptions, Timeout (Spec 75 4.5) ---');

  const tempDirResult = await JvmExecutionService.execute({
    files: [{
      path: 'src/test/java/com/stubs/TempDirLifecycleTest.java',
      content: `package com.stubs;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;

public class TempDirLifecycleTest {
    static final List<Path> CREATED = Collections.synchronizedList(new ArrayList<>());
    @TempDir Path fieldDir;

    @BeforeEach void beforeEachWritesMarker() throws Exception {
        assertNotNull(fieldDir);
        Files.writeString(fieldDir.resolve("marker.txt"), "ready");
    }

    @AfterEach void afterEachSeesMarker() throws Exception {
        assertNotNull(fieldDir);
        assertTrue(Files.exists(fieldDir.resolve("marker.txt")));
    }

    static void record(Path dir) { CREATED.add(dir); }

    @Test @Tag("fast") @Tag("alpha") void aPassingTempDir(@TempDir Path paramDir) throws Exception {
        assertNotNull(fieldDir);
        assertTrue(!fieldDir.equals(paramDir), "field and parameter TempDirs must differ");
        Files.writeString(fieldDir.resolve("pass.txt"), "ok");
        Files.writeString(paramDir.resolve("pass.txt"), "ok");
        assertTrue(Files.exists(paramDir.resolve("pass.txt")));
        record(fieldDir);
        record(paramDir);
    }

    @Test @Tag("slow") void bFailingTempDir(@TempDir Path paramDir) throws Exception {
        Files.writeString(paramDir.resolve("fail.txt"), "x");
        record(fieldDir);
        record(paramDir);
        fail("intentional failure");
    }

    @Test void cAbortedTempDir(@TempDir Path paramDir) throws Exception {
        Files.writeString(paramDir.resolve("abort.txt"), "x");
        record(fieldDir);
        record(paramDir);
        Assumptions.assumeTrue(false, "not ready");
        fail("must not run");
    }

    @Test @Timeout(value = 120, unit = TimeUnit.MILLISECONDS)
    void dTimeoutTempDir(@TempDir Path paramDir) throws Exception {
        Files.writeString(paramDir.resolve("timeout.txt"), "x");
        record(fieldDir);
        record(paramDir);
        Thread.sleep(2000);
    }

    @Test void eFastTestPasses() {
        assertTrue(true);
    }

    @Test @Timeout(value = 1, unit = TimeUnit.SECONDS) void fWithinTimeoutPasses() throws Exception {
        Thread.sleep(30);
    }

    @Test void gVerifyCleanup() {
        assertEquals(8, CREATED.size(), "Expected 4 invocations x 2 dirs: " + CREATED);
        for (Path dir : CREATED) {
            assertTrue(!Files.exists(dir), "TempDir was not cleaned: " + dir);
        }
    }

    @Test @Disabled void hDisabledMethod() {
        fail("disabled must not run");
    }
}
`
    }],
    timeoutMs: 20000
  });

  assert.strictEqual(tempDirResult.isCompilable, true,
    `TempDir suite must compile: ${tempDirResult.error || JSON.stringify(tempDirResult.syntaxErrors)}`);
  assert.strictEqual(tempDirResult.passedCount, 4, `passedCount=${tempDirResult.passedCount}`);
  assert.strictEqual(tempDirResult.failedCount, 2, `failedCount=${tempDirResult.failedCount}`);
  assert.strictEqual(tempDirResult.abortedCount, 1, `abortedCount=${tempDirResult.abortedCount}`);
  assert.strictEqual(tempDirResult.executedTestCount, 6, `executedTestCount=${tempDirResult.executedTestCount}`);
  assert.strictEqual(tempDirResult.skippedCount, 1, `skippedCount=${tempDirResult.skippedCount}`);

  const byMethod = (name) => tempDirResult.testResults.find((t) => t.testName.includes(name));
  const passing = byMethod('aPassingTempDir');
  const failing = byMethod('bFailingTempDir');
  const aborted = byMethod('cAbortedTempDir');
  const timedOut = byMethod('dTimeoutTempDir');
  assert(passing && passing.status === 'PASSED', `passing=${JSON.stringify(passing)}`);
  assert.deepStrictEqual(passing.tags, ['alpha', 'fast']);
  assert(failing && failing.status === 'FAILED' && failing.failureReason.includes('intentional failure'));
  assert(aborted && aborted.status === 'ABORTED', `aborted=${JSON.stringify(aborted)}`);
  assert(timedOut && timedOut.status === 'FAILED' && timedOut.failureType === 'TIMEOUT',
    `timedOut=${JSON.stringify(timedOut)}`);
  assert(timedOut.failureReason.includes('120ms'), `timeout message=${timedOut.failureReason}`);
  assert(byMethod('gVerifyCleanup') && byMethod('gVerifyCleanup').status === 'PASSED',
    `verifyCleanup=${JSON.stringify(byMethod('gVerifyCleanup'))}`);
  assert(!byMethod('hDisabledMethod'), 'disabled method must not produce a result');

  for (const result of tempDirResult.testResults) {
    const audit = result.tempDirAudit;
    assert(audit, `Missing tempDirAudit on ${result.testName}`);
    assert.strictEqual(audit.createdCount, audit.cleanedCount,
      `Not all temp dirs cleaned for ${result.testName}: ${JSON.stringify(audit)}`);
    assert.strictEqual(audit.cleanupSucceeded, true,
      `Cleanup failed for ${result.testName}: ${JSON.stringify(audit)}`);
    assert.deepStrictEqual(audit.cleanupErrors, []);
  }

  const repeatedResult = await JvmExecutionService.execute({
    files: [{
      path: 'src/test/java/com/stubs/RepeatedAssumptionsTest.java',
      content: `package com.stubs;
import org.junit.jupiter.api.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

@Tag("classTag")
public class RepeatedAssumptionsTest {
    static int repeatedExecutions = 0;
    static final List<String> lifecycle = new ArrayList<>();

    @BeforeEach void before() { lifecycle.add("before"); }
    @AfterEach void after() { lifecycle.add("after"); }

    @RepeatedTest(3) @Tag("repeat") void repeating(RepetitionInfo info) {
        assertEquals(3, info.getTotalRepetitions());
        assertEquals(++repeatedExecutions, info.getCurrentRepetition());
        assertEquals(0, info.getFailureCount());
        assertTrue(!lifecycle.isEmpty(), "BeforeEach must run before the repeated body");
    }

    @Test void verifyRepeatedTotals() {
        assertEquals(3, repeatedExecutions);
    }

    @Tag("assume") @Test void assumeTrueAborts() {
        Assumptions.assumeTrue(false, "skip");
        fail("must not run");
    }

    @Tag("assume") @Test void assumeFalseAborts() {
        Assumptions.assumeFalse(true);
        fail("must not run");
    }

    @Test void assumeTruePasses() {
        Assumptions.assumeTrue(true);
        assertTrue(true);
    }

    @Test void assumingThatFalseDoesNotAbort() {
        Assumptions.assumingThat(false, () -> fail("body must be skipped"));
        assertTrue(true);
    }

    @Test void assumingThatTruePropagatesAbort() {
        Assumptions.assumingThat(true, () -> Assumptions.assumeTrue(false));
    }
}
`
    }, {
      path: 'src/test/java/com/stubs/DisabledWholeClassTest.java',
      content: `package com.stubs;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;

@Disabled
public class DisabledWholeClassTest {
    @Test void disabledOne() { fail("must not run"); }
    @RepeatedTest(2) void disabledRepeat() { fail("must not run"); }
}
`
    }],
    timeoutMs: 20000
  });

  assert.strictEqual(repeatedResult.isCompilable, true);
  assert.strictEqual(repeatedResult.passedCount, 6, `passedCount=${repeatedResult.passedCount}`);
  assert.strictEqual(repeatedResult.failedCount, 0, `failedCount=${repeatedResult.failedCount}`);
  assert.strictEqual(repeatedResult.abortedCount, 3, `abortedCount=${repeatedResult.abortedCount}`);
  assert.strictEqual(repeatedResult.executedTestCount, 6, `executedTestCount=${repeatedResult.executedTestCount}`);
  assert.strictEqual(repeatedResult.skippedCount, 3, `skippedCount=${repeatedResult.skippedCount}`);
  assert.strictEqual(repeatedResult.testResults.length, 9, `results=${repeatedResult.testResults.length}`);

  const repeatedCalls = repeatedResult.testResults.filter((t) => t.testName.includes('repeating'));
  assert.strictEqual(repeatedCalls.length, 3);
  for (let i = 0; i < repeatedCalls.length; i++) {
    assert.strictEqual(repeatedCalls[i].status, 'PASSED');
    assert.deepStrictEqual(repeatedCalls[i].tags, ['classTag', 'repeat']);
  }
  const abortedRepeated = repeatedResult.testResults.filter((t) => t.status === 'ABORTED');
  assert.strictEqual(abortedRepeated.length, 3);
  assert(abortedRepeated.every((t) => t.tags.includes('classTag')));

  const nestedResult = await JvmExecutionService.execute({
    files: [{
      path: 'src/test/java/com/stubs/NestedTempDirTagsTest.java',
      content: `package com.stubs;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import static org.junit.jupiter.api.Assertions.*;

@Tag("outer")
public class NestedTempDirTagsTest {
    @TempDir Path outerDir;

    @Nested
    @Tag("inner")
    class NestedCase {
        @TempDir Path innerDir;

        @Test @Tag("method") void flowers(@TempDir Path paramDir) throws Exception {
            assertNotNull(outerDir);
            assertNotNull(innerDir);
            assertNotNull(paramDir);
            assertTrue(!outerDir.equals(innerDir), "outer and inner TempDirs must differ");
            assertTrue(!innerDir.equals(paramDir), "inner and parameter TempDirs must differ");
            Files.writeString(paramDir.resolve("file.txt"), "ok");
            assertTrue(Files.exists(paramDir.resolve("file.txt")));
        }
    }
}
`
    }],
    timeoutMs: 20000
  });

  assert.strictEqual(nestedResult.isCompilable, true);
  assert.strictEqual(nestedResult.passedCount, 1, `passedCount=${nestedResult.passedCount}`);
  assert.strictEqual(nestedResult.failedCount, 0, `failedCount=${nestedResult.failedCount}`);
  const nested = nestedResult.testResults[0];
  assert.deepStrictEqual(nested.tags, ['inner', 'method', 'outer']);
  assert(nested.tempDirAudit && nested.tempDirAudit.createdCount === 3
    && nested.tempDirAudit.cleanedCount === 3 && nested.tempDirAudit.cleanupSucceeded === true,
    `nested audit=${JSON.stringify(nested.tempDirAudit)}`);

  console.log('  ? JUnit annotations, TempDir cleanup, RepeatedTest, Assumptions, Timeout (3 suites)');
}

module.exports = { runJUnitAnnotationsFidelitySuite };
