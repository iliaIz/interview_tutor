# Spec 80: Sandbox Build Freshness, Local Daemon Lifecycle & Local Verification

> **Status:** Accepted — owner-approved 2026-12-23 (infrastructure chore, outside Wave 20 product scope)
> **Governing invariants:** `AGENTS.md` §0 (host-aware execution), §8 (file hygiene), §10 (functional registry)
> **Companion specs:** [Spec 77](77_COMPACT_MUTANT_REPRESENTATION_V2.md) (T23 non-goals explicitly exclude runtime/Docker/heap changes), [Spec 79](79_WAVE_B_KATAS_AND_IN_PLACE_UPGRADES.md) (T43 decision record)
> **Domain classification:** Developer infrastructure — local JVM sandbox build artifacts, resident daemon lifecycle, local verification runner. No production container, heap, timeout, catalog, or API contract changes.

---

## 1. Problem & Verified As-Is

Local verification on a workstation was unreliable and slow for root-cause reasons, not merely because tests are long.

### 1.1 Stale sandbox classes (`backend/bin`)

- `backend/src/scripts/buildSandbox.js` compiles directly into `backend/bin` without cleaning it. Classes from deleted or renamed sources remain forever; there is no freshness metadata.
- `backend/src/services/sandbox/JvmDaemonClient.ts` `ensureCompiled()` (lines 20–57) checks only `existsSync(CompilerService.class)`. It never compares Java sources with compiled classes, so an existing `bin` is never rebuilt when sources change.
- Evidence: on 2026-12-23 local `backend/bin` classes were dated `2026-12-10 16:25:55`, while Java runner sources had been modified. The JVM therefore executed old bytecode.

### 1.2 Unversioned, unreachable resident daemon

- `ResidentSandboxDaemon.java` accepts only a port argument and serves `CompilerService.execute` JSON; it has no identity/version endpoint.
- `JvmDaemonClient.ensureDaemonRunning()` treats any TCP listener on the port as the valid daemon. A JVM keeps loaded classes for its lifetime (no hot reload), so an old daemon silently serves old bytecode even after `bin` is rebuilt.
- Local daemon is spawned `detached: true` + `child.unref()` and is never stopped. Tests document this explicitly (`backend/tests/capture_mutation_baselines.js` line 239: “intentionally left running”).
- `daemonPort` / `daemonHost` are static fields initialized at module import, so runtime/test port changes require a fresh process and parallel JVM test workers cannot safely share the default port `8099`.

### 1.3 Consequence

- False PASS / false FAIL locally; manual “kill java, rebuild, retry” is a symptom patch.
- Remote CI is mostly unaffected (fresh runner, `build:sandbox` before mutation tests, at most one daemon per job), but local iteration costs 5–6 minutes per remote cycle.
- T23 and future mutation tasks need trustworthy fast local feedback before the mandatory remote gate.

---

## 2. Goals

1. Deterministic artifact freshness contract for `backend/bin`, enforced by both the builder and the client.
2. Safe local resident-daemon lifecycle: identity handshake, owned PID file, restart on build mismatch, no killing of foreign processes, explicit stop.
3. Cross-platform local verification profiles mirroring `ai-verify.yml` backend steps, with compact failure summaries and daemon cleanup.
4. Record the host-aware execution policy (workstation vs VPS) and CI batching process so decisions are not lost in chat.

---

## 3. Non-Goals

- No changes to production Dockerfiles, `docker-compose.prod.yml`, container heap flags (`-Xmx128m`), test timeout (`2500 ms`), or the remote container daemon contract.
- No changes to `CompilerService` execution semantics, mutation representation (Spec 77), grading, catalog, or kata data.
- No new build system (Gradle/Maven/Make); `javac` + Node remain.
- No mocking of the daemon or sandbox in verifier acceptance tests; real-wire only.
- Local verification never replaces the GitHub Actions `ai-verify.yml` final gate.

---

## 4. Contract A — Sandbox Build Freshness (T44, #337)

### 4.1 Clean, atomic build (`buildSandbox.js`)

- Compile all `.java` files under `backend/src/services/sandbox/runner` into a staging directory (sibling of `bin`), never directly into the live `bin`.
- On `javac` success: replace `bin` atomically (rename old → backup, staging → `bin`, delete backup) so no stale `.class` from removed sources survives.
- On `javac` failure: remove staging, leave the previous `bin` untouched, exit non-zero.
- Do not leave `sources.txt` or staging directories in the final `bin`.

### 4.2 Build manifest (`backend/bin/sandbox-build.json`)

Schema (`schemaVersion: 1`):

```json
{
  "schemaVersion": 1,
  "algorithm": "sha256-paths-contents-v1",
  "buildId": "<64 lowercase hex>",
  "sourceCount": 0,
  "javacVersion": "<first line of javac -version>",
  "builtAt": "<ISO-8601>"
}
```

- `buildId` is deterministic: SHA-256 over `javacVersion`, `algorithm`, and the sorted list of runner `.java` files as `<posix-relative-path>\0<sha256(utf8 content)>\n`. `builtAt` is informational and never part of `buildId`.
- Hashing/manifest logic lives in exactly one module shared by the builder and `JvmDaemonClient` (no second walker/hash implementation). The ticket picks the module shape; `buildSandbox.js` may stay a thin CLI over it.

### 4.3 Client freshness gate (`JvmDaemonClient.ensureCompiled`)

- Determine source root and `bin` path as today for local host; compute the current `buildId` with the shared module.
- Fresh iff `bin/sandbox-build.json` is valid, `manifest.buildId === computeBuildId()`, and `CompilerService.class` exists.
- Stale or missing manifest => perform a clean build (invoke the shared builder/CLI). Cache the successful check per process.
- A failed rebuild must surface as an explicit error; local execution must never silently continue on a stale or missing `bin`.

---

## 5. Contract B — Local Daemon Identity & Lifecycle (T44, #337)

### 5.1 Additive daemon protocol

- `ResidentSandboxDaemon` accepts optional arguments (existing `[port]` invocation remains valid): build id and PID-file path (via args or environment). It writes the PID file after binding and removes it on clean shutdown.
- New control operation `{ "operation": "daemonInfo" }` returns `{ "ok": true, "buildId": "...", "pid": ..., "port": ... }` without compiling anything. All existing operations are unchanged.
- When started without a build id, `daemonInfo.buildId` is `null` (legacy daemon signal).

### 5.2 Client identity & ownership rules (local host only)

- Resolve host/port from `process.env` at call time (not static import-time constants). Default `127.0.0.1:8099`.
- PID file path is deterministic per port, e.g. `os.tmpdir()/interview-sandbox-daemon-<port>.json`, storing `{ pid, port, buildId, startedAt }`. Local spawn passes `--pid-file`; daemon writes it.
- Reuse an existing local daemon only if `daemonInfo.buildId` equals the manifest `buildId` from Contract A.
- If the listener reports a different/legacy build id and the deterministic PID file exists and matches a live process for that port, stop that owned daemon (graceful terminate with bounded wait, then force-kill), remove the PID file, spawn a fresh daemon with the current build id, and wait for readiness.
- If the port is occupied by a listener without a matching owned PID file, never kill it and never execute against it: fail closed with an actionable diagnostic naming host, port, and the unknown-listener condition.
- Provide an explicit `JvmDaemonClient.stopLocalDaemon()` (used by verifier/test harness teardown). Teardown stops only the owned process recorded in the PID file.
- Remote host (`SANDBOX_DAEMON_HOST` not localhost): keep existing wait-only behavior; never spawn or kill processes; no protocol break required.

### 5.3 File hygiene

- `JvmDaemonClient.ts` is already 268 lines. Extract build-freshness and daemon-lifecycle responsibilities into new ≤350-line modules; keep modified files ≤400 lines (target ≤350). No parallel second socket client.

---

## 6. Contract C — Local Verifier (T45, #338)

- Cross-platform Node script `backend/src/scripts/verifyLocal.js` (no bash/PowerShell-specific syntax) plus backend npm aliases:
  - `verify:local` — alias for the default profile (`full` or documented default);
  - `verify:mutation:local`, `verify:voice:local`, `verify:catalog:local` — named profiles.
- Requires existing `node_modules`; never runs `npm ci` or installs browsers.
- Profiles mirror `ai-verify.yml` in order:
  - `voice`: prompts, `test:vad:unit`, `test:vad:pacer`, `test:vad:fault-injection`, `test:vad:loopback`, six `test:telemetry:*` scripts, `test:vad:canary`.
  - `mutation`: shared build, backend build, `verify-hygiene`, `build:sandbox`, `test:practice:mutation-golden`, `test:practice:authoring-gates`, `test:practice:mutation-representation`, `test:practice:mutation-baselines`, `test:practice:jfr-pinning`, the nine sandbox/mutation integration `node tests/...` commands from `ai-verify.yml` lines 135–143, `test:practice:mutation-challenges`, `test:practice:ast-verifier`, `test:practice:scanner`.
  - `catalog`: shared build, backend build, `verify-hygiene`, `verify:spike-gates`, `test:companies`, `test:practice:task-codes`, `test:practice:mutation-challenges`.
  - `full`: every backend step of `ai-verify.yml` in workflow order; frontend steps only when `--with-frontend` is passed and frontend dependencies are present (otherwise print an explicit skipped note).
- Build phase: shared build (`npm --prefix shared run build`), backend build, `build:sandbox` using Contract A. `--skip-build` reuses existing artifacts; freshness is still validated before JVM steps.
- Execution: sequential by default; collect step durations and failures, print a compact summary, exit non-zero if any step fails (stop immediately on build/hygiene failure). Parallel JVM workers only when explicitly requested and each uses a distinct `SANDBOX_DAEMON_PORT`; no shared-port parallelism.
- Cleanup: `finally` stops every local daemon started/owned by the run via `stopLocalDaemon()`; reports lingering PID files if any.
- Acceptance tests must cover: profile-to-command mapping matches `ai-verify.yml`, failure propagation, build freshness rejection, daemon cleanup, and a real mutation profile smoke run on a fresh build.

---

## 7. Process Decisions (recorded, not silently applied)

1. **Host-aware execution (`AGENTS.md` §0):** `vps` profile (`/usr/local/sbin/blocked-tool` exists OR RAM < 4 GB) stays strict remote-only. `workstation` profile allows local builds/tests/Docker with resource discipline (2–3 heavy jobs, isolated `SANDBOX_DAEMON_PORT`, stop stray daemons). `INTERVIEW_TUTOR_HOST_PROFILE` overrides. Final gate is always remote `ai-verify.yml`.
2. **Per-ticket commits, batched remote CI:** each ticket lands atomic conventional commits and passes local targeted verification first; remote `ai-verify.yml` dispatches once per coherent batch of locally green tickets. Registry append and issue closure happen only after that remote run is green. Docs-only commits do not dispatch `workflow_dispatch` CI.
3. **T43 decision gates confirmed by owner 2026-12-23** (recorded in `docs/roadmap/wave_20_testing_arena_research_intake/README.md`): production heap/timeout unchanged until a separate approved post-spike ADR; Refactor-Resilience scoring stays observe-only; Wave B eligibility follows per-bundle evidence (#12 deferred on S2b FAIL; PASS bundles need a separate `/to-tickets` pass); legacy-42 `semantic_v2` migration is deferred to a separate final phase.

---

## 8. Acceptance Criteria

- `buildSandbox.js` clean build removes orphan `.class` files; manifest `buildId` changes when any runner source changes and is stable across rebuilds of identical sources; failed compilation preserves the previous `bin` and exits non-zero.
- `JvmDaemonClient` rebuilds stale `bin`; replaces an owned daemon with mismatched build id; refuses to touch/kill an unknown listener; honors dynamic `SANDBOX_DAEMON_PORT`; stops owned daemon on request.
- All existing sandbox/mutation tests pass through the new lifecycle with no manual kill/cleanup step.
- `verify:mutation:local` runs from a clean checkout state (deps installed) to green using Contract A/B, stops daemons, and prints a compact summary; profile command mapping test matches `.github/workflows/ai-verify.yml`.
- File hygiene script passes; new JS/TS files ≤350 lines, modified JS/TS files ≤400 lines.
- Functional registry `docs/architecture/functional_registry/11_testing_and_mutation_arena.md` gets append-only entries with hypotheses, evidence (including local + remote CI runs), rationale, and invariants.
