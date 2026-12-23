# Как добавить новую задачку (kata) в Testing & Mutation Arena

Практический чек-лист для будущих задач (`TST-64+` или следующих волн) в
формате `semantic_v2` / L3. Это не замена контракту: при любом расхождении
побеждают [`AGENTS.md`](../../../AGENTS.md), спецификации `74`–`79` и GitHub
issue. Процесс доставки описан в
[`06_wave_a_execution_playbook.md`](06_wave_a_execution_playbook.md).

## 0. Что прочитать перед началом

1. `AGENTS.md` — §0 (профиль хоста), §7 (MFRDA), §8 (лимит размера файлов,
   запрет параллельных реализаций), §9 (доменные спеки), §10 (functional
   registry).
2. `docs/roadmap/wave_20_testing_arena_research_intake/06_wave_a_execution_playbook.md`.
3. `docs/architecture/specs/78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md`
   — таблица метаданных P3/Wave A и контракт `semantic_v2`.
4. `docs/architecture/specs/74_STARTER_TEST_AUTHORING_MODE.md` — authoring
   gates, `review_repair`, `aiBaselineCalibration`, assertion/refactor probes.
5. `docs/architecture/specs/77_COMPACT_MUTANT_REPRESENTATION_V2.md` — формат
   мутантов и golden gate.
6. Blueprint задачи в `04_portfolio_map_30_katas.md` и
   `digests/05_test_adequacy.md` (мутанты, оракулы, ловушки).
7. `docs/architecture/functional_registry/11_testing_and_mutation_arena.md` и
   `delivery_log.md` — что уже было и почему.
8. Последний реализованный набор: shard `13_l3_wave_a_test_adequacy.json`,
   fixture `kata_test_metamorphic_split_allocator` / `kata_test_boundary_fx_converter`,
   а также builder-скрипты `.scratch/build_tst60.js` / `build_tst61.js`
   (в git не коммитятся, но показывают рабочий шаблон).

## 1. Определить контракт и место в каталоге

- Проверить дедупликацию по **поведенческому юниту и семейству мутантов**, а
  не по названию: новая задача не должна повторять существующий домен/скилл.
- Выбрать `id` (`kata_test_<domain>_<skill>`), `slug`, `taskCode`
  (`TST-NN`), `curriculumOrder` (следующий свободный), `title`,
  `shortDescription`, `category: 'testing_mutation'`, `track: 'testing_mutation'`,
  `badge`, `difficulty: 'Senior'`, `timeLimitMinutes`.
- Выбрать shard: продолжить последний shard или создать новый файл
  `json/mutation_challenges/<NN>_l3_....json`. Shard — JSON-массив, сортируется
  по `curriculumOrder`; в репозитории используется CRLF.
- Зафиксировать метаданные строго по таблице Spec 78:
  - `catalogTier: 'L3'`, `gradingContract: 'semantic_v2'`,
    `requiredMutationScore: 80`;
  - `archetype` (например `test_adequacy_review`);
  - `capabilityTier` (для Wave A — `generic_stub_enhancement`);
  - `starterTestMode: 'review_repair'` (только вместе с `semantic_v2` + `L3`);
  - `assertionProbeRequired` / `refactorResilienceProbe` — **только** если поле
    указано в таблице Spec 78 для конкретной kata;
  - `oracleDimensions` — если нужно сузить применимые измерения (см. §2).
- Если задача новая по смыслу — сначала завести/обновить GitHub issue с
  контрактом (id, метаданные, мутанты, оракулы, DoD). Не начинать массовое
  написание без issue.

## 2. Спроектировать production, мутантов и оракулы

### Production-код

- Чистый Java 21 + JDK (для `generic_stub_enhancement` — только существующие
  Spec 75 stubs; **никаких** новых JAR/Maven/Gradle/зависимостей).
- Файлы ≤ 350 строк, один ответственности; детерминизм: время только через
  `Clock`, деньги — `BigDecimal` с явным scale и `RoundingMode.HALF_EVEN`.
- Домен и баги должны быть реалистичными и проверяемыми без `Thread.sleep`,
  случайности и `System.currentTimeMillis()`.
- Если задача `review_repair`: starter-тест намеренно содержит дефекты
  (тавтологии, проглоченный `try/catch`, широкий `RuntimeException`, ветвление
  вокруг assert), но **проходит baseline** и имеет `aiBaselineCalibration`.

### 5 семантических мутантов

- Ровно 5 мутантов, каждый — компактный patch (или full, если patch не
  выгоднее), `formatVersion: 1`, `riprStage` (`RIPR_1`/`RIPR_2`), `faultClass`,
  `mutatorType`, понятные `name`/`description`.
- Мутации должны быть семантически значимыми (граница, округление, порядок,
  побочный эффект, причина исключения, масштаб), а не синтаксическим шумом.
- Все мутанты должны быть детерминированно убиваемы golden-тестом через
  `AssertionError`; ни один не должен давать crash-килл вместо явного
  assertion-kill.

### Golden-тест

- Ровно 5 явных убийств (`AssertionError`/`AssertionFailedError`/
  `MultipleFailuresError`/`MockitoAssertionError`), 0 crash, 0 stillborn,
  `oracleDiversity = 1.0`, 0 warnings, 0 scanner ERROR, score = 100.
- Каждое AssertJ-утверждение помечать `.as("...")` (иначе
  `ASSERTION_ROULETTE` warning).
- `assertThrows` — только конкретный (не `RuntimeException`/`Exception`/
  `Throwable`), с сообщением, лямбда из одного statement.
- Не использовать `assertThat(true).isTrue()` и подобные тавтологии
  (`CONSTANT_TAUTOLOGY`).
- Нет `try/catch` внутри `@Test` (`UNGUARDED_TRY_CATCH` является ERROR; helper
  methods исключены, но лучше обойтись без них).
- Нет assert внутри `if`/циклов, кроме детерминированных исключений сканера:
  - `@ParameterizedTest` / `@TestFactory`;
  - цикл по статической таблице (`List.of(...)`, `Arrays.asList(...)`,
    `IntStream.range(...)` и т.п.);
  - enhanced-for по коллекции, непосредственно перед которым стоит
    `assertThat(collection).isNotEmpty()` или `.hasSize(...)`.
- Golden должен явно покрывать:
  - значение/состояние (`VALUE_STATE_EQUALITY`);
  - типизированное негативное исключение (`TYPED_NEGATIVE_EXCEPTION`);
  - границу/параметризованный ввод (`BOUNDARY_PARAMETERIZED_INPUT`, например
    литералы `0`/`1`/`-1`, `MIN_VALUE`/`MAX_VALUE` или `@ParameterizedTest`);
  - при необходимости — избирательное взаимодействие
    (`SELECTIVE_NON_STUBBED_INTERACTION`) через Mockito `verify*`.
- `oracleDimensions` в manifest — необязательный override, который **сужает**
  применимые измерения. Каждое объявленное измерение должно быть реально
  применимо по AST production-кода, иначе `ORACLE_DIMENSIONS_INVALID`.
  Для pure-JDK review-задач с workspace-параметрами (ложная применимость
  `SELECTIVE_NON_STUBBED_INTERACTION`) объявлять явно:
  `['VALUE_STATE_EQUALITY', 'TYPED_NEGATIVE_EXCEPTION', 'BOUNDARY_PARAMETERIZED_INPUT']`.

### Starter-тест

- Проходит baseline, 0 stillborn, score < 80, суммарно ≤ 2 явных kills (для
  `review_repair` — обычно 0).
- Для `review_repair` fixture обязан содержать `aiBaselineCalibration`:
  - `files` **побайтово** совпадают с starter-тестом (path + content);
  - `branchCoveragePercent >= 90`;
  - непустой `evidence`;
  - 0 stillborn, ≤ 2 explicit kills;
  - scanner ERROR в starter допустим **только** для файлов калибровки и
    логируется как ожидаемый дефект starter; golden всегда 0 ERROR.
- Starter не должен иметь маркер фикстуры.

### 5 weak-наборов (subsumption suites)

- Ровно 5 weak-наборов, каждый проходит baseline и убивает **только свой**
  целевой мутант (набор убийств строго `{weak_i}`), при этом
  `K(mutant_i) = {golden, weak_i}`.
- Наборы убийств должны образовывать антицепочку: никакое подмножество,
  включая равенство, недопустимо (`KILL_MATRIX_DOMINATED`).
- Каждый weak-набор содержит маркер `// AUTHORING_GATE_FIXTURE_MARKER_74`
  первой строкой; golden/witness/starter в `workspaceFiles` и
  `referenceSolutionFiles` маркера не содержат.
- В fixture `subsumptionSuites[].files[].content` для `golden` =
  `MARKER + \n + goldenContent`.

## 3. Собрать manifest и fixture

Проще всего использовать builder-скрипт по образцу `.scratch/build_tst60.js`
или `build_tst61.js` и helper `.scratch/t30_helpers.js`:

- `writeKata({ shardFile, entry, fixture })` сам перезаписывает shard (CRLF,
  сортировка по `curriculumOrder`, замена по `taskCode`/`id`) и fixture (LF,
  2-space JSON + завершающий перевод строки).
- `buildOneMutant` проверяет уникальность needle, байт-в-байт patch и полный
  unit.
- `assertNoMarker` и `assertLineLimit` ловят утечку маркера и превышение 350
  строк.

Обязательные поля fixture:

- `schemaVersion: 1`, `kataId`, `fixtureId`, `description`;
- `witnessProof`: `sourceFiles` (golden с маркером), `expectedFailureKind:
  'AssertionError'`, `targetMutantIds` (все 5);
- `subsumptionSuites`: `golden` + 5 weak;
- `aiBaselineCalibration` (для `review_repair`);
- `aridNodeReview`: `reviewer`, `reviewedAt` (ISO-дата), `acknowledgedNodes`
  (массив);
- `dedupNote` — чем задача отличается от соседних;
- при необходимости — поля probe (`assertionProbeRequired` и т.д.) строго по
  контракту.

Негативные fixtures в `backend/tests/fixtures/kata_authoring_gates/negative/`
сохраняются и не удаляются.

## 4. Локальная верификация

Профиль хоста: на `workstation` (RAM ≥ 8 ГБ, Java 21, Node, Docker) локальные
сборки и тесты разрешены; на `vps` (1.8 ГБ RAM) — **запрещены**, только
удалённый CI. Определение профиля — `AGENTS.md` §0.

1. Собрать/записать задачу:
   ```powershell
   node .scratch/build_tstNN.js
   ```
2. Быстро проверить kill-matrix на изолированном порту:
   ```powershell
   $env:SANDBOX_DAEMON_PORT='8103'
   node .scratch/debug_kmatrix.js kata_test_<domain>_<skill>
   ```
   Ожидаем: все suites `baseline=true`, golden убивает все 5 мутантов
   `KILLED/EXPLICIT`, каждый weak убивает ровно одного, строки `K(mutant_i)`
   дают `{golden, weak_i}`.
3. Полные гейты из `backend/`:
   ```powershell
   $env:SANDBOX_DAEMON_PORT='8103'
   Set-Location backend
   node tests/verify_kata_authoring_gates.js
   node tests/verify_mutation_golden_gate.js
   ```
   Проверить в логах:
   - authoring: `[pos] <fixture>.json | PASS`, все negative controls PASS,
     итог `N/N fixtures/controls PASSED, 0 failed`;
   - golden: строка `[NN/NN] ✓ kata... | starter X% | golden 100%`, ожидаемые
     starter-дефекты для `review_repair`, `Baseline equivalence ... matched`
     (до отдельной задачи на обновление baseline — 42/42), итог
     `N/N katas PASSED`, `MUTATION_GOLDEN_GATE_JSON` с `failed: []`.
4. При изменении общего каталога/инфраструктуры дополнительно прогнать
   batch-команды из `backend/package.json`:
   ```powershell
   npm --prefix backend run test:practice:mutation-challenges
   npm --prefix backend run test:practice:authoring-gates
   npm --prefix backend run test:practice:starter-integrity
   npm --prefix backend run test:practice:task-codes
   npm --prefix backend run test:practice:mutation-baselines
   npm --prefix backend run test:practice:mutation-representation
   ```
   (на workstation; перед первым запуском при необходимости `npm --prefix
   backend run build`).

## 5. Коммит и пуш

- Один атомарный conventional commit на ticket/задачу:
  `feat(testing): add TST-NN <short> kata (#issue)`.
- В коммит попадают только shard JSON и fixture (и, если нужно, изменения
  платформы отдельным коммитом). **Никогда** не стейджить `.scratch/`,
  `docs/guides/`, `uploads/` и прочий локальный мусор.
- Baseline-снимки (`backend/tests/fixtures/mutation_catalog_baseline.json`,
  `mutation_evaluation_baseline.json`) и legacy-42 не трогать до отдельной
  запланированной задачи (в Wave A это был T39, 42 → 63); legacy остаются
  `legacy_percentage`.
- Issues не закрывать и delivery log/registry не обновлять до зелёного
  удалённого CI.
- Пуш в feature-ветку:
  ```powershell
  git push origin feat/<branch>
  ```

## 6. Удалённый CI (обязательный финальный гейт)

- Батчить 2–3 локально зелёных тикета: все коммиты батча — предки pushed
  HEAD; один dispatch `ai-verify.yml`.
- Dispatch (токен берётся через `git credential fill`, не печатать его):
  ```powershell
  $pair = "protocol=https`nhost=github.com`n`n" | git credential fill
  $token = ($pair -split "`n" | Where-Object { $_ -like 'password=*' }) -replace 'password=',''
  $headers = @{ Authorization = "Bearer $token"; Accept = "application/vnd.github+json"; "User-Agent" = "opencode" }
  Invoke-RestMethod -Method Post `
    -Uri "https://api.github.com/repos/iliaIz/interview_tutor/actions/workflows/403603723/dispatches" `
    -Headers $headers `
    -Body (@{ ref = "feat/<branch>" } | ConvertTo-Json)
  ```
- Опрашивать запуски по ветке:
  `GET .../actions/workflows/403603723/runs?branch=feat/<branch>&per_page=5`,
  дождаться `status=completed`, `conclusion=success`. При падении — открыть
  логи job'а, воспроизвести локально, исправить и повторить; не ослаблять
  гейты и не подгонять пороги.

## 7. После зелёного CI

- Дописать запись в `docs/roadmap/wave_20_testing_arena_research_intake/delivery_log.md`
  (append-only): тикеты, SHA, run ID, закрытые issues, отклонения/решения.
- Если менялся общий код или guard'ы — дописать запись в
  `docs/architecture/functional_registry/11_testing_and_mutation_arena.md`
  (что сделано, гипотезы, почему, failure modes/инварианты; историю не
  удалять).
- Прокомментировать issue с SHA, run ID и кратким evidence, затем закрыть.
- Docs-only коммиты не требуют dispatch CI (но их можно включать в следующий
  батч).
- Отдельная задача на обновление baseline (пример — T39): обновить оба
  снимка `42 → N`, проверить `verify_mutation_baselines.js` и growth gate,
  убедиться, что legacy-42 остались `legacy_percentage`; только после
  зелёного CI закрывать задачу.

## 8. Типовые ошибки и как их читать

| Симптом / сообщение | Причина и действие |
| :--- | :--- |
| `needle not found` / `needle is not unique` | Мутант не совпал с production-текстом; поправить needle или сделать его уникальным. |
| `SyntaxError` в builder на backticks | Двойное экранирование в JS template literal; использовать одиночный `\``. |
| Fixture source не начинается с `MARKER` | Добавить `// AUTHORING_GATE_FIXTURE_MARKER_74\n` первой строкой ко всем witness/weak/golden-в-fixture; в manifest/workspace/starter маркер не попадает. |
| `CALIBRATION_*` / mismatched calibration files | `aiBaselineCalibration.files` должны побайтово совпадать со starter-тестом; coverage ≥ 90; evidence не пуст. |
| `CONSTANT_TAUTOLOGY` | Убрать `assertThat(true).isTrue()` и аналоги; starter-дефект в `review_repair` допустим только как ожидаемый и логируется. |
| `UNGUARDED_TRY_CATCH` | Убрать `try/catch` из `@Test`; исключение проверять через `assertThrows`. |
| `ASSERTION_ROULETTE` | Добавить `.as("...")` к каждому AssertJ assertion (или сообщение в `assertThrows`). |
| `CONDITIONAL_OR_LOOP_GATED_ASSERTION` | Убрать assert из ветвления/цикла или использовать детерминированный цикл по статической таблице / enhanced-for под `assertThat(collection).isNotEmpty()`/`hasSize()`. |
| `KILL_MATRIX_DOMINATED` | Наборы убийств weak-наборов должны быть несравнимы по включению; каждый weak убивает ровно свой мутант. |
| `ORACLE_DIMENSIONS_INVALID` | Объявленное измерение не применимо по AST production-кода; скорректировать список или добавить соответствующий оракул в golden. |
| `AssertJ isEqualTo` для `Number` сравнивает `doubleValue` | Для `BigDecimal` сравнивать значение через `isEqualByComparingTo`, а scale — через `amount().scale()`, либо сравнивать `record Money`/строку. |
| Golden не 100 / warnings | Проверить отсутствие broad `assertThrows`, тавтологий, немаркированных assert, assert в условиях/циклах; проверить `oracleDiversity`. |
| Плавающий результат мутанта | Убрать `HashMap`/`HashSet` итерацию без сортировки, `Random`, `Instant.now()`, `Thread.sleep`; только `Clock.fixed`/`Clock.offset` и детерминированные коллекции. |

## 9. Быстрый чек-лист перед коммитом

- [ ] Issue с контрактом и метаданными по Spec 78.
- [ ] Production ≤ 350 строк, чистый JDK 21, без новых зависимостей, время
      через `Clock`, деньги через `BigDecimal`/`HALF_EVEN`.
- [ ] Ровно 5 семантических мутантов (patch/full, RIPR, faultClass).
- [ ] Golden: 5 explicit kills, 0 crash, 0 stillborn, diversity 1.0,
      0 warnings, 0 scanner ERROR, 100 баллов.
- [ ] Каждый assert помечен `.as(...)`, `assertThrows` типизирован, с
      сообщением и односоставной лямбдой; нет `try/catch` в `@Test`.
- [ ] Starter проходит baseline, < 80, 0 stillborn; для `review_repair` —
      калибровка ≥ 90 и совпадение файлов.
- [ ] 5 weak-наборов — антицепочка, `K(m_i) = {golden, weak_i}`.
- [ ] `aridNodeReview` и `dedupNote` заполнены; маркер только в fixture
      sources; shard — CRLF, fixture — LF JSON 2-space.
- [ ] `verify_kata_authoring_gates.js` и `verify_mutation_golden_gate.js`
      зелёные; при необходимости — batch-команды из §4.
- [ ] Закоммичены только shard + fixture; `.scratch/`, `docs/guides/`,
      `uploads/` не застейджены.
- [ ] После push — dispatch `ai-verify.yml`; только после green — запись в
      delivery log/registry и закрытие issue.
