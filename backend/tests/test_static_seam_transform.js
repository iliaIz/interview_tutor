/**
 * Spec 72 P4 / T02: explicit AST static-seam transform tests.
 *
 * Exercises JvmMutationEngine.execute against the real ResidentSandboxDaemon / CompilerService:
 * 1. Declared allowlisted seams (Instant.now, UUID.randomUUID) are rewritten for baseline and
 *    every mutant; undeclared calls and string literals stay untouched.
 * 2. A mutant receives the same transform as the baseline (a mutant that still observes the
 *    pinned Instant survives).
 * 3. Unresolved seam -> STILLBORN with STATIC_SEAM_UNRESOLVED.
 * 4. Ambiguous seam -> STILLBORN with STATIC_SEAM_AMBIGUOUS.
 */

const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function runTests() {
  console.log('=== 1. Declared seams transformed identically; undeclared calls untouched ===');

  const declaredSource = `package com.seam.demo;

import java.time.Instant;
import java.util.UUID;

public class TokenFacade {
    public static String stamp() {
        return UUID.randomUUID() + "@" + Instant.now().toEpochMilli();
    }
}`;

  const clockFacadeSource = `package com.seam.demo;

import java.time.Instant;
import java.time.LocalDate;

public class ClockFacade {
    public static Instant now() {
        return Instant.EPOCH;
    }

    public static String literal() {
        return "Instant.now()";
    }

    public static LocalDate today() {
        return LocalDate.now();
    }
}`;

  const seamTestSource = `package com.seam.demo;

import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;
import org.mockito.Mockito;
import java.time.Instant;
import java.time.LocalDate;
import static org.junit.jupiter.api.Assertions.*;

public class SeamTransformTest {
    @Test
    void declaredSeamIsInterceptedForBaselineAndMutant() {
        Instant pinned = Instant.parse("2026-04-01T10:00:00Z");
        try (MockedStatic<Instant> mock = Mockito.mockStatic(Instant.class, Mockito.CALLS_REAL_METHODS)) {
            mock.when(Instant::now).thenReturn(pinned);
            assertTrue(TokenFacade.stamp().endsWith("@" + pinned.toEpochMilli()));
        }
    }

    @Test
    void undeclaredCallsAndLiteralsAreUntouched() {
        assertEquals(Instant.EPOCH, ClockFacade.now());
        assertEquals("Instant.now()", ClockFacade.literal());
        assertNotNull(ClockFacade.today());
        assertEquals(LocalDate.of(1970, 1, 1), LocalDate.ofEpochDay(0));
    }
}`;

  const seamFiles = [
    { path: 'src/main/java/com/seam/demo/TokenFacade.java', content: declaredSource },
    { path: 'src/main/java/com/seam/demo/ClockFacade.java', content: clockFacadeSource },
    { path: 'src/test/java/com/seam/demo/SeamTransformTest.java', content: seamTestSource }
  ];

  // Mutant injects a literal prefix but keeps the declared Instant.now() seam. If the mutant
  // source map receives the same allowlist transform as the baseline, the pinned Instant is
  // still observed and the existing assertions pass (SURVIVED). Without the transform the
  // mutant would read the real clock and be KILLED.
  const seamMutantSource = `package com.seam.demo;

public class TokenFacade {
    public static String stamp() {
        return "v2@" + java.time.Instant.now().toEpochMilli();
    }
}`;

  const seamRes = await JvmExecutionService.executeMutation({
    files: seamFiles,
    mutants: [{
      id: 'm_seam_same_transform',
      name: 'SameSeamTransformMutant',
      file: 'src/main/java/com/seam/demo/TokenFacade.java',
      line: 8,
      mutatedContent: seamMutantSource
    }],
    requiredScore: 100
  });

  assert(seamRes.baselinePassed === true,
    `Baseline must pass under allowlisted seam transform: ${seamRes.error}`);
  const mSeam = seamRes.mutantResults.find(m => m.id === 'm_seam_same_transform');
  assert(mSeam?.status === 'SURVIVED',
    `Mutant must receive the same allowlisted transform (expected SURVIVED), got ${mSeam?.status} ${mSeam?.failureReason}`);

  const undeclaredRun = await JvmExecutionService.execute({ files: seamFiles, timeoutMs: 20000 });
  assert(undeclaredRun.success === true,
    `Undeclared calls must remain untouched: ${undeclaredRun.error || JSON.stringify(undeclaredRun.testResults)}`);

  console.log('=== 2. Unresolved seam produces structured STILLBORN ===');

  const unresolvedBase = `package com.seam.unresolved;

public class SeamService {
    public static long stamp() {
        return 1L;
    }
}`;
  const unresolvedTest = `package com.seam.unresolved;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

public class SeamServiceTest {
    @Test
    void baseline() {
        assertEquals(1L, SeamService.stamp());
    }
}`;
  const unresolvedMutant = `package com.seam.unresolved;

public class SeamService {
    public static long stamp() {
        return Instant.now().toEpochMilli();
    }
}`;

  const unresolvedRes = await JvmExecutionService.executeMutation({
    files: [
      { path: 'src/main/java/com/seam/unresolved/SeamService.java', content: unresolvedBase },
      { path: 'src/test/java/com/seam/unresolved/SeamServiceTest.java', content: unresolvedTest }
    ],
    mutants: [{
      id: 'm_unresolved_seam',
      name: 'UnresolvedSeamMutant',
      file: 'src/main/java/com/seam/unresolved/SeamService.java',
      line: 5,
      mutatedContent: unresolvedMutant
    }],
    requiredScore: 100
  });

  assert(unresolvedRes.baselinePassed === true, `Unresolved baseline failed: ${unresolvedRes.error}`);
  const mUnresolved = unresolvedRes.mutantResults.find(m => m.id === 'm_unresolved_seam');
  assert(mUnresolved?.status === 'STILLBORN' && String(mUnresolved?.failureReason).includes('STATIC_SEAM_UNRESOLVED'),
    `Expected STATIC_SEAM_UNRESOLVED STILLBORN, got ${mUnresolved?.status} ${mUnresolved?.failureReason}`);
  assert(unresolvedRes.stillbornCount === 1,
    `Expected stillbornCount=1, got ${unresolvedRes.stillbornCount}`);

  console.log('=== 3. Ambiguous seam produces structured STILLBORN ===');

  const otherInstant = `package com.other;

public class Instant {
    public static Instant now() {
        return new Instant();
    }

    public long toEpochMilli() {
        return 0L;
    }
}`;
  const ambiguousBase = `package com.seam.ambiguous;

public class SeamService {
    public static long stamp() {
        return 7L;
    }
}`;
  const ambiguousTest = `package com.seam.ambiguous;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

public class SeamServiceTest {
    @Test
    void baseline() {
        assertEquals(7L, SeamService.stamp());
    }
}`;
  const ambiguousMutant = `package com.seam.ambiguous;

import java.time.*;
import com.other.*;

public class SeamService {
    public static long stamp() {
        return Instant.now().toEpochMilli();
    }
}`;

  const ambiguousRes = await JvmExecutionService.executeMutation({
    files: [
      { path: 'src/main/java/com/other/Instant.java', content: otherInstant },
      { path: 'src/main/java/com/seam/ambiguous/SeamService.java', content: ambiguousBase },
      { path: 'src/test/java/com/seam/ambiguous/SeamServiceTest.java', content: ambiguousTest }
    ],
    mutants: [{
      id: 'm_ambiguous_seam',
      name: 'AmbiguousSeamMutant',
      file: 'src/main/java/com/seam/ambiguous/SeamService.java',
      line: 7,
      mutatedContent: ambiguousMutant
    }],
    requiredScore: 100
  });

  assert(ambiguousRes.baselinePassed === true, `Ambiguous baseline failed: ${ambiguousRes.error}`);
  const mAmbiguous = ambiguousRes.mutantResults.find(m => m.id === 'm_ambiguous_seam');
  assert(mAmbiguous?.status === 'STILLBORN' && String(mAmbiguous?.failureReason).includes('STATIC_SEAM_AMBIGUOUS'),
    `Expected STATIC_SEAM_AMBIGUOUS STILLBORN, got ${mAmbiguous?.status} ${mAmbiguous?.failureReason}`);
  assert(ambiguousRes.stillbornCount === 1,
    `Expected stillbornCount=1, got ${ambiguousRes.stillbornCount}`);

  console.log('\nALL STATIC SEAM TRANSFORM TESTS PASSED!');
}

runTests().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
