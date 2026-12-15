process.env.DB_PATH = ':memory:';

const assert = require('assert');
const http = require('http');
const express = require('express');
const {
  normalizePracticeContext,
  normalizeIncidentsContext,
  normalizeSystemDesignContext
} = require('../../shared/dist');
const { db } = require('../dist/services/db');
const { llmGateway, LlmGatewayUnavailableError } = require('../dist/services/LlmGatewayClient');
const { ChallengeGroundTruthService } = require('../dist/services/practice/ChallengeGroundTruthService');
const { getChallengeDomain } = require('../dist/utils/challengeDomain');
const { buildPracticeTutorSystemPrompt } = require('../dist/prompts/practiceTutorPrompts');
const practiceTutorModule = require('../dist/routes/practiceTutor');

const practiceTutorRouter = practiceTutorModule.default;
const { resolveTutorRouteContext } = practiceTutorModule;

console.log('🧪 Starting Spec 58 /api/practice-tutor Route & Resolver Verification Suite...');

const WEAK_STARTER_TEST = `
class Spec58StarterStub {
  // TODO: implement boundary assertions for calculateFee
  void placeholder() { }
}`.trim();

const CANONICAL_GUARD_TEST = `
@Test
public void shouldCalculateTieredFee() {
  TieredFeeCalculator calc = new TieredFeeCalculator();
  BigDecimal fee = calc.calculateFee(new BigDecimal("1500.00"));
  assertThat(fee).isEqualByComparingTo(new BigDecimal("30.00"));
}`.trim();

const LEAKED_LLM_MARKDOWN = `
Вот готовое решение:
\`\`\`java
${CANONICAL_GUARD_TEST}
\`\`\`
`;

function seedInMemoryChallenge() {
  const manifest = {
    id: 'kata_spec58_guard',
    slug: 'kata-spec58-guard',
    title: 'Spec 58 Fee Guard Kata',
    category: 'testing_mutation',
    track: 'testing_mutation',
    badge: 'Spec58',
    difficulty: 'Middle',
    requiredMutationScore: 100,
    shortDescription: 'Verify fee boundary',
    instructionsMarkdown: 'Write boundary assertions for calculateFee in Spec58GuardTest without leaking.',
    workspaceFiles: [{ path: 'src/test/java/com/curriculum/spec58/Spec58GuardTest.java', content: WEAK_STARTER_TEST }],
    referenceSolutionFiles: [{ path: 'src/test/java/com/curriculum/spec58/Spec58GuardTest.java', content: CANONICAL_GUARD_TEST }],
    mutants: [
      {
        id: 'm_fee_tier',
        name: 'BoundaryConditionMutator',
        description: 'Changed > 1000 to >= 1000',
        file: 'src/main/java/com/curriculum/spec58/TieredFeeCalculator.java',
        line: 12,
        mutatedContent: 'if (amount.compareTo(THRESHOLD) >= 0) { ... }'
      }
    ]
  };
  db.prepare(
    'INSERT INTO coding_challenges (id, slug, title, category, track, badge, difficulty, target_stack, short_description, instructions_markdown, manifest_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    manifest.id, manifest.slug, manifest.title, manifest.category, 'testing_mutation',
    manifest.badge, manifest.difficulty, 'Java 21 LTS', manifest.shortDescription, manifest.instructionsMarkdown, JSON.stringify(manifest)
  );

  const misleadingManifest = {
    ...manifest,
    id: 'kata_misleading_title',
    slug: 'kata-misleading-title',
    title: 'Gilded Rose ThreadLocal TripService Isolation',
    category: 'Legacy & Refactoring',
    track: 'testing_mutation'
  };
  db.prepare(
    'INSERT INTO coding_challenges (id, slug, title, category, track, badge, difficulty, target_stack, short_description, instructions_markdown, manifest_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    misleadingManifest.id, misleadingManifest.slug, misleadingManifest.title, misleadingManifest.category, 'testing_mutation',
    misleadingManifest.badge, misleadingManifest.difficulty, 'Java 21 LTS', misleadingManifest.shortDescription, misleadingManifest.instructionsMarkdown, JSON.stringify(misleadingManifest)
  );

  const lldManifest = {
    ...manifest,
    id: 'ch_lld_spec69',
    slug: 'ch-lld-spec69',
    title: 'Distributed Rate Limiter',
    category: 'Low-Level Design (LLD)',
    track: 'lld_bigtech'
  };
  db.prepare(
    'INSERT INTO coding_challenges (id, slug, title, category, track, badge, difficulty, target_stack, short_description, instructions_markdown, manifest_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    lldManifest.id, lldManifest.slug, lldManifest.title, lldManifest.category, 'lld_bigtech',
    lldManifest.badge, lldManifest.difficulty, 'Java 21 LTS', lldManifest.shortDescription, lldManifest.instructionsMarkdown, JSON.stringify(lldManifest)
  );

  db.prepare(
    `INSERT INTO bug_challenges (id, topic_id, topic_name, preset, difficulty, category_badge, title, subtopic, language, code_snippet, bug_explanation, fixed_code, hints_json, is_solved)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(
    'bug_spec62_guard',
    'concurrency',
    'Concurrency & JMM',
    'race_condition',
    'Senior',
    '⚡ Concurrency',
    'Spec 62 Check-Then-Act Map Bug',
    'ConcurrentHashMap atomicity',
    'java',
    'if (!map.containsKey(key)) { map.put(key, expensiveInit(key)); }',
    'Операции containsKey и put не атомарны, два потока одновременно вычисляют и перезаписывают значение.',
    'public Value getOrCreate(String key) {\n  return map.computeIfAbsent(key, k -> expensiveInit(k));\n}',
    JSON.stringify(['Посмотри на атомарность связки containsKey + put'])
  );
}

async function run() {
  seedInMemoryChallenge();

  // 1. Direct unit check of resolveTutorRouteContext across all 5 arenas + legacy fallback
  {
    const practiceCanonical = resolveTutorRouteContext(
      normalizePracticeContext({
        kataId: 'kata_spec58_guard',
        kataTitle: 'Spec 58 Fee Guard Kata',
        kataCategory: 'Concurrency Lab',
        kataInstructions: 'Use StampedLock optimistic reads cleanly.',
        activeFilePath: 'src/main/java/OrderBook.java',
        activeFileContent: 'long stamp = lock.tryOptimisticRead();',
        selectedCodeSnippet: 'lock.tryOptimisticRead()',
        cursorLine: 14,
        cursorColumn: 9,
        survivingMutants: [{ id: 'm1', name: 'Mutant1', file: 'OrderBook.java', line: 14 }],
        activeCompassRuleId: 'STAMPED_LOCK_OPTIMISTIC',
        activeWhiteboardSnippet: { title: 'Stamp Flow', code: 'lock.validate(stamp)', language: 'java' },
        academyBridgeContext: { moduleTitle: 'Loom & Locks', learningObjective: 'Optimistic read' },
        hintTier: 2,
        persona: 'senior_socratic',
        assistanceLevel: 3
      })
    );
    assert.strictEqual(practiceCanonical.arena, 'practice');
    assert.strictEqual(practiceCanonical.isPolymorphic, true, 'arena === practice MUST set isPolymorphic = true');
    assert.strictEqual(practiceCanonical.isPracticeArena, true);
    assert.strictEqual(practiceCanonical.context.entityTitle, 'Spec 58 Fee Guard Kata');
    assert.strictEqual(practiceCanonical.context.selectedCodeSnippet, 'lock.tryOptimisticRead()');
    assert.strictEqual(practiceCanonical.context.cursorLine, 14);
    assert.strictEqual(practiceCanonical.context.activeWhiteboardSnippet.title, 'Stamp Flow');
    assert.strictEqual(practiceCanonical.context.academyBridgeContext.moduleTitle, 'Loom & Locks');
    assert.strictEqual(practiceCanonical.context.hintTier, 2);

    for (const arena of ['practice', 'sql_arena', 'companies', 'system_design', 'incidents']) {
      const res = resolveTutorRouteContext({ arena, entityId: `e-${arena}`, entityTitle: `T-${arena}`, domain: 'D' });
      assert.strictEqual(res.arena, arena);
      assert.strictEqual(res.isPolymorphic, true, `Arena ${arena} must resolve as polymorphic`);
    }

    const legacyResolved = resolveTutorRouteContext({
      kataId: 'kata_spec58_guard',
      kataTitle: 'Legacy Title',
      activeFileContent: 'class Legacy {}',
      testFailureMessage: 'Expected 1 but got 0'
    });
    assert.strictEqual(legacyResolved.isPolymorphic, false);
    assert.strictEqual(legacyResolved.context.entityId, 'kata_spec58_guard');
    assert.strictEqual(legacyResolved.context.activeCodeOrQuery, 'class Legacy {}');
    assert.strictEqual(legacyResolved.context.runtimeError, 'Expected 1 but got 0');
    console.log('✅ resolveTutorRouteContext (all 5 arenas + legacy compat): PASSED');
  }

  const origCompleteText = llmGateway.completeText.bind(llmGateway);
  const origStreamChat = llmGateway.streamChat.bind(llmGateway);
  let lastExecOpts = null;
  let mockBehavior = { mode: 'text', text: 'Проверь граничное условие по модулю.' };

  llmGateway.completeText = async (opts) => {
    lastExecOpts = opts;
    if (mockBehavior.mode === '429') {
      throw new LlmGatewayUnavailableError('rate_limit_exceeded', '429 mocked');
    }
    if (mockBehavior.mode === '503') {
      throw new LlmGatewayUnavailableError('proxy_unreachable', '503 mocked');
    }
    return mockBehavior.text;
  };

  llmGateway.streamChat = async function* (opts) {
    lastExecOpts = opts;
    yield 'Попробуй ';
    yield mockBehavior.text;
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const uid = req.headers['x-user-id'];
    if (typeof uid === 'string' && uid.trim()) {
      req.user = { id: uid.trim(), role: 'user' };
    }
    next();
  });
  app.use('/api/practice-tutor', practiceTutorRouter);

  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/practice-tutor`;

  const postJson = (path, body, extraHeaders = {}) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
      body: JSON.stringify(body)
    });

  try {
    // 2. POST /chat with canonical arena === 'practice' (JSON + TreeEditDistanceGuard)
    mockBehavior = { mode: 'text', text: LEAKED_LLM_MARKDOWN };
    const chatBody = {
      ...normalizePracticeContext({
        kataId: 'kata_spec58_guard',
        kataTitle: 'Spec 58 Fee Guard Kata',
        kataCategory: 'testing_mutation',
        kataInstructions: '',
        activeFilePath: 'src/test/java/Spec58GuardTest.java',
        activeFileContent: 'public class Spec58GuardTest {}',
        selectedCodeSnippet: 'assertThat(fee).isNotNull();',
        activeWhiteboardSnippet: { title: 'Fee Matrix', code: 'fee = 30.00', language: 'java' },
        academyBridgeContext: { moduleTitle: 'RIPR Oracles', learningObjective: 'Kill boundary mutant' },
        persona: 'senior_socratic',
        assistanceLevel: 3
      }),
      messages: [{ role: 'user', content: 'Помоги написать тест' }],
      stream: false
    };
    const chatRes = await postJson('/chat', chatBody);
    assert.strictEqual(chatRes.status, 200);
    const chatJson = await chatRes.json();
    assert.strictEqual(chatJson.leakDetected, true, 'Canonical practice /chat must redact leaked SQLite solution');
    assert.ok(chatJson.content.includes('[Socratic Guard]'));
    const chatSysPrompt = lastExecOpts.messages[0].content;
    assert.ok(chatSysPrompt.includes('Spec 58 Fee Guard Kata'));
    assert.ok(chatSysPrompt.includes('assertThat(fee).isNotNull();'));
    assert.ok(chatSysPrompt.includes('Fee Matrix'));
    assert.ok(chatSysPrompt.includes('RIPR Oracles'));
    assert.ok(chatSysPrompt.includes('Write boundary assertions for calculateFee'), 'Must hydrate instructions from SQLite');

    // 3. POST /chat SSE streaming for arena === 'practice'
    const sseRes = await postJson('/chat', { ...chatBody, stream: true });
    assert.strictEqual(sseRes.status, 200);
    assert.ok(sseRes.headers.get('content-type').includes('text/event-stream'));
    const sseText = await sseRes.text();
    assert.ok(sseText.includes('"delta":"Попробуй "'));
    assert.ok(sseText.includes('"done":true,"leakDetected":true'));

    // 4. POST /chat for arena === 'system_design' preserves activeCodeOrQuery, activeFilePath, instructions, companyContext
    mockBehavior = { mode: 'text', text: 'Проверь атомарность списания в 2 фазы.' };
    const sdChatRes = await postJson('/chat', {
      ...normalizeSystemDesignContext({
        scenarioId: 'sd-atm',
        scenarioTitle: 'ATM Dispenser',
        activeStudioTab: 'runtime',
        activeCodeSnippet: 'public void dispense() { /* bug */ }',
        activeFilePath: 'src/main/java/AtmDispenser.java',
        capacityMathSummary: '5000 RPS',
        companyContextName: 'Raiffeisen Bank'
      }),
      messages: [{ role: 'user', content: 'Где баг?' }],
      stream: false
    });
    assert.strictEqual(sdChatRes.status, 200);
    const sdPrompt = lastExecOpts.messages[0].content;
    assert.ok(sdPrompt.includes('src/main/java/AtmDispenser.java'));
    assert.ok(sdPrompt.includes('public void dispense()'));
    assert.ok(sdPrompt.includes('5000 RPS'));
    assert.ok(sdPrompt.includes('Raiffeisen Bank'));
    console.log('✅ POST /chat (canonical practice JSON/SSE + system_design): PASSED');

    // 5. POST /hint with arena === 'practice', hintTier: 0, live persona, TreeEditDistanceGuard & 429/503
    mockBehavior = { mode: 'text', text: LEAKED_LLM_MARKDOWN };
    const hintRes = await postJson('/hint', {
      ...normalizePracticeContext({
        kataId: 'kata_spec58_guard',
        kataTitle: 'Spec 58 Fee Guard Kata',
        activeFilePath: 'src/test/java/Spec58GuardTest.java',
        activeFileContent: 'class Spec58GuardTest {}',
        persona: 'senior_socratic',
        assistanceLevel: 3
      }),
      hintTier: 0
    });
    assert.strictEqual(hintRes.status, 200);
    const hintJson = await hintRes.json();
    assert.strictEqual(hintJson.hintTier, 0, 'hintTier 0 must not fall back to 1');
    assert.strictEqual(hintJson.leakDetected, true);
    assert.ok(hintJson.content.includes('[Socratic Guard]'));
    assert.ok(lastExecOpts.systemPrompt.includes('УРОВЕНЬ 0'));
    assert.ok(lastExecOpts.systemPrompt.includes('SENIOR SOCRATIC'));

    mockBehavior = { mode: '429' };
    const hint429 = await postJson('/hint', { kataId: 'kata_spec58_guard', hintTier: 1 });
    assert.strictEqual(hint429.status, 429);
    assert.strictEqual((await hint429.json()).isGatewayUnavailable, true);

    mockBehavior = { mode: '503' };
    const hint503 = await postJson('/hint', { kataId: 'kata_spec58_guard', hintTier: 1 });
    assert.strictEqual(hint503.status, 503);
    assert.strictEqual((await hint503.json()).isGatewayUnavailable, true);

    // 5b. ChallengeCatalogLoader fallback when challengeId is not in SQLite
    mockBehavior = {
      mode: 'text',
      text: '```java\npublic class DiscountCalculatorTest {\n  private final DiscountCalculator calculator = new DiscountCalculator();\n  @Test\n  public void shouldCalculateStandardDiscount() {\n    BigDecimal price = new BigDecimal("100.00");\n    BigDecimal result = calculator.applyDiscount(price);\n    assertThat(result).isEqualByComparingTo(new BigDecimal("90.00"));\n  }\n}\n```'
    };
    const fallbackHint = await postJson('/hint', { kataId: 'kata_prim_01_scalar_assertions', hintTier: 2 });
    assert.strictEqual(fallbackHint.status, 200);
    assert.strictEqual((await fallbackHint.json()).leakDetected, true, 'ChallengeCatalogLoader fallback must guard leaks');
    console.log('✅ POST /hint (canonical practice, hintTier 0, catalog fallback, Guard, 429/503): PASSED');

    // 6. POST /rule-grounding across ALL 5 compass rule maps + pre-T7 legacy UI aliases, 400 unknown, guard & 429/503
    const expectedRules = [
      ['AAA_PATTERN', 'Паттерн AAA'],
      ['CLOCK_INJECTION', 'Виртуального Времени'],
      ['OUTBOX_PATTERN', 'Transactional Outbox'],
      ['cglib-lifecycle', 'CGLIB-прокси'],
      ['STAMPED_LOCK_OPTIMISTIC', 'StampedLock'],
      ['DISRUPTOR_LOCK_FREE', 'Безблокировочные Очереди'],
      ['REPLACE_CONDITIONAL_WITH_POLYMORPHISM', 'Замена Условий Полиморфизмом'],
      ['SMELL_REMEDIATION', 'Запахами Кода'],
      ['LOCK_FREE_DISRUPTOR', 'Безблокировочные Очереди'],
      ['REPLACE_CONDITIONAL_POLYMORPHISM', 'Замена Условий Полиморфизмом'],
      ['SMELL_REMEDIATION_DEMETER', 'Запахами Кода']
    ];
    mockBehavior = { mode: 'text', text: LEAKED_LLM_MARKDOWN };
    for (const [ruleId, expectedFragment] of expectedRules) {
      const rgRes = await postJson('/rule-grounding', {
        ...normalizePracticeContext({
          kataId: 'kata_spec58_guard',
          kataTitle: 'Spec 58 Fee Guard Kata',
          activeFilePath: 'src/test/java/Spec58GuardTest.java',
          activeFileContent: 'class Spec58GuardTest {}'
        }),
        ruleId
      });
      assert.strictEqual(rgRes.status, 200, `Expected HTTP 200 for ruleId=${ruleId}`);
      const rgJson = await rgRes.json();
      assert.strictEqual(rgJson.ruleId, ruleId);
      assert.ok(rgJson.ruleName.includes(expectedFragment), `Expected ${expectedFragment} in ${rgJson.ruleName}`);
      assert.strictEqual(rgJson.leakDetected, true, `TreeEditDistanceGuard must guard /rule-grounding for ${ruleId}`);
      assert.ok(rgJson.content.includes('[Socratic Guard]'));
    }

    assert.strictEqual((await postJson('/rule-grounding', { ruleId: 'NON_EXISTENT_RULE' })).status, 400);
    mockBehavior = { mode: '429' };
    assert.strictEqual((await postJson('/rule-grounding', { ruleId: 'STAMPED_LOCK_OPTIMISTIC' })).status, 429);
    mockBehavior = { mode: '503' };
    assert.strictEqual((await postJson('/rule-grounding', { ruleId: 'SMELL_REMEDIATION' })).status, 503);
    console.log('✅ POST /rule-grounding (all 5 compass maps, unknown 400, TreeEditDistanceGuard, 429/503): PASSED');

    // 7. GET /*compass-rules endpoints return 5 rules each
    for (const ep of ['compass-rules', 'lld-compass-rules', 'transaction-compass-rules', 'concurrency-compass-rules', 'refactoring-compass-rules']) {
      const r = await fetch(`${baseUrl}/${ep}`);
      assert.strictEqual(r.status, 200);
      const data = await r.json();
      assert.strictEqual(data.rules.length, 5, `${ep} must return 5 rules`);
    }
    console.log('✅ GET /*compass-rules (all 5 endpoints): PASSED');

    // 8. Spec 62: Bug Hunt ground-truth hydration, TreeEditDistanceGuard & POST /verify-diagnosis
    {
      const leakedFixText = '```java\npublic Value getOrCreate(String key) {\n  return map.computeIfAbsent(key, k -> expensiveInit(k));\n}\n```';
      mockBehavior = { mode: 'text', text: leakedFixText };
      const bugHintRes = await postJson(
        '/hint',
        {
          ...normalizeIncidentsContext({
            bugId: 'bug_spec62_guard',
            title: 'Spec 62 Check-Then-Act Map Bug',
            topic: 'concurrency',
            buggyCode: 'if (!map.containsKey(key)) { map.put(key, expensiveInit(key)); }',
            tutorRole: 'code_review'
          }),
          hintTier: 1
        }
      );
      assert.strictEqual(bugHintRes.status, 200);
      const bugHintJson = await bugHintRes.json();
      assert.strictEqual(bugHintJson.leakDetected, true, 'Unsolved Bug Hunt /hint must trigger TreeEditDistanceGuard on fixed_code leak');
      assert.ok(lastExecOpts.systemPrompt.includes('containsKey и put не атомарны'), 'Server prompt must hydrate bug_explanation from SQLite');

      assert.strictEqual((await postJson('/verify-diagnosis', { diagnosis: '   ' })).status, 400);
      assert.strictEqual((await postJson('/verify-diagnosis', { bugId: 'non_existent_bug', diagnosis: 'race' })).status, 404);

      mockBehavior = {
        mode: 'text',
        text: JSON.stringify({
          verdict: 'partial',
          feedback: 'Верно про потоки, но используйте:\n```java\npublic Value getOrCreate(String key) {\n  return map.computeIfAbsent(key, k -> expensiveInit(k));\n}\n```'
        })
      };
      const partialRes = await postJson('/verify-diagnosis', {
        bugId: 'bug_spec62_guard',
        diagnosis: 'Тут проблемы с потоками в мапе',
        context: normalizeIncidentsContext({
          bugId: 'bug_spec62_guard',
          title: 'Spec 62 Check-Then-Act Map Bug',
          buggyCode: 'if (!map.containsKey(key)) { map.put(key, expensiveInit(key)); }'
        })
      });
      assert.strictEqual(partialRes.status, 200);
      const partialJson = await partialRes.json();
      assert.strictEqual(partialJson.verdict, 'partial');
      assert.strictEqual(partialJson.isCorrect, false);
      assert.strictEqual(partialJson.fsrsRecorded, false);
      assert.ok(!partialJson.feedback.includes('expensiveInit(k));\n```'), 'Partial feedback must redact leaked fixed_code');

      mockBehavior = {
        mode: 'text',
        text: JSON.stringify({
          verdict: 'solved',
          feedback: 'Точно: containsKey и put образуют гонку check-then-act.'
        })
      };
      const solvedRes = await postJson('/verify-diagnosis', {
        bugId: 'bug_spec62_guard',
        diagnosis: 'Неатомарная связка containsKey + put допускает двойную инициализацию и перезапись.',
        context: normalizeIncidentsContext({
          bugId: 'bug_spec62_guard',
          title: 'Spec 62 Check-Then-Act Map Bug',
          buggyCode: 'if (!map.containsKey(key)) { map.put(key, expensiveInit(key)); }'
        })
      });
      assert.strictEqual(solvedRes.status, 200);
      const solvedJson = await solvedRes.json();
      assert.strictEqual(solvedJson.verdict, 'solved');
      assert.strictEqual(solvedJson.isCorrect, true);
      assert.strictEqual(solvedJson.fsrsRecorded, true);
      assert.ok(solvedJson.revealedExplanation.includes('не атомарны'));
      const rowAfter = db.prepare('SELECT is_solved FROM bug_challenges WHERE id = ?').get('bug_spec62_guard');
      assert.strictEqual(rowAfter.is_solved, 1, 'verify-diagnosis solved verdict must persist is_solved=1 in SQLite');
      console.log('✅ Spec 62 Bug Hunt ground-truth guard & POST /verify-diagnosis: PASSED');
    }

    // 5. Spec 63 T3: SQL Arena SSE update_whiteboard tool call + anti-spoiler guard + Mermaid pass-through
    {
      const { normalizeSqlArenaContext } = require('../../shared/dist');
      const origStreamChatEvents = llmGateway.streamChatEvents.bind(llmGateway);
      let eventStep = 0;
      const sqlCapturedOpts = [];
      llmGateway.streamChatEvents = async function* (opts) {
        sqlCapturedOpts.push(opts);
        lastExecOpts = opts;
        eventStep++;
        if (eventStep === 1) {
          yield {
            type: 'tool_calls',
            calls: [
              {
                id: 'call_wb_leak',
                name: 'update_whiteboard',
                argumentsJson: JSON.stringify({
                  action: 'write',
                  title: 'Full Solution Leak',
                  language: 'sql',
                  code: "SELECT c.name\nFROM customer c\nJOIN purchase p ON c.customer_key = p.customer_key\nJOIN product pr ON p.product_key = pr.product_key\nWHERE pr.name IN ('Laptop', 'Monitor')\n  AND p.date >= '2024-03-01'\n  AND p.date < '2024-04-01'\nGROUP BY c.customer_key, c.name\nHAVING COUNT(DISTINCT pr.name) = 2\nORDER BY c.name;"
                })
              },
              {
                id: 'call_wb_mermaid',
                name: 'update_whiteboard',
                argumentsJson: JSON.stringify({
                  action: 'write',
                  title: 'ERD Связи',
                  language: 'mermaid',
                  code: 'erDiagram\ncustomer ||--o{ purchase : buys\nproduct ||--o{ purchase : in'
                })
              }
            ]
          };
          return;
        }
        yield { type: 'delta', delta: 'Посмотри на связи таблиц на доске и проверь NULL в NOT IN.' };
      };

      try {
        const res = await postJson('/chat', {
          ...normalizeSqlArenaContext({
            challenge: {
              id: 'sql-alfa-01',
              title: 'Покупатели Laptop и Monitor одновременно (INTERSECT vs HAVING)',
              category: 'aggregations',
              companyContext: { company: 'alfa' }
            },
            companyId: 'alfa_digital',
            currentSql: 'SELECT name FROM customer;',
            executionResult: { error: 'ERROR: subquery trap with NULL' },
            sqlTables: [{ name: 'clients', rowCount: 4, columns: [{ name: 'client_id', dataType: 'integer', nullable: false, isPrimaryKey: true }] }],
            persona: 'senior_socratic',
            assistanceLevel: 2
          }),
          messages: [{ role: 'user', content: 'Почему NOT IN возвращает пустоту и покажи схему?' }],
          stream: true
        });
        assert.strictEqual(res.status, 200);
        const sseText = await res.text();
        const sqlFrames = sseText
          .split('\n\n')
          .map((c) => c.trim())
          .filter((c) => c.startsWith('data:'))
          .map((c) => JSON.parse(c.slice(5).trim()));
        const sqlWbFrame = sqlFrames.find((f) => f.whiteboard && f.whiteboard.language === 'sql');
        assert.ok(sqlWbFrame, 'SSE response must emit SQL whiteboard event from update_whiteboard tool');
        assert.ok(sseText.includes('Посмотри на связи таблиц на доске'), 'Continuation turn delta must follow tool-only response');
        assert.ok(!sqlWbFrame.whiteboard.code.includes('[Socratic Guard]'), 'Spec 70 T2: whiteboard MUST NOT overwrite SQL code with Socratic Guard stub');
        assert.ok(sqlWbFrame.whiteboard.code.includes('HAVING COUNT(DISTINCT pr.name) = 2'), 'Original SQL code preserved behind Spoiler Shield');
        assert.strictEqual(sqlWbFrame.whiteboard.spoilerShield?.flagged, true, 'Full SQL solution on whiteboard must attach spoilerShield.flagged=true');
        assert.ok((sqlWbFrame.whiteboard.spoilerShield?.similarityPercent ?? 0) >= 72);
        const sqlToolOutputMsg = sqlCapturedOpts[1]?.messages?.find((m) => m.role === 'tool' && m.tool_call_id === 'call_wb_leak');
        const sqlToolOutput = JSON.parse(sqlToolOutputMsg.content);
        assert.strictEqual(sqlToolOutput.status, 'DELIVERED_BEHIND_SPOILER_SHIELD');
        assert.ok(sqlToolOutput.directive, 'DELIVERED_BEHIND_SPOILER_SHIELD must include recovery directive');
        assert.ok(sseText.includes('erDiagram'), 'Mermaid diagram on whiteboard must pass through without redaction');
        const mermaidWbFrame = sqlFrames.find((f) => f.whiteboard && f.whiteboard.language === 'mermaid');
        assert.strictEqual(mermaidWbFrame?.whiteboard?.spoilerShield, undefined, 'Mermaid diagram must NOT have spoilerShield');
        const sysPrompt = lastExecOpts.messages[0].content;
        assert.ok(sysPrompt.includes('alfa_digital') || sysPrompt.includes('Альфа'), 'Prompt must receive bank attribution');
        assert.ok(sysPrompt.includes('clients (4 стр.)'), 'Prompt must receive introspected SQL table metadata');
        console.log('✅ Spec 63 T3 SQL Arena SSE update_whiteboard + anti-spoiler guard: PASSED');
      } finally {
        llmGateway.streamChatEvents = origStreamChatEvents;
      }
    }

    // 9. Spec 69 T2: Multi-hop inspect_challenge_ground_truth -> update_whiteboard -> final prose SSE + zero Turn 0 prompt bloat
    {
      const targetSolutions = ChallengeGroundTruthService.getTargetSolutions('kata_spec58_guard');
      assert.deepStrictEqual(targetSolutions, [CANONICAL_GUARD_TEST], 'getTargetSolutions must read referenceSolutionFiles only');
      assert.ok(!targetSolutions.includes(WEAK_STARTER_TEST), 'Starter workspaceFiles test must NOT contaminate targetSolutions');

      mockBehavior = { mode: 'text', text: `\`\`\`java\n${WEAK_STARTER_TEST}\n\`\`\`` };
      const starterLeakRes = await postJson('/hint', {
        ...normalizePracticeContext({
          kataId: 'kata_spec58_guard',
          kataTitle: 'Spec 58 Fee Guard Kata',
          activeFilePath: 'src/test/java/Spec58GuardTest.java',
          activeFileContent: WEAK_STARTER_TEST
        }),
        hintTier: 1
      });
      assert.strictEqual(starterLeakRes.status, 200);
      assert.strictEqual((await starterLeakRes.json()).leakDetected, false, 'Weak starter test must NOT trigger false-positive leak');

      const origStreamChatEvents = llmGateway.streamChatEvents.bind(llmGateway);
      const capturedCallsOpts = [];
      let step = 0;
      llmGateway.streamChatEvents = async function* (opts) {
        capturedCallsOpts.push(opts);
        step++;
        if (step === 1) {
          yield {
            type: 'tool_calls',
            calls: [
              {
                id: 'call_gt_internal',
                name: 'inspect_challenge_ground_truth',
                argumentsJson: JSON.stringify({ disclosureIntent: 'internal_verification', includeMutants: true })
              }
            ]
          };
          return;
        }
        if (step === 2) {
          yield {
            type: 'tool_calls',
            calls: [
              {
                id: 'call_wb_socratic',
                name: 'update_whiteboard',
                argumentsJson: JSON.stringify({
                  action: 'write',
                  title: 'Attempted Spoiler',
                  language: 'java',
                  code: CANONICAL_GUARD_TEST
                })
              }
            ]
          };
          return;
        }
        yield { type: 'delta', delta: 'Проверь граничное условие для 1500.00 на доске.' };
      };

      try {
        const res = await postJson('/chat', {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'senior_socratic',
            assistanceLevel: 3
          }),
          messages: [{ role: 'user', content: 'Почему мой тест не убивает мутанта?' }],
          stream: true
        });
        assert.strictEqual(res.status, 200);
        const sseText = await res.text();
        assert.strictEqual(capturedCallsOpts.length, 3, 'Must execute 2 tool hops + 1 final tool-free prose pass');
        assert.ok(!capturedCallsOpts[0].messages[0].content.includes('shouldCalculateTieredFee'), 'Initial system prompt must NOT contain referenceSolutionFiles');
        const toolNames = (capturedCallsOpts[0].tools || []).map((t) => t.function.name);
        assert.ok(toolNames.includes('update_whiteboard') && toolNames.includes('inspect_challenge_ground_truth'));
        const gtToolMsg = capturedCallsOpts[1].messages.find((m) => m.role === 'tool' && m.tool_call_id === 'call_gt_internal');
        const gtParsed = JSON.parse(gtToolMsg.content);
        assert.strictEqual(gtParsed.available, true);
        assert.strictEqual(gtParsed.disclosurePolicy, 'INTERNAL_ONLY');
        assert.strictEqual(gtParsed.referenceSolutionFiles[0].content, CANONICAL_GUARD_TEST);
        assert.strictEqual(capturedCallsOpts[2].tools, undefined, 'Final prose pass after MAX_TOOL_HOPS must be tool-free');
        assert.ok(sseText.includes('"whiteboard"'), 'SSE must emit whiteboard event');
        const wbSseFrame = sseText
          .split('\n\n')
          .map((c) => c.trim())
          .filter((c) => c.startsWith('data:'))
          .map((c) => JSON.parse(c.slice(5).trim()))
          .find((f) => f.whiteboard);
        assert.ok(wbSseFrame?.whiteboard?.code?.includes('shouldCalculateTieredFee'), 'Spec 70 T2: original code kept behind Spoiler Shield');
        assert.ok(!wbSseFrame.whiteboard.code.includes('[Socratic Guard]'), 'Must NOT overwrite whiteboard code with Socratic Guard stub');
        assert.strictEqual(wbSseFrame.whiteboard.spoilerShield?.flagged, true, 'INTERNAL_ONLY whiteboard must attach spoilerShield.flagged=true');
        assert.ok((wbSseFrame.whiteboard.spoilerShield?.similarityPercent ?? 0) >= 40);
        const wbToolMsg = capturedCallsOpts[2].messages.find((m) => m.role === 'tool' && m.tool_call_id === 'call_wb_socratic');
        const wbToolParsed = JSON.parse(wbToolMsg.content);
        assert.strictEqual(wbToolParsed.status, 'DELIVERED_BEHIND_SPOILER_SHIELD');
        assert.ok(wbToolParsed.directive);
        assert.ok(sseText.includes('Проверь граничное условие для 1500.00 на доске.'));
        console.log('✅ Spec 69 T2 Multi-hop inspect_challenge_ground_truth -> update_whiteboard -> final prose SSE: PASSED');
      } finally {
        llmGateway.streamChatEvents = origStreamChatEvents;
      }
    }

    // 10. Spec 69 T2: Pre-emit code-fence buffering (closed + unclosed) without flushing raw leaks before done
    {
      const origStreamChatEvents = llmGateway.streamChatEvents.bind(llmGateway);
      const parseSseEvents = (raw) =>
        raw
          .split('\n\n')
          .map((chunk) => chunk.trim())
          .filter((chunk) => chunk.startsWith('data:'))
          .map((chunk) => JSON.parse(chunk.slice(5).trim()));

      llmGateway.streamChatEvents = async function* () {
        yield { type: 'delta', delta: 'Сначала проверь граничное условие.\n``' };
        yield { type: 'delta', delta: '`java\n@Test\npublic void shouldCalculateTieredFee() {\n' };
        yield { type: 'delta', delta: '  TieredFeeCalculator calc = new TieredFeeCalculator();\n' };
        yield { type: 'delta', delta: '  BigDecimal fee = calc.calculateFee(new BigDecimal("1500.00"));\n' };
        yield { type: 'delta', delta: '  assertThat(fee).isEqualByComparingTo(new BigDecimal("30.00"));\n}\n```' };
        yield { type: 'delta', delta: '\nПодумай, почему порог важен.' };
      };

      try {
        const res = await postJson('/chat', {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'senior_socratic',
            assistanceLevel: 3
          }),
          messages: [{ role: 'user', content: 'Дай подсказку' }],
          stream: true
        });
        assert.strictEqual(res.status, 200);
        const sseText = await res.text();
        const events = parseSseEvents(sseText);
        const joinedDeltas = events.filter((e) => typeof e.delta === 'string').map((e) => e.delta).join('');
        assert.ok(!joinedDeltas.includes('shouldCalculateTieredFee'), 'Pre-emit fence guard must NEVER flush leaked code in SSE delta chunks');
        assert.ok(joinedDeltas.includes('Сначала проверь граничное условие.'), 'Prose before fence must stream cleanly');
        assert.ok(joinedDeltas.includes('Подумай, почему порог важен.'), 'Prose after fence must stream cleanly');
        assert.ok(joinedDeltas.includes('[Socratic Guard]'), 'Redacted guard block must appear in emitted delta stream');
        const doneEvent = events.find((e) => e.done === true);
        assert.strictEqual(doneEvent.leakDetected, true);
        assert.ok(doneEvent.maxSimilarity >= 0.40);

        // Unclosed fence at stream end must also guard cleanly before done
        llmGateway.streamChatEvents = async function* () {
          yield { type: 'delta', delta: 'Набросок:\n```java\n' + CANONICAL_GUARD_TEST };
        };
        const unclosedRes = await postJson('/chat', {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'senior_socratic',
            assistanceLevel: 3
          }),
          messages: [{ role: 'user', content: 'Подскажи' }],
          stream: true
        });
        const unclosedEvents = parseSseEvents(await unclosedRes.text());
        const unclosedDeltas = unclosedEvents.filter((e) => typeof e.delta === 'string').map((e) => e.delta).join('');
        assert.ok(!unclosedDeltas.includes('shouldCalculateTieredFee'), 'Unclosed fence must be guarded before flush');
        assert.ok(unclosedDeltas.includes('[Socratic Guard]'));
        assert.strictEqual(unclosedEvents.find((e) => e.done === true).leakDetected, true);
        console.log('✅ Spec 69 T2 Pre-emit SSE code-fence buffering (closed + unclosed): PASSED');
      } finally {
        llmGateway.streamChatEvents = origStreamChatEvents;
      }
    }

    // 11. Spec 69 T2: Clean bypass on user_explicitly_requested_solution and PASSED submission scoped by userId
    {
      const origStreamChatEvents = llmGateway.streamChatEvents.bind(llmGateway);
      let hop = 0;
      llmGateway.streamChatEvents = async function* () {
        hop++;
        if (hop === 1) {
          yield {
            type: 'tool_calls',
            calls: [
              {
                id: 'call_gt_explicit',
                name: 'inspect_challenge_ground_truth',
                argumentsJson: JSON.stringify({ disclosureIntent: 'user_explicitly_requested_solution' })
              },
              {
                id: 'call_wb_explicit',
                name: 'update_whiteboard',
                argumentsJson: JSON.stringify({ action: 'write', language: 'java', title: 'Эталонный тест', code: CANONICAL_GUARD_TEST })
              }
            ]
          };
          return;
        }
        yield { type: 'delta', delta: `Разберём эталон:\n\`\`\`java\n${CANONICAL_GUARD_TEST}\n\`\`\`` };
      };

      try {
        const explicitRes = await postJson(
          '/chat',
          {
            ...normalizePracticeContext({
              kataId: 'kata_spec58_guard',
              kataTitle: 'Spec 58 Fee Guard Kata',
              kataCategory: 'testing_mutation',
              activeFilePath: 'src/test/java/Spec58GuardTest.java',
              activeFileContent: WEAK_STARTER_TEST,
              persona: 'senior_socratic',
              assistanceLevel: 3
            }),
            messages: [{ role: 'user', content: 'Покажи готовый эталонный ответ' }],
            stream: true
          },
          { 'x-user-id': 'user_not_passed' }
        );
        assert.strictEqual(explicitRes.status, 200);
        const explicitText = await explicitRes.text();
        const parseFrames = (raw) =>
          raw
            .split('\n\n')
            .map((chunk) => chunk.trim())
            .filter((chunk) => chunk.startsWith('data:'))
            .map((chunk) => JSON.parse(chunk.slice(5).trim()));
        const explicitFrames = parseFrames(explicitText);
        const explicitWb = explicitFrames.find((e) => e.whiteboard);
        assert.ok(explicitWb && explicitWb.whiteboard.code.includes('shouldCalculateTieredFee'), 'Explicit SSE whiteboard frame must be unredacted');
        assert.ok(!explicitWb.whiteboard.code.includes('[Socratic Guard]'));
        const explicitDeltas = explicitFrames.filter((e) => typeof e.delta === 'string').map((e) => e.delta).join('');
        assert.ok(explicitDeltas.includes('shouldCalculateTieredFee'), 'Explicit SSE delta frames must be unredacted');
        assert.ok(!explicitDeltas.includes('[Socratic Guard]'));
        assert.strictEqual(explicitFrames.find((e) => e.done === true).leakDetected, false);
      } finally {
        llmGateway.streamChatEvents = origStreamChatEvents;
      }

      // Scoped PASSED vs FAILED submissions in coding_submissions
      db.prepare(
        `INSERT INTO coding_submissions (id, challenge_id, user_id, files_json, status, score, updated_at)
         VALUES (?, ?, ?, '[]', ?, ?, datetime('now'))`
      ).run('sub_passed_u1', 'kata_spec58_guard', 'user_passed', 'PASSED', 100);
      db.prepare(
        `INSERT INTO coding_submissions (id, challenge_id, user_id, files_json, status, score, updated_at)
         VALUES (?, ?, ?, '[]', ?, ?, datetime('now'))`
      ).run('sub_failed_u2', 'kata_spec58_guard', 'user_failed', 'FAILED', 40);

      mockBehavior = { mode: 'text', text: LEAKED_LLM_MARKDOWN };
      const passedChatSse = await postJson(
        '/chat',
        {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'senior_socratic',
            assistanceLevel: 3
          }),
          messages: [{ role: 'user', content: 'Сравни с эталоном' }],
          stream: true
        },
        { 'x-user-id': 'user_passed' }
      );
      const passedSseText = await passedChatSse.text();
      assert.ok(passedSseText.includes('shouldCalculateTieredFee'), 'PASSED user must receive unredacted solution in SSE');
      assert.ok(!passedSseText.includes('[Socratic Guard]'));
      assert.ok(passedSseText.includes('"done":true,"leakDetected":false'));

      const failedChatSse = await postJson(
        '/chat',
        {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'senior_socratic',
            assistanceLevel: 3
          }),
          messages: [{ role: 'user', content: 'Сравни с эталоном' }],
          stream: true
        },
        { 'x-user-id': 'user_failed' }
      );
      const failedSseText = await failedChatSse.text();
      assert.ok(!failedSseText.includes('shouldCalculateTieredFee'), 'FAILED user must remain guarded');
      assert.ok(failedSseText.includes('[Socratic Guard]'));
      assert.ok(failedSseText.includes('"done":true,"leakDetected":true'));

      const passedHint = await (
        await postJson('/hint', { kataId: 'kata_spec58_guard', hintTier: 2 }, { 'x-user-id': 'user_passed' })
      ).json();
      assert.strictEqual(passedHint.leakDetected, false, 'PASSED user bypasses /hint redaction');
      assert.ok(passedHint.content.includes('shouldCalculateTieredFee'));

      const failedHint = await (
        await postJson('/hint', { kataId: 'kata_spec58_guard', hintTier: 2 }, { 'x-user-id': 'user_failed' })
      ).json();
      assert.strictEqual(failedHint.leakDetected, true, 'FAILED user remains guarded on /hint');

      const passedRg = await (
        await postJson('/rule-grounding', { kataId: 'kata_spec58_guard', ruleId: 'AAA_PATTERN' }, { 'x-user-id': 'user_passed' })
      ).json();
      assert.strictEqual(passedRg.leakDetected, false, 'PASSED user bypasses /rule-grounding redaction');
      console.log('✅ Spec 69 T2 Explicit disclosure & user-scoped PASSED bypass: PASSED');
    }

    // 12. Spec 69 T2: Prompt rendering of evaluationReport + honest mutationTelemetry (pre-run vs 100% killed)
    {
      mockBehavior = { mode: 'text', text: 'Проверь Gate 2 AST.' };
      const preRunRes = await postJson('/chat', {
        ...normalizePracticeContext({
          kataId: 'kata_spec58_guard',
          kataTitle: 'Spec 58 Fee Guard Kata',
          kataCategory: 'testing_mutation',
          activeFilePath: 'src/test/java/Spec58GuardTest.java',
          activeFileContent: WEAK_STARTER_TEST,
          survivingMutants: [{ id: 'm1', name: 'BoundaryMutator', file: 'Fee.java', line: 12 }],
          mutationTelemetry: { hasRun: false, totalMutants: 1, requiredScore: 100 },
          persona: 'senior_socratic',
          assistanceLevel: 3
        }),
        messages: [{ role: 'user', content: 'Что делать?' }],
        stream: false
      });
      assert.strictEqual(preRunRes.status, 200);
      const preRunPrompt = lastExecOpts.messages[0].content;
      assert.ok(preRunPrompt.includes('ЦЕЛЕВЫЕ МУТАНТЫ (ЕЩЁ НЕ ЗАПУСКАЛИСЬ)'), 'Pre-run must label targets honestly');
      assert.ok(!preRunPrompt.includes('ВЫЖИВШИЕ МУТАНТЫ (НЕУБИТЫЕ ТЕСТАМИ)'), 'Pre-run must NOT call unrun mutants surviving');
      assert.ok(preRunPrompt.includes('ДВУХУРОВНЕВОЕ ПРАВИЛО ПО ЭТАЛОНУ'), 'senior_socratic testing branch must use two-tier disclosure rule');
      assert.ok(!preRunPrompt.includes('КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО диктовать готовое решение тестов кандидату'));

      const killedGateFailRes = await postJson('/chat', {
        ...normalizePracticeContext({
          kataId: 'kata_spec58_guard',
          kataTitle: 'Spec 58 Fee Guard Kata',
          kataCategory: 'testing_mutation',
          activeFilePath: 'src/test/java/Spec58GuardTest.java',
          activeFileContent: WEAK_STARTER_TEST,
          survivingMutants: [],
          mutationTelemetry: {
            hasRun: true,
            baselinePassed: true,
            mutationScore: 100,
            requiredScore: 100,
            killedCount: 4,
            survivedCount: 0,
            stillbornCount: 0,
            totalMutants: 4
          },
          evaluationReport: {
            status: 'FAILED',
            overallScore: 62,
            summaryReview: 'Gate 2 AST violation on line 14',
            astViolations: [{ rule: 'TAUTOLOGY_ASSERTION', line: 14, message: 'Solo isNotNull assertion' }],
            concurrencyFindings: ['No carrier pinning']
          },
          persona: 'senior_socratic',
          assistanceLevel: 3
        }),
        messages: [{ role: 'user', content: 'Почему решение не принимается при 100% мутантов?' }],
        stream: false
      });
      assert.strictEqual(killedGateFailRes.status, 200);
      const killedPrompt = lastExecOpts.messages[0].content;
      assert.ok(killedPrompt.includes('МУТАЦИОННЫЙ ГЕЙТ: 100% мутантов убиты (0 выживших).'));
      assert.ok(killedPrompt.includes('overallScore: 62/100'));
      assert.ok(killedPrompt.includes('Gate 2 AST violation on line 14'));
      assert.ok(killedPrompt.includes('[TAUTOLOGY_ASSERTION] (строка 14): Solo isNotNull assertion'));
      assert.ok(killedPrompt.includes('No carrier pinning'));
      console.log('✅ Spec 69 T2 EvaluationReport & honest mutationTelemetry prompt rendering: PASSED');
    }

    // 13. Spec 69 Code Review Fixes: domain routing, fail-closed middle_scaffold, 4+/6+ fences, track gating, PASSED non-stream, pre-stream errors
    {
      const parseFrames = (raw) =>
        raw
          .split('\n\n')
          .map((chunk) => chunk.trim())
          .filter((chunk) => chunk.startsWith('data:'))
          .map((chunk) => JSON.parse(chunk.slice(5).trim()));

      // 13a. Misleading titles in testing_mutation resolve to testing domain & ground-truth directives
      assert.strictEqual(getChallengeDomain({ category: 'testing_mutation', track: 'testing_mutation', slug: 'trip-service-seam' }), 'testing');
      assert.strictEqual(getChallengeDomain({ category: 'Legacy & Seams', track: 'testing_mutation', slug: 'gilded-rose' }), 'testing');
      assert.strictEqual(getChallengeDomain({ category: 'Concurrency', track: 'testing_mutation', slug: 'thread-local-leak' }), 'testing');
      assert.strictEqual(getChallengeDomain({ category: 'Transactions', track: 'testing_mutation', slug: 'financial-transaction-isolation' }), 'testing');

      mockBehavior = { mode: 'text', text: 'Проверь граничный случай.' };
      const misleadingRes = await postJson('/chat', {
        ...normalizePracticeContext({
          kataId: 'kata_misleading_title',
          kataTitle: 'Gilded Rose ThreadLocal TripService Isolation',
          kataCategory: 'Concurrency & Legacy Refactoring',
          activeFilePath: 'src/test/java/GildedTest.java',
          activeFileContent: WEAK_STARTER_TEST,
          persona: 'middle_scaffold',
          assistanceLevel: 2
        }),
        messages: [{ role: 'user', content: 'С чего начать?' }],
        stream: false
      });
      assert.strictEqual(misleadingRes.status, 200);
      const misleadingSysPrompt = lastExecOpts.messages[0].content;
      assert.ok(misleadingSysPrompt.includes('ПРОТОКОЛ ВЕРИФИКАЦИИ И ЭТАЛОНА'), 'testing_mutation kata with misleading title must keep testing ground-truth protocol');
      assert.ok(!misleadingSysPrompt.includes('ЭКСПЕРТ ПО РЕФАКТОРИНГУ'), 'testing_mutation kata must not switch to refactoring persona');

      // 13b. Unpassed testing_mutation user with middle_scaffold (assistanceLevel: 2) still enforces TreeEditDistanceGuard
      mockBehavior = { mode: 'text', text: LEAKED_LLM_MARKDOWN };
      const middleJsonRes = await postJson(
        '/chat',
        {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'middle_scaffold',
            assistanceLevel: 2
          }),
          messages: [{ role: 'user', content: 'Помоги' }],
          stream: false
        },
        { 'x-user-id': 'user_unpassed_middle' }
      );
      assert.strictEqual(middleJsonRes.status, 200);
      const middleJson = await middleJsonRes.json();
      assert.strictEqual(middleJson.leakDetected, true, 'Unpassed middle_scaffold (assistanceLevel 2) must NOT bypass anti-spoiler');
      assert.ok(!middleJson.content.includes('shouldCalculateTieredFee'));
      assert.ok(middleJson.content.includes('[Socratic Guard]'));

      const middleSseRes = await postJson(
        '/chat',
        {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'middle_scaffold',
            assistanceLevel: 2
          }),
          messages: [{ role: 'user', content: 'Помоги' }],
          stream: true
        },
        { 'x-user-id': 'user_unpassed_middle' }
      );
      const middleSseFrames = parseFrames(await middleSseRes.text());
      assert.strictEqual(middleSseFrames.find((e) => e.done === true).leakDetected, true);
      assert.ok(!middleSseFrames.filter((e) => typeof e.delta === 'string').map((e) => e.delta).join('').includes('shouldCalculateTieredFee'));

      // 13c. POST /chat (stream: false) for PASSED user skips redaction
      const passedNonStreamRes = await postJson(
        '/chat',
        {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'senior_socratic',
            assistanceLevel: 3
          }),
          messages: [{ role: 'user', content: 'Сравни с эталоном' }],
          stream: false
        },
        { 'x-user-id': 'user_passed' }
      );
      assert.strictEqual(passedNonStreamRes.status, 200);
      const passedNonStreamJson = await passedNonStreamRes.json();
      assert.strictEqual(passedNonStreamJson.leakDetected, false, 'PASSED user on stream:false must skip redaction');
      assert.ok(passedNonStreamJson.content.includes('shouldCalculateTieredFee'));
      assert.ok(!passedNonStreamJson.content.includes('[Socratic Guard]'));

      // 13d. Nested 4-backtick outer fence wrapping 3-backtick Java solution + 6-backtick fence edge case
      const origStreamChatEvents = llmGateway.streamChatEvents.bind(llmGateway);
      try {
        llmGateway.streamChatEvents = async function* () {
          yield { type: 'delta', delta: 'Вот разбор:\n```' };
          yield { type: 'delta', delta: '`markdown\n```java\n' };
          yield { type: 'delta', delta: CANONICAL_GUARD_TEST.slice(0, 55) };
          yield { type: 'delta', delta: CANONICAL_GUARD_TEST.slice(55) + '\n```' };
          yield { type: 'delta', delta: '\n````\nПопробуй сам.' };
        };
        const nestedRes = await postJson('/chat', {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'senior_socratic',
            assistanceLevel: 3
          }),
          messages: [{ role: 'user', content: 'Подскажи' }],
          stream: true
        });
        const nestedFrames = parseFrames(await nestedRes.text());
        const nestedDeltas = nestedFrames.filter((e) => typeof e.delta === 'string').map((e) => e.delta).join('');
        assert.ok(!nestedDeltas.includes('shouldCalculateTieredFee'), 'Nested 4-backtick fence must buffer and redact inner 3-backtick solution');
        assert.ok(nestedDeltas.includes('Вот разбор:'));
        assert.ok(nestedDeltas.includes('Попробуй сам.'));
        assert.ok(nestedDeltas.includes('[Socratic Guard]'));
        assert.strictEqual(nestedFrames.find((e) => e.done === true).leakDetected, true);

        llmGateway.streamChatEvents = async function* () {
          yield { type: 'delta', delta: `Начало:\n\`\`\`\`\`\`markdown\n\`\`\`java\n${CANONICAL_GUARD_TEST}\n\`\`\`\n\`\`\`\`\`\`\nКонец.` };
        };
        const sixTickRes = await postJson('/chat', {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'senior_socratic',
            assistanceLevel: 3
          }),
          messages: [{ role: 'user', content: 'Подскажи' }],
          stream: true
        });
        const sixFrames = parseFrames(await sixTickRes.text());
        const sixDeltas = sixFrames.filter((e) => typeof e.delta === 'string').map((e) => e.delta).join('');
        assert.ok(!sixDeltas.includes('shouldCalculateTieredFee'), '6-backtick fence must redact without trapping');
        assert.ok(sixDeltas.includes('Конец.'));
        assert.strictEqual(sixFrames.find((e) => e.done === true).leakDetected, true);

        // 13e. Non-testing_mutation practice track (lld_bigtech) excludes inspect_challenge_ground_truth from tools
        let lldOpts = null;
        llmGateway.streamChatEvents = async function* (opts) {
          lldOpts = opts;
          yield { type: 'delta', delta: 'Проверь инвариант Clock.' };
        };
        const lldRes = await postJson('/chat', {
          ...normalizePracticeContext({
            kataId: 'ch_lld_spec69',
            kataTitle: 'Distributed Rate Limiter',
            kataCategory: 'Low-Level Design (LLD)',
            activeFilePath: 'src/main/java/RateLimiter.java',
            activeFileContent: 'class RateLimiter {}',
            persona: 'senior_socratic',
            assistanceLevel: 3
          }),
          messages: [{ role: 'user', content: 'Проверь' }],
          stream: true
        });
        assert.strictEqual(lldRes.status, 200);
        await lldRes.text();
        const lldTools = (lldOpts.tools || []).map((t) => t.function.name);
        assert.ok(lldTools.includes('update_whiteboard'));
        assert.ok(!lldTools.includes('inspect_challenge_ground_truth'), 'lld_bigtech must exclude inspect_challenge_ground_truth');

        // 13f. Pre-stream 429/503 returns JSON before SSE headers + HTTP 400 tool rejection fallback
        llmGateway.streamChatEvents = async function* () {
          throw new LlmGatewayUnavailableError('rate_limit_exceeded', '429 pre-stream');
        };
        const sse429 = await postJson('/chat', { kataId: 'kata_spec58_guard', messages: [{ role: 'user', content: 'Hi' }], stream: true });
        assert.strictEqual(sse429.status, 429);
        assert.ok(sse429.headers.get('content-type').includes('application/json'));
        assert.strictEqual((await sse429.json()).isGatewayUnavailable, true);

        llmGateway.streamChatEvents = async function* () {
          throw new LlmGatewayUnavailableError('proxy_unreachable', '503 pre-stream');
        };
        const sse503 = await postJson('/chat', { kataId: 'kata_spec58_guard', messages: [{ role: 'user', content: 'Hi' }], stream: true });
        assert.strictEqual(sse503.status, 503);
        assert.ok(sse503.headers.get('content-type').includes('application/json'));
        assert.strictEqual((await sse503.json()).isGatewayUnavailable, true);

        llmGateway.streamChatEvents = async function* () {
          throw new Error('HTTP 400: tool_choice unsupported');
        };
        llmGateway.streamChat = async function* () {
          yield 'Fallback prose without tools.';
        };
        const fallback400 = await postJson('/chat', { kataId: 'kata_spec58_guard', messages: [{ role: 'user', content: 'Hi' }], stream: true });
        assert.strictEqual(fallback400.status, 200);
        const fallbackText = await fallback400.text();
        assert.ok(fallbackText.includes('Fallback prose without tools.'));
        assert.ok(fallbackText.includes('"done":true'));
      } finally {
        llmGateway.streamChatEvents = origStreamChatEvents;
      }

      // 13g. Telemetry array/object sanitization & prompt bounds
      const sanitized = resolveTutorRouteContext({
        kataId: 'kata_spec58_guard',
        survivingMutants: 'not-an-array',
        evaluationReport: ['bad-array']
      });
      assert.strictEqual(sanitized.context.survivingMutants, undefined);
      assert.strictEqual(sanitized.context.evaluationReport, undefined);

      const sanitizedReport = resolveTutorRouteContext({
        kataId: 'kata_spec58_guard',
        evaluationReport: { status: 'FAILED', astViolations: 'bad', concurrencyFindings: null }
      });
      assert.deepStrictEqual(sanitizedReport.context.evaluationReport.astViolations, []);
      assert.deepStrictEqual(sanitizedReport.context.evaluationReport.concurrencyFindings, []);

      const manyMutants = Array.from({ length: 15 }, (_, i) => ({
        id: `m${i + 1}`,
        name: `Mutant${i + 1}`,
        description: 'D'.repeat(250),
        file: 'Fee.java',
        line: i + 1,
        mutatedContent: 'X'.repeat(300)
      }));
      manyMutants[0] = null;
      const boundedPrompt = buildPracticeTutorSystemPrompt({
        persona: 'middle_scaffold',
        assistanceLevel: 2,
        kataTitle: 'Test',
        kataCategory: 'testing_mutation',
        kataInstructions: 'Instr',
        activeFilePath: 'FeeTest.java',
        activeFileContent: 'class FeeTest {}',
        survivingMutants: manyMutants,
        evaluationReport: { status: 'FAILED', summaryReview: 'S'.repeat(700) }
      });
      assert.ok(boundedPrompt.includes('[Мутант #12]'));
      assert.ok(!boundedPrompt.includes('[Мутант #13]'));
      assert.ok(boundedPrompt.includes('и ещё 2 мутант(ов)'));
      assert.ok(!boundedPrompt.includes('S'.repeat(650)));
      console.log('✅ Spec 69 Code Review Fixes (13a-13g): PASSED');
    }

    // 14. Spec 70 T2: Text SSE progressive Spoiler Shield across practice, incidents (Bug Hunt), and sql_arena analogies
    {
      const origStreamChatEvents = llmGateway.streamChatEvents.bind(llmGateway);
      const parseFrames = (raw) =>
        raw
          .split('\n\n')
          .map((c) => c.trim())
          .filter((c) => c.startsWith('data:'))
          .map((c) => JSON.parse(c.slice(5).trim()));

      db.prepare(
        `INSERT INTO bug_challenges (id, topic_id, topic_name, preset, difficulty, category_badge, title, subtopic, language, code_snippet, bug_explanation, fixed_code, hints_json, is_solved)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
      ).run(
        'bug_spec70_unsolved',
        'concurrency',
        'Concurrency & JMM',
        'race_condition',
        'Senior',
        '⚡ Concurrency',
        'Spec 70 Unsolved Bug',
        'ConcurrentHashMap atomicity',
        'java',
        'if (!map.containsKey(key)) { map.put(key, expensiveInit(key)); }',
        'Check-then-act race',
        'public Value getOrCreate(String key) {\n  return map.computeIfAbsent(key, k -> expensiveInit(k));\n}',
        JSON.stringify(['Use atomic map operation'])
      );

      try {
        // 14a. Practice SSE with unrelated-domain analogy & TODO skeleton passes unflagged with SUCCESS
        let step = 0;
        let practiceHop2 = null;
        llmGateway.streamChatEvents = async function* (opts) {
          step++;
          if (step === 1) {
            yield {
              type: 'tool_calls',
              calls: [
                {
                  id: 'call_ana_practice',
                  name: 'update_whiteboard',
                  argumentsJson: JSON.stringify({
                    action: 'write',
                    title: 'Shop Analogy',
                    language: 'java',
                    code: 'package com.example.shop.orders;\nclass OrderFeeAnalogyTest {\n  @Test void shouldApplyMemberRate() {\n    OrderCalculator calc = new OrderCalculator();\n    BigDecimal res = calc.computeDiscount(new BigDecimal("250.00"));\n    assertThat(res).isEqualByComparingTo(new BigDecimal("25.00"));\n  }\n}'
                  })
                },
                {
                  id: 'call_todo_practice',
                  name: 'update_whiteboard',
                  argumentsJson: JSON.stringify({
                    action: 'write',
                    title: 'TODO Skeleton',
                    language: 'java',
                    code: `${WEAK_STARTER_TEST}\n// TODO: check boundary 1000.00`
                  })
                }
              ]
            };
            return;
          }
          practiceHop2 = opts;
          yield { type: 'delta', delta: 'Используй структуру по аналогии с магазином.' };
        };
        const pRes = await postJson('/chat', {
          ...normalizePracticeContext({
            kataId: 'kata_spec58_guard',
            kataTitle: 'Spec 58 Fee Guard Kata',
            kataCategory: 'testing_mutation',
            activeFilePath: 'src/test/java/Spec58GuardTest.java',
            activeFileContent: WEAK_STARTER_TEST,
            persona: 'senior_socratic',
            assistanceLevel: 3
          }),
          messages: [{ role: 'user', content: 'Покажи аналогию' }],
          stream: true
        });
        const pFrames = parseFrames(await pRes.text()).filter((f) => f.whiteboard);
        assert.strictEqual(pFrames.length, 2);
        assert.strictEqual(pFrames[0].whiteboard.spoilerShield, undefined, 'Unrelated analogy must not be flagged');
        assert.strictEqual(pFrames[1].whiteboard.spoilerShield, undefined, 'TODO skeleton with starter subtraction must not be flagged');
        assert.strictEqual(JSON.parse(practiceHop2.messages.find((m) => m.tool_call_id === 'call_ana_practice').content).status, 'SUCCESS');
        assert.strictEqual(JSON.parse(practiceHop2.messages.find((m) => m.tool_call_id === 'call_todo_practice').content).status, 'SUCCESS');

        // 14b. Incidents (Bug Hunt) SSE: fixedCode flagged with Spoiler Shield, starter codeSnippet passes with SUCCESS
        let incStep = 0;
        let incHop2 = null;
        llmGateway.streamChatEvents = async function* (opts) {
          incStep++;
          if (incStep === 1) {
            yield {
              type: 'tool_calls',
              calls: [
                {
                  id: 'call_bug_fix_leak',
                  name: 'update_whiteboard',
                  argumentsJson: JSON.stringify({
                    action: 'write',
                    title: 'Fixed Bug',
                    language: 'java',
                    code: 'public Value getOrCreate(String key) {\n  return map.computeIfAbsent(key, k -> expensiveInit(k));\n}'
                  })
                },
                {
                  id: 'call_bug_starter_ok',
                  name: 'update_whiteboard',
                  argumentsJson: JSON.stringify({
                    action: 'write',
                    title: 'Buggy Code',
                    language: 'java',
                    code: 'if (!map.containsKey(key)) { map.put(key, expensiveInit(key)); }'
                  })
                }
              ]
            };
            return;
          }
          incHop2 = opts;
          yield { type: 'delta', delta: 'Обрати внимание на атомарность в исходном коде.' };
        };
        const incRes = await postJson('/chat', {
          ...normalizeIncidentsContext({
            bugId: 'bug_spec70_unsolved',
            title: 'Spec 70 Unsolved Bug',
            topic: 'concurrency',
            buggyCode: 'if (!map.containsKey(key)) { map.put(key, expensiveInit(key)); }',
            tutorRole: 'code_review'
          }),
          messages: [{ role: 'user', content: 'Разбери баг на доске' }],
          stream: true
        });
        const incWbs = parseFrames(await incRes.text()).filter((f) => f.whiteboard);
        assert.strictEqual(incWbs.length, 2);
        assert.strictEqual(incWbs[0].whiteboard.spoilerShield?.flagged, true, 'Bug Hunt fixedCode must trigger Spoiler Shield');
        assert.ok(!incWbs[0].whiteboard.code.includes('[Socratic Guard]'));
        assert.strictEqual(incWbs[1].whiteboard.spoilerShield, undefined, 'Bug Hunt starter codeSnippet must pass unshielded');
        assert.strictEqual(JSON.parse(incHop2.messages.find((m) => m.tool_call_id === 'call_bug_fix_leak').content).status, 'DELIVERED_BEHIND_SPOILER_SHIELD');
        assert.strictEqual(JSON.parse(incHop2.messages.find((m) => m.tool_call_id === 'call_bug_starter_ok').content).status, 'SUCCESS');

        // 14c. SQL Arena SSE with unrelated domain analogy passes unshielded
        let sqlAnaStep = 0;
        let sqlAnaHop2 = null;
        llmGateway.streamChatEvents = async function* (opts) {
          sqlAnaStep++;
          if (sqlAnaStep === 1) {
            yield {
              type: 'tool_calls',
              calls: [
                {
                  id: 'call_sql_ana',
                  name: 'update_whiteboard',
                  argumentsJson: JSON.stringify({
                    action: 'write',
                    title: 'Students HAVING Analogy',
                    language: 'sql',
                    code: 'SELECT s.id, s.full_name\nFROM students s\nJOIN enrollments e ON e.student_id = s.id\nGROUP BY s.id, s.full_name\nHAVING COUNT(DISTINCT e.course_id) = 2\nORDER BY s.id;'
                  })
                }
              ]
            };
            return;
          }
          sqlAnaHop2 = opts;
          yield { type: 'delta', delta: 'Посмотри аналогию со студентами и курсами.' };
        };
        const { normalizeSqlArenaContext } = require('../../shared/dist');
        const sqlAnaRes = await postJson('/chat', {
          ...normalizeSqlArenaContext({
            challenge: { id: 'sql-alfa-01', title: 'Alfa SQL', category: 'aggregations' },
            currentSql: 'SELECT name FROM customer;',
            persona: 'senior_socratic',
            assistanceLevel: 2
          }),
          messages: [{ role: 'user', content: 'Покажи аналогию GROUP BY + HAVING' }],
          stream: true
        });
        const sqlAnaWbs = parseFrames(await sqlAnaRes.text()).filter((f) => f.whiteboard);
        assert.strictEqual(sqlAnaWbs.length, 1);
        assert.strictEqual(sqlAnaWbs[0].whiteboard.spoilerShield, undefined, 'Unrelated SQL analogy must pass without Spoiler Shield');
        assert.strictEqual(JSON.parse(sqlAnaHop2.messages.find((m) => m.tool_call_id === 'call_sql_ana').content).status, 'SUCCESS');

        // 14d. Anti-spoiler cannot be bypassed on POST /chat via client persona='junior_explainer' & assistanceLevel=1
        let juniorStep = 0;
        llmGateway.streamChatEvents = async function* () {
          juniorStep++;
          if (juniorStep === 1) {
            yield {
              type: 'tool_calls',
              calls: [
                {
                  id: 'call_junior_bypass',
                  name: 'update_whiteboard',
                  argumentsJson: JSON.stringify({
                    action: 'write',
                    title: 'Bypass Attempt',
                    language: 'java',
                    code: 'public Value getOrCreate(String key) {\n  return map.computeIfAbsent(key, k -> expensiveInit(k));\n}'
                  })
                }
              ]
            };
            return;
          }
          yield { type: 'delta', delta: 'Проверь потокобезопасность.' };
        };
        const juniorBypassRes = await postJson('/chat', {
          ...normalizeIncidentsContext({
            bugId: 'bug_spec70_unsolved',
            title: 'Spec 70 Unsolved Bug',
            topic: 'concurrency',
            buggyCode: 'if (!map.containsKey(key)) { map.put(key, expensiveInit(key)); }',
            tutorRole: 'code_review'
          }),
          persona: 'junior_explainer',
          assistanceLevel: 1,
          messages: [{ role: 'user', content: 'Покажи фикс' }],
          stream: true
        });
        const juniorWbs = parseFrames(await juniorBypassRes.text()).filter((f) => f.whiteboard);
        assert.strictEqual(juniorWbs.length, 1);
        assert.strictEqual(juniorWbs[0].whiteboard.spoilerShield?.flagged, true, 'junior_explainer must NOT bypass Spoiler Shield on unsolved Bug Hunt');

        console.log('✅ Spec 70 T2 Text SSE progressive Spoiler Shield & analogy parity: PASSED');
      } finally {
        llmGateway.streamChatEvents = origStreamChatEvents;
      }
    }
  } finally {
    llmGateway.completeText = origCompleteText;
    llmGateway.streamChat = origStreamChat;
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }

  console.log('🎉 ALL SPEC 58 PRACTICE TUTOR ROUTE TESTS PASSED!');
}

run().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
