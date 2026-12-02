# [Spec 63 T3][Tracer-Bullet] Backend Cross-Modality Parity: SSE `update_whiteboard` Tool, SQL Guard & Live `sql_pair`

**Classification:** `Tracer-Bullet` (LlmGateway Tool Streaming + Text/Voice SQL Copilot Parity)  
**Parent Spec:** `docs/architecture/specs/63_SQL_ARENA_WORKBENCH_COPILOT_AND_DB_EXPLORER.md` (#231)  
**Blocked By:** `T1`  
**Blocks:** `T4`

## What to Build
1. **SSE Streaming `update_whiteboard` Tool Support (`backend/src/services/LlmGatewayClient.ts`, `backend/src/routes/practiceTutor.ts`, `practiceTutorStreaming.ts`):**
   - Add `streamChatWithEvents` to `LlmGatewayClient` supporting OpenAI-compatible `tools` & `tool_choice: 'auto'`, accumulating `delta.tool_calls` across chunks (preserving monkey-patched `llmGateway.streamChat` test compatibility!).
   - In `POST /api/practice-tutor/chat`, register `update_whiteboard` tool for whiteboard-capable arenas (`sql_arena`, `practice`, `incidents`, `system_design`). When model emits `update_whiteboard`, validate arguments, run `TreeEditDistanceGuard` anti-spoiler check on `code` if unsolved & Socratic, emit SSE `{ whiteboard: payload }` frame, and perform 1 continuation round if model stopped on `tool_calls` without text reply.
   - Update `frontend/src/store/tutorTransport.ts` (`onWhiteboard` callback) & `usePracticeTutorStore.ts` to hydrate `useAppStore.getState().setWhiteboardState(payload)` automatically on SSE `whiteboard` frames.
2. **SQL Ground-Truth Anti-Spoiler & Rich SQL Prompt (`backend/src/routes/practiceTutor.ts`, `backend/src/prompts/tutor/polymorphicPromptBuilder.ts`):**
   - Hydrate `sql_challenges.json` server-side when `arena === 'sql_arena'` (feeding `[challenge.expectedQuery]` into `targetSolutions` when unsolved for `TreeEditDistanceGuard` across `/chat`, `/hint`, `/rule-grounding`).
   - Enrich `buildSqlArenaTutorPrompt` with column mismatch, order mismatch, table row snapshots, `selectedCodeSnippet`, `cursorLine`, and `activeWhiteboardSnippet` awareness + explicit directive to use `update_whiteboard` (`sql` or `mermaid`) for diagrams/explainers without leaking full solution.
3. **Live Voice `sql_pair` Engine (`backend/src/utils/challengeDomain.ts`, `LivePromptComposer.ts`, `liveSqlPairPrompt.ts`, `liveTurn0GreetingResolver.ts`, `LiveWorkspaceStore.ts`, `liveToolDeclarations.ts`):**
   - Add `sql_pair` tutorMode: resolve `sql-*` challenges from `sql_challenges.json` into virtual workspace files (`schema.sql`, `seed.sql`, `query.sql`, `execution_result.md`) so `read_file` works in Live Voice, compose SQL-specific voice prompt (zero `JAVA21_PLATFORM_INVARIANTS` / `Solution.java` leaks!), and emit SQL-calibrated Turn 0 greeting.

## Pre-Agreed Verification Seam & Command
- `node backend/tests/test_practice_tutor_routes.js` (including SSE `update_whiteboard` tool-call emission + SQL anti-spoiler guard)
- `node backend/tests/test_polymorphic_prompt_builder.js`
- `npm --prefix backend run test:prompts`
- `npx tsx frontend/tests/tutorTransportStore.test.ts`

## Explicit Non-Goals
- Do NOT modify `AudioWorklet`, `NativeLiveVoiceEngine`, or `LiveDeadAirGuard`.
