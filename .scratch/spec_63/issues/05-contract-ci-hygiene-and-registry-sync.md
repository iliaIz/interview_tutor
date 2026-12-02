# [Spec 63 T5][Contract] Final Regression Matrix, Hygiene Audit, Functional Registry & Cloud CI Parity

**Classification:** `Contract` (System-Wide Verification & SSOT Documentation)  
**Parent Spec:** `docs/architecture/specs/63_SQL_ARENA_WORKBENCH_COPILOT_AND_DB_EXPLORER.md` (#231)  
**Blocked By:** `T4`  
**Blocks:** None

## What to Build
1. Run full verification suites across `shared`, `backend`, and `frontend` (`test:companies`, `test:tutor:normalizers`, `test:prompts`, `test:practice:resilience`, `test:audio-contracts`, `sqlArenaWorkbench.test.ts`).
2. Enforce `AGENTS.md` Rule 8 via `npm --prefix frontend run verify-hygiene` (`<= 350L` new files, `<= 400L` modified files).
3. Update `docs/architecture/functional_registry/10_company_prep_and_sql_arena.md` and `GLOSSARY.md` (if new domain terms introduced) with exact architectural rationale, invariants, and empirical test findings.
4. Push `feat/spec-63-sql-arena-workbench` and trigger cloud GitHub Actions `ai-verify.yml` (`gh workflow run ai-verify.yml --ref feat/spec-63-sql-arena-workbench`), confirming all CI jobs pass.

## Pre-Agreed Verification Seam & Command
- `gh workflow run ai-verify.yml --ref feat/spec-63-sql-arena-workbench` + `gh run watch`
- `npm --prefix frontend run verify-hygiene`
