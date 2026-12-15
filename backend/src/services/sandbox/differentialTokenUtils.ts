/**
 * differentialTokenUtils.ts
 * Pure tokenization, baseline subtraction, oracle-chain detection, and domain-binding
 * helpers for TreeEditDistanceGuard (Spec 70 T1 / #270).
 * Cognitive bounding limit: <= 200 lines (Rule 8).
 */

export const JAVA_KEYWORDS = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const',
  'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float',
  'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native',
  'new', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'strictfp',
  'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try', 'void',
  'volatile', 'while', 'record', 'var', 'yield', 'sealed', 'permits'
]);

export const SQL_KEYWORDS = new Set([
  'select', 'from', 'where', 'join', 'inner', 'left', 'right', 'full', 'outer', 'cross', 'on',
  'group', 'by', 'having', 'order', 'asc', 'desc', 'limit', 'offset', 'with', 'as', 'distinct',
  'exists', 'not', 'in', 'and', 'or', 'is', 'null', 'true', 'false', 'case', 'when', 'then',
  'else', 'end', 'over', 'partition', 'dense_rank', 'rank', 'row_number', 'sum', 'avg', 'count',
  'min', 'max', 'coalesce', 'nullif', 'filter', 'interval', 'round', 'numeric', 'union', 'intersect',
  'except', 'for', 'update', 'skip', 'locked', 'distinct_from', 'cast', 'varchar', 'int', 'boolean',
  'timestamp', 'date', 'text', 'table', 'create', 'insert', 'into', 'values'
]);

export const TESTING_AND_FRAMEWORK_KEYWORDS = new Set([
  'assertThat', 'assertThatThrownBy', 'assertThatCode', 'assertThatNoException', 'assertEquals',
  'assertNotEquals', 'assertTrue', 'assertFalse', 'assertNull', 'assertNotNull', 'assertThrows',
  'assertDoesNotThrow', 'assertAll', 'isEqualTo', 'isNotEqualTo', 'isTrue', 'isFalse', 'isNull',
  'isNotNull', 'isZero', 'isPositive', 'isNegative', 'isGreaterThan', 'isGreaterThanOrEqualTo',
  'isLessThan', 'isLessThanOrEqualTo', 'isBetween', 'isCloseTo', 'isEqualByComparingTo',
  'isInstanceOf', 'hasMessage', 'hasMessageContaining', 'contains', 'containsExactly',
  'containsExactlyInAnyOrder', 'hasSize', 'isEmpty', 'isNotEmpty', 'doesNotThrowAnyException',
  'Test', 'DisplayName', 'BeforeEach', 'AfterEach', 'BeforeAll', 'AfterAll', 'Nested',
  'ParameterizedTest', 'CsvSource', 'ValueSource', 'MethodSource', 'NullSource', 'EmptySource',
  'TestFactory', 'DynamicTest', 'dynamicTest', 'ExtendWith', 'RegisterExtension',
  'BeforeEachCallback', 'AfterEachCallback', 'ExtensionContext', 'mock', 'spy', 'mockStatic',
  'MockedStatic', 'when', 'thenReturn', 'thenThrow', 'thenAnswer', 'doNothing', 'doThrow',
  'doReturn', 'doAnswer', 'verify', 'verifyNoMoreInteractions', 'verifyNoInteractions', 'inOrder',
  'InOrder', 'times', 'never', 'atLeast', 'atLeastOnce', 'any', 'anyString', 'anyInt', 'anyLong',
  'eq', 'ArgumentCaptor', 'forClass', 'capture', 'getValue', 'getAllValues', 'MockitoExtension',
  'Mock', 'InjectMocks', 'Spy', 'Captor', 'await', 'atMost', 'pollInterval', 'pollDelay', 'untilAsserted',
  'until', 'Duration', 'ofMillis', 'ofSeconds', 'CountDownLatch', 'countDown', 'ExecutorService',
  'Executors', 'newVirtualThreadPerTaskExecutor', 'Future', 'CompletableFuture', 'AtomicInteger',
  'AtomicLong', 'AtomicBoolean', 'AtomicReference', 'ReentrantLock', 'TimeUnit', 'Thread',
  'InterruptedException', 'JavaClasses', 'ClassFileImporter', 'importPackages', 'AnalyzeClasses',
  'ArchTest', 'ArchRule', 'ArchCondition', 'ConditionEvents', 'SimpleConditionEvent', 'JavaMethod',
  'JavaClass', 'layeredArchitecture', 'consideringAllDependencies', 'layer', 'definedBy',
  'whereLayer', 'mayNotBeAccessedByAnyLayer', 'mayOnlyBeAccessedByLayers', 'noClasses', 'classes',
  'methods', 'fields', 'that', 'resideInAPackage', 'areAnnotatedWith', 'or', 'should', 'bePublic',
  'beFreeOfCycles', 'dependOnClassesThat', 'because', 'slices', 'SlicesRuleDefinition',
  'matching', 'check', 'asCollection', 'tryGetAnnotationOfType', 'violated', 'Override',
  'SuppressWarnings', 'BigDecimal', 'RoundingMode', 'ZERO', 'ONE', 'TEN', 'Clock', 'Instant',
  'LocalDate', 'LocalDateTime', 'ZoneId', 'ZoneOffset', 'UUID', 'List', 'Set', 'Map',
  'ConcurrentHashMap', 'HashMap', 'ArrayList', 'Optional', 'Stream', 'Collectors',
  'computeIfAbsent', 'putIfAbsent', 'getOrDefault', 'String', 'Integer', 'Long', 'Boolean',
  'Object', 'Exception', 'RuntimeException', 'IllegalArgumentException', 'IllegalStateException',
  'Throwable', 'System', 'Math', 'Arrays', 'Collections', 'MockMvc', 'WebMvcTest', 'Autowired',
  'MockBean', 'perform', 'andExpect', 'status', 'jsonPath', 'content', 'MediaType',
  'APPLICATION_JSON', 'ObjectMapper', 'JsonMapper', 'writeValueAsString', 'readValue', 'get',
  'post', 'put', 'delete', 'isOk', 'isCreated', 'isBadRequest', 'isNotFound', 'isConflict',
  'isUnprocessableEntity', 'org', 'junit', 'jupiter', 'api', 'assertj', 'core', 'mockito',
  'tngtech', 'archunit', 'springframework', 'jackson', 'java', 'util', 'math', 'time',
  'concurrent', 'atomic', 'library', 'dependencies', 'lang', 'syntax', 'importer', 'domain',
  'Architectures', 'Assertions', 'Mockito', 'Awaitility', 'SpringBootTest', 'Transactional'
]);

const GENERIC_STOPWORDS = new Set([
  'test', 'setup', 'teardown', 'result', 'actual', 'expected', 'value', 'values', 'data',
  'item', 'items', 'list', 'map', 'set', 'name', 'id', 'key', 'count', 'index', 'size',
  'flag', 'valid', 'invalid', 'error', 'message', 'msg', 'service', 'client', 'helper',
  'manager', 'handler', 'controller', 'repository', 'impl', 'run', 'execute', 'apply',
  'calc', 'res', 'ok', 'tmp', 'val', 'arg', 'args', 'captor', 'web', 'persistence', 'application', 'model'
]);

const RAW_TOKEN_REGEX =
  /[a-zA-Z_$][a-zA-Z0-9_$]*|"[^"]*"|'[^']*'|==|!=|<>|<=|>=|&&|\|\||->|::|\+\+|--|\+=|-=|\*=|\/=|[{}\[\](),;.<>=!+\-*\/%&|^~?:]|\d+/g;
const ORACLE_TOKEN_REGEX =
  /^(assert|isEqual|isTrue|isFalse|isNull|isNotNull|isZero|isPositive|isNegative|isGreater|isLess|isBetween|isCloseTo|isEqualByComparingTo|isInstanceOf|hasMessage|hasSize|contains|verify|inOrder|when|thenReturn|thenThrow|doThrow|doReturn|doNothing|capture|await|until|layeredArchitecture|noClasses|classes|methods|fields|slices|beFreeOfCycles|check|should|andExpect|jsonPath|status|expect|throws|CsvSource|ValueSource|MethodSource|SELECT|WITH|JOIN|WHERE|GROUP|HAVING|OVER|DENSE_RANK|ROW_NUMBER|RANK|EXISTS|NOT)/i;

export function stripComments(code: string): string {
  if (!code) return '';
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, ' ')
    .replace(/--.*$/gm, ' ');
}

export function extractRawTokens(code: string): string[] {
  const noComments = stripComments(code);
  return noComments.match(RAW_TOKEN_REGEX) || [];
}

export function normalizeRawTokens(rawTokens: string[]): string[] {
  const normalized: string[] = [];
  for (const tok of rawTokens) {
    const lower = tok.toLowerCase();
    if (JAVA_KEYWORDS.has(tok) || TESTING_AND_FRAMEWORK_KEYWORDS.has(tok)) normalized.push(tok);
    else if (SQL_KEYWORDS.has(lower)) normalized.push(lower);
    else if (tok.startsWith('"') || tok.startsWith("'") || /^\d+$/.test(tok)) normalized.push('$LIT');
    else if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(tok)) normalized.push('$ID');
    else normalized.push(tok);
  }
  return normalized;
}

export function subtractStarterBaseline(code: string, starterSources: string[]): string[] {
  if (!starterSources || starterSources.length === 0) return extractRawTokens(code);
  const starterCounts = new Map<string, number>();
  for (const starter of starterSources) {
    if (!starter || !starter.trim()) continue;
    const perFile = new Map<string, number>();
    for (const line of stripComments(starter).split(/\r?\n/)) {
      const sig = extractRawTokens(line).join(' ');
      if (sig) perFile.set(sig, (perFile.get(sig) ?? 0) + 1);
    }
    for (const [sig, count] of perFile.entries()) {
      if (count > (starterCounts.get(sig) ?? 0)) starterCounts.set(sig, count);
    }
  }
  const remainingTokens: string[] = [];
  const budget = new Map(starterCounts);
  for (const line of stripComments(code).split(/\r?\n/)) {
    const lineTokens = extractRawTokens(line);
    if (lineTokens.length === 0) continue;
    const sig = lineTokens.join(' ');
    const avail = budget.get(sig) ?? 0;
    if (avail > 0) budget.set(sig, avail - 1);
    else remainingTokens.push(...lineTokens);
  }
  return remainingTokens;
}

export function hasOracleChain(deltaRawTokens: string[]): boolean {
  if (deltaRawTokens.some((tok) => ORACLE_TOKEN_REGEX.test(tok))) return true;
  const csvLiterals = deltaRawTokens.filter((tok) => (tok.startsWith('"') || tok.startsWith("'")) && tok.includes(','));
  return csvLiterals.length >= 3;
}

export function hasActionableSolutionDelta(deltaRawTokens: string[], targetDeltaRawTokens: string[]): boolean {
  if (deltaRawTokens.length < 8) return false;
  if (hasOracleChain(targetDeltaRawTokens)) return hasOracleChain(deltaRawTokens);
  const hasExecutableFix = deltaRawTokens.some((tok) => tok === 'return' || tok === 'throw' || tok === 'synchronized' || tok === '->' || tok === '=');
  const hasMethodCall = deltaRawTokens.some((tok, idx) => tok === '.' && deltaRawTokens[idx + 2] === '(');
  return hasExecutableFix || hasMethodCall;
}

interface DomainContext { packages: Set<string>; types: Set<string>; identifiers: Set<string>; symbols: Set<string>; }

export function extractDomainContext(code: string): DomainContext {
  const noComments = stripComments(code);
  const packages = new Set<string>();
  const types = new Set<string>();
  const identifiers = new Set<string>();
  const symbols = new Set<string>();
  for (const match of noComments.matchAll(/\bpackage\s+([a-zA-Z_][\w.]*)\s*;/g)) packages.add(match[1]);
  for (const match of noComments.matchAll(/"([a-z]+(?:\.[a-z_][a-zA-Z0-9_]*){2,})[^"\r\n]*"/g)) packages.add(match[1]);
  for (const match of noComments.matchAll(/\b(?:class|interface|record|enum)\s+([A-Z][a-zA-Z0-9_]*)/g)) types.add(match[1]);
  const bodyWithoutImports = noComments.replace(/^\s*(?:package|import)\b[^;]*;/gm, ' ');
  for (const tok of extractRawTokens(bodyWithoutImports)) {
    const lower = tok.toLowerCase();
    if (tok.startsWith('"') || tok.startsWith("'")) {
      const innerLower = tok.slice(1, -1).trim().toLowerCase();
      if (innerLower.length >= 4 && !GENERIC_STOPWORDS.has(innerLower) && !SQL_KEYWORDS.has(innerLower) && !JAVA_KEYWORDS.has(innerLower)) {
        symbols.add(innerLower);
      }
      continue;
    }
    if (JAVA_KEYWORDS.has(tok) || TESTING_AND_FRAMEWORK_KEYWORDS.has(tok) || SQL_KEYWORDS.has(lower) || GENERIC_STOPWORDS.has(lower)) continue;
    if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(tok) && tok.length >= 3) {
      identifiers.add(lower);
      symbols.add(lower);
    }
  }
  return { packages, types, identifiers, symbols };
}

function packagesOverlap(a: Set<string>, b: Set<string>): boolean {
  for (const pa of a) {
    for (const pb of b) {
      if (pa === pb || pa.startsWith(`${pb}.`) || pb.startsWith(`${pa}.`)) return true;
    }
  }
  return false;
}

export function buildStarterSymbolSet(starterSources: string[]): Set<string> {
  const starterSyms = new Set<string>();
  for (const st of starterSources) {
    if (!st || !st.trim()) continue;
    for (const sym of extractDomainContext(st).symbols) starterSyms.add(sym);
  }
  return starterSyms;
}

export function isDomainBoundSnippet(
  rawSnippet: string,
  targetSolution: string,
  starterSourcesOrSyms: string[] | Set<string>,
  precomputedRawCtx?: DomainContext
): boolean {
  const snCtx = precomputedRawCtx ?? extractDomainContext(rawSnippet);
  const tgCtx = extractDomainContext(targetSolution);
  const starterSyms = starterSourcesOrSyms instanceof Set
    ? starterSourcesOrSyms
    : buildStarterSymbolSet(starterSourcesOrSyms);
  const hasSharedNovel = Array.from(snCtx.symbols).some((sym) => tgCtx.symbols.has(sym) && !starterSyms.has(sym));
  const hasSharedIdentifier = Array.from(snCtx.identifiers).some((id) => tgCtx.identifiers.has(id));
  const hasSharedDomain = Array.from(snCtx.symbols).some((sym) => tgCtx.symbols.has(sym));
  const distinctPkg = snCtx.packages.size > 0 && tgCtx.packages.size > 0 && !packagesOverlap(snCtx.packages, tgCtx.packages);
  const distinctType = snCtx.types.size > 0 && tgCtx.types.size > 0 && !Array.from(snCtx.types).some((t) => tgCtx.types.has(t));
  if (distinctPkg && !hasSharedNovel) return false;
  if (snCtx.identifiers.size >= 2 && tgCtx.identifiers.size >= 2 && !hasSharedIdentifier) return false;
  if (snCtx.symbols.size > 0 && tgCtx.symbols.size > 0 && !hasSharedDomain) return false;
  if (distinctType && !hasSharedNovel && !hasSharedDomain) return false;
  return true;
}
