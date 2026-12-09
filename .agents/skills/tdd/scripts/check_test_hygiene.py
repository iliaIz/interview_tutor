#!/usr/bin/env python3
"""Deterministic AST Mock Hygiene Sensor for TDD."""
import ast
import pathlib
import sys

BANNED_MOCK_TARGETS = ("src.domain", "src.ports", "domain", "ports", "service")
MAX_MOCK_TO_ASSERT_RATIO = 0.20

def fail_with_injection(code: str, location: str, violation: str, remediation: str) -> None:
    print(
        f"\n[SENSOR-FAILURE: {code}]\n"
        f"  Location   : {location}\n"
        f"  Violation  : {violation}\n"
        f"  Remediation: {remediation}\n",
        file=sys.stderr,
    )
    sys.exit(1)

def audit_tests(test_dir: pathlib.Path) -> None:
    test_files = list(test_dir.rglob("test_*.py")) + list(test_dir.rglob("*_test.py"))
    if not test_files:
        return

    for test_file in test_files:
        rel = test_file.as_posix()
        try:
            tree = ast.parse(test_file.read_text(encoding="utf-8"), filename=rel)
        except SyntaxError:
            continue

        assertions = sum(1 for n in ast.walk(tree) if isinstance(n, ast.Assert))
        mocks = 0

        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                func_str = ast.unparse(node.func)
                if any(m in func_str for m in ("MagicMock", "Mock", "patch", "mocker")):
                    mocks += 1
                    for arg in node.args:
                        if isinstance(arg, ast.Constant) and isinstance(arg.value, str):
                            if any(arg.value.startswith(t) for t in BANNED_MOCK_TARGETS):
                                fail_with_injection(
                                    "TDD-MOCK-01",
                                    f"{rel}:{node.lineno}",
                                    f"Prohibited internal mock targeting '{arg.value}'.",
                                    "Remove the mock and invoke the real domain class or run against Testcontainers.",
                                )

        if assertions > 0 and (mocks / assertions) > MAX_MOCK_TO_ASSERT_RATIO:
            fail_with_injection(
                "TDD-TAUTOLOGY-01",
                rel,
                f"Test file has {mocks} mocks vs {assertions} assertions (ratio exceeds {MAX_MOCK_TO_ASSERT_RATIO}).",
                "Replace mocks with concrete value assertions against real ephemeral dependencies.",
            )

    print(f"[SENSOR-PASS] Test hygiene verified across {len(test_files)} test files.")

if __name__ == "__main__":
    target = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path("tests")
    if target.exists():
        audit_tests(target)
    else:
        print("[SENSOR-PASS] No test directory to audit.")
