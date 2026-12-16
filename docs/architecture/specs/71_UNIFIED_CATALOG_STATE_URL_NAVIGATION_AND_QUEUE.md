# Spec 71: Unified Catalog State, URL/History Navigation & In-IDE Task Queue

> **Governing Glossary:** `Unified Arena IDE Shell`, `ArenaNavigator`, `Truth-in-Telemetry Invariant` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADRs:** [ADR 0003](../../adr/0003-omnipresent-ai-copilot-and-company-track-enrichment.md), [ADR 0004](../../adr/0004-voice-dialogue-fast-handoff-and-cross-arena-copilot.md)  
> **Companion Specs:** [Spec 12](12_COMPANY_PREP_STUDIO_DEEPENING_AND_ARENA_NAVIGATOR.md), [Spec 44](44_COMPANY_READINESS_AND_NAVIGATION_SEAM.md), [Spec 60](60_PRACTICE_WORKSPACE_UX_REMEDIATION.md), [Spec 64](64_DURABLE_MULTI_TENANT_DRAFT_AUTOSAVE.md)  
> **Domain Classification:** `Isolated-Multi-Tenant` (`useAuthStore` `userId` scoped) · `Frontend Navigation & State Seam` · Zero Backend Schema Changes (`<= 350L` new / `<= 400L` modified)

---

## 1. Intent & Workload Envelope

Eliminate systemic loss of filters, subsections, archetypes, selection, and scroll position across **all Knowledge Base (`theory`) and Engineering Arena (`practice`, `system_design`, `incidents`, `triage`, `companies`, `hr_screening`, `academy`)** catalog-to-workspace transitions, while removing unnecessary catalog round-trips via sequential in-IDE queue navigation:

1. **Root-Cause Decoupling of Catalog View-State & SWR Cache:**
   - Move ephemeral filter, search, collapsed-section, selection, and scroll-anchor state out of unmounted view hooks (`usePracticeCatalogFilter`, `useTopicCatalog`, `QuestionExplorer`, `useScenarioCatalogFilters`, `BugHuntCatalog`, `IncidentTriageCatalog`, `CompanyPrepStudio`, `AcademyStudio`) into a tenant-scoped store + `sessionStorage` seam.
   - Replace destructive unmount-refetch spinners with **Stale-While-Revalidate (SWR)** catalog caching so returning to any catalog renders on frame `0` (`0ms` layout collapse) and silently revalidates progress/statuses in the background.
   - Fix the latent `usePracticeCatalogFilter.ts` bug where `selectedId` in `fetchChallenges` dependencies wipes `challenges` (`[]`) and re-fetches `/api/practice/challenges` on every card click.
2. **Canonical URL Query Sync & Browser History (`pushState` / `replaceState` / `popstate`):**
   - Synchronize active studio tab, catalog filters, selected preview item, and active workspace/entity ID with `URLSearchParams` (upgrading the partial `?level=&scenario=` pattern in `useScenarioCatalogFilters.ts` into a platform-wide codec).
   - Enable native **Browser Back / Forward** navigation (`popstate`) between Catalog ↔ IDE / Study / Quiz / Arena without leaving the SPA.
3. **Hybrid Anchor-Based Scroll Restoration & Neighbor Fallback:**
   - Capture `{ entityId, fallbackNextId, fallbackPrevId, listScrollTop, windowScrollY }` before opening an item or switching tabs.
   - Prevent "teleport-to-top" when a solved task disappears from an active status filter (`in_progress` / `not_started`): automatically select `fallbackNextId` (or `fallbackPrevId`) instead of jumping to `filtered[0]`.
4. **In-IDE Sequential Queue & Missing Filter Exposure:**
   - Expose `activeQueueIds` (ordered IDs of the active filtered slice) inside `PracticeArenaHeader` (`← Предыдущая` / `Следующая →` + compact slice popover) and `PracticeEvaluationModal` (**«Следующая задача →»** CTA after pass), eliminating 90% of catalog round-trips.
   - Expose the already-implemented `'not_started'` (`Не начатые`) filter button in `PracticeCatalogHeader.tsx`.

- **Operating Envelope:** Frame-0 cached catalog render on return (`0` spinner flash when cache warm); `<= 1` `history.pushState` per view/entity transition (`replaceState` for filter tweaks); tenant `sessionStorage` capped at `<= 64 KiB` per `userId` and purged on `registerTenantResetListener`.

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation phase is **strictly forbidden** from modifying:
1. CSS `display: none` / hidden-DOM keep-alive hacks for unmounted catalogs (causes stale status DOM, keyboard listener leaks, and Framer Motion overhead; catalogs MUST unmount cleanly and restore via store + SWR + scroll anchor).
2. Backend SQLite DDL, REST API schemas, or evaluation gate logic (`ChallengeEvaluationPipeline`, `PGlite`, `CompilerService`).
3. Gemini Live audio DSP, Web Audio Worklets, `LiveVoiceEngine`, or IntelliJ loopback bridges (`:41789` / `:41790`).
4. `AGENTS.md` Rule 0 (no local `tsc`/`npm run build`/`docker build`/full-disk scans) and Rule 8 (`<= 350L` new, `<= 400L` modified).

---

## 3. Pre-Agreed Verification Seams

| Seam | Target Modules | Verification Suite & Contracts |
| :--- | :--- | :--- |
| **S1: URL Codec, History Barrier & Tenant Storage** | `catalogNavigationCodec.ts`, `catalogViewStorage.ts`, `urlNavigationSync.ts`, `useCatalogScrollAnchor.ts` | `frontend/tests/catalogNavigationAndScroll.test.ts` (real `URLSearchParams`, fake `HistoryPort` / `Storage`, asserts `replaceState` vs `pushState`, `popstate` re-entry guard, tenant isolation, neighbor fallback) |
| **S2: Practice SWR Cache, Neighbor Fallback & In-IDE Queue** | `practiceSlice.ts`, `practiceCatalogSlice.ts`, `usePracticeCatalogFilter.ts`, `PracticeCatalogHeader.tsx`, `PracticeArenaHeader.tsx`, `PracticeEvaluationModal.tsx` | `frontend/tests/practiceCatalogQueue.test.ts` (asserts `selectedId` change triggers `0` refetches, SWR instant return, `not_started` disappearance focuses `fallbackNextId`, `Spring Transactions` category preserved, queue `next`/`prev` bounds) |
| **S3: Knowledge Base & Cross-Arena Parity** | `App.tsx`, `useAppStore.ts`, `arenaNavigator.ts`, `useTopicCatalog.ts`, `QuestionExplorer.tsx`, `useScenarioCatalogFilters.ts`, `BugHuntCatalog.tsx`, `IncidentTriageCatalog.tsx`, `CompanyPrepStudio.tsx`, `useCompanyTheoryDeck.ts`, `AcademyStudio.tsx`, `HrScreeningArena.tsx` | `frontend/tests/crossArenaUrlSync.test.ts` + `npm --prefix frontend run verify-hygiene` + `npm --prefix frontend run build` (`remote-verify`) |

---

## 4. Formal URL, History & State Contracts

### 4.1. Canonical URL Query Schema (`catalogNavigationCodec.ts`)
All non-default navigation parameters map deterministically to URL query keys (defaults like `'all'`, `''`, or `'topics'` are omitted to keep URLs concise):

| Studio Tab (`tab`) | View / Workspace Keys | Catalog Filter & Selection Keys |
| :--- | :--- | :--- |
| **`practice`** | `task` (challenge id/slug), `tx` (Transaction Lab scenario id) | `cat` (`selectedCategory`), `arch` (`selectedArchetype`), `status` (`all \| completed \| in_progress \| not_started`), `q`, `sel` |
| **`theory`** | `view` (`topics \| questions \| study \| quiz`), `topic` (`selectedTopicId`) | `domain` (`selectedDomain`), `mode` (`domains \| grid`), `status` (`all \| completed \| uncompleted`), `q` |
| **`system_design`** | `scenario` (canonical id) | `level` (`L3 \| L4 \| L5_L7`), `cat` (`selectedCategory`), `q`, `sel` |
| **`incidents`** | `bugTopic` (`topicId`) | `cat` (`selectedCategory`), `q` |
| **`triage`** | `incident` (incident id/slug) | `level` (`L0 \| L1 \| L2`), `sev` (`selectedSeverity`), `q` |
| **`companies`** | `company` (`selectedCompanyProfileId`), `sub` (`activeCompanySubTab`), `sql` (`targetSqlChallengeId`) | `cfilter` (`CompanyChallengesTab` filter), `mod` (`selectedModule`), `status` (`mastered \| unmastered`), `q`, `sel` |
| **`academy` / `roadmaps`** | `course` (`activeAcademyCourseId`), `step` (`activeAcademyStepNumber`) | `track` (`career \| domain`), `filter` (`StepFilterType`), `q` |
| **`hr_screening`** | `hrTab`, `hrQ` (`activeQuestion.id`), `hrMode` | — |

### 4.2. History Transition Contract (`urlNavigationSync.ts`)
- **Filter/Search/Accordion/Preview Changes (`replaceState`):** Mutating filters, search input (debounced `250ms`), collapsed grade/domain flags, or preview `selectedId` updates the URL via `history.replaceState` without appending browser history entries.
- **Navigational Transitions (`pushState`):** Changing `currentStudioTab`, drilling down in Knowledge Base (`topics` → `questions` → `study`/`quiz`), or entering/exiting an Arena workspace (`openPracticeChallenge`, `closePracticeChallenge`, `openTransactionLab`, `closeTransactionLab`, `openSystemDesign*`, `openTriageIncident`, `openTopicBugHunt`, `activeCompanySubTab = 'sql_arena'`) commits a `history.pushState` entry.
- **Loop-Free `popstate` Hydration:** A single `UrlNavigationCoordinator` subscribes to `window` `popstate`, wraps state restoration in an `isHydratingFromHistory` guard so reactive URL sync never re-pushes during Back/Forward traversal, and resolves unknown/deep-linked entity IDs via existing `ArenaWorkspaceCoordinator` (`openPracticeChallengeById`, `openSystemDesignById`, etc.).
- **Non-Catalog Entry Isolation:** Launching a task from `AcademyStudio` or `CompanyPrepStudio` (`ArenaWorkspaceCoordinator.launch`) preserves the user's previously saved `practice` catalog filter context in `catalogViewState` (never overwriting it with `'all'`).

### 4.3. Catalog View-State, SWR Cache & Scroll Anchor (`catalogNavigationSlice`)
```typescript
export interface ScrollAnchorSnapshot {
  entityId: string | null;
  fallbackNextId: string | null;
  fallbackPrevId: string | null;
  listScrollTop: number;
  windowScrollY: number;
  capturedAt: number;
}

export interface CatalogSliceState<TFilters> {
  filters: TFilters;
  collapsedSections: Record<string, boolean>;
  selectedId: string | null;
  scrollAnchor: ScrollAnchorSnapshot | null;
}

export interface PracticeCatalogQueueState {
  activeQueueIds: string[];      // Ordered filtered IDs snapshot on IDE entry
  activeQueueLabel: string;      // Human label e.g. "Testing & Mutation • Mockito 5"
}
```
- **SWR Cache Policy:** Catalog arrays (`practice`, `theory:topics`, `system_design`, `triage`, `incidents`) live in store memory (`items`, `fetchedAt`) scoped to the active `userId`. Returning to a catalog renders cached items immediately without `loading = true` spinner; background revalidation merges updated statuses silently without resetting `scrollTop` or `selectedId`.
- **Optimistic Status Sync:** Passing or resetting a task (`useEvaluationPipeline`, `PracticeCatalog.handleResetDraft`, `TransactionLabArena`, `SqlArena`, `IncidentTriageStudio`) patches the cached item status/score immediately so returning to the catalog reflects the new badge on frame `0`.
- **Two-Stage Scroll Restoration (`useCatalogScrollAnchor`):**
  1. Before opening an item, capture `listContainerRef.current?.scrollTop ?? 0`, `window.scrollY`, `selectedId`, and `[fallbackNextId, fallbackPrevId]` from the current filtered array.
  2. On catalog mount when `items.length > 0`, schedule `requestAnimationFrame`:
     - If `entityId` remains in `filteredItems`: restore `listScrollTop` and `windowScrollY` (clamped to `scrollHeight - clientHeight`), then ensure the card (`data-catalog-item-id={id}`) is visible if layout height shifted.
     - If `entityId` was filtered out (e.g., solved under `not_started` / `in_progress`): promote `fallbackNextId ?? fallbackPrevId ?? filteredItems[0]?.id` to `selectedId` and call `scrollIntoView({ block: 'nearest' })`.
  3. On `App.tsx` exit from IDE (`!isUnifiedArenaIdeActive`), do NOT force `window.scrollTo(0, 0)` when a pending `scrollAnchor` exists for the active catalog.

### 4.4. In-IDE Sequential Queue (`PracticeArenaHeader` & `PracticeEvaluationModal`)
- When entering a coding challenge from `PracticeCatalog`, store `activeQueueIds = filteredChallenges.map(c => c.id)` and `activeQueueLabel`.
- `PracticeArenaHeader` renders compact `←` / `→` buttons (`index + 1 / activeQueueIds.length`) + quick-jump popover over `activeQueueIds` using existing `openPracticeChallengeById` (flushing autosave per Spec 64 before switching).
- `PracticeEvaluationModal` renders **«Следующая задача →»** (showing next task title when `isPassed && nextQueueId !== null`).

---

## 5. Storage & Zero-Downtime Migration Contract (`Client Tenant Storage`)

- **Backend SQLite:** Zero DDL changes.
- **Tenant-Scoped Session Persistence (`catalogViewStorage.ts`):**
  - Key: `interview_tutor.catalog_view.v1:${userId}` in `sessionStorage` (survives `F5` reload within tab, stays isolated per browser tab and per tenant `userId`, and cleared via `registerTenantResetListener`).
  - Stores compact per-catalog `CatalogSliceState` (`filters`, `collapsedSections`, `selectedId`, `scrollAnchor`) bounded to `<= 64 KiB` (never stores full challenge payloads or file contents).
  - Precedence on cold start / `F5`: **Explicit URL query params > `sessionStorage` per-user snapshot > default `'all'`**.

---

## 6. Hoare-Logic Behavioral Contracts (`{P} C {Q}`)

1. **Zero-Reset Round-Trip Across All Catalogs:**  
   `{ P: user sets filters F = (cat, arch, status, q), collapses section G, scrolls to offset S, opens entity E }`  
   `C: complete/inspect E -> click 'Каталог' OR browser Back (popstate)`  
   `{ Q: catalog renders cached items on frame 0 (no spinner) ∧ filters === F ∧ collapsed === G ∧ E remains selected at scroll ~S }`
2. **Filtered-Out Solved Item Neighbor Continuity:**  
   `{ P: statusFilter ∈ {'not_started', 'in_progress'} ∧ ordered filtered list is [..., E_{k-1}, E_k, E_{k+1}, ...] }`  
   `C: user solves E_k (status becomes COMPLETED) -> returns to catalog`  
   `{ Q: E_k is omitted from filtered list ∧ selectedId === E_{k+1}.id (never teleports to index 0) ∧ list scrolls to E_{k+1} }`
3. **Browser History Determinism:**  
   `{ P: user tweaks 4 filters (replaceState), opens task A (pushState), switches via In-IDE Next to task B (pushState) }`  
   `C: user clicks Browser Back twice`  
   `{ Q: Back #1 returns to task A ∧ Back #2 returns to catalog with all 4 filters intact (not exited from SPA) }`
4. **Zero Click-Induced Refetch in Practice:**  
   `{ P: PracticeCatalog loaded with N challenges }`  
   `C: user clicks 5 different cards or presses ArrowDown 5 times`  
   `{ Q: network requests to /api/practice/challenges === 0 ∧ challenges array reference never resets to [] }`
5. **Cross-Tenant Isolation:**  
   `{ P: User A saves Practice filters & scrollAnchor in sessionStorage }`  
   `C: User A logs out and User B logs in`  
   `{ Q: User A's catalog snapshot is inaccessible to User B ∧ User B starts cleanly with own snapshot or defaults }`
