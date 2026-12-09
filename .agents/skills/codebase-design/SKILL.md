---
name: codebase-design
description: Design deep modules with rich behavior behind minimal interfaces at clean seams. Use when defining module shapes, finding deepening opportunities, or setting test seams. Do NOT use for surface styling or simple config edits.
---

# Codebase Design

Design **deep modules**: rich domain behavior, state validation, and orchestration packed behind a simple, minimal interface, placed at a clean seam, testable through that interface.

The aim is **leverage** for callers, **locality** for maintainers, and **testability** for everyone.

## 1. Core Vocabulary

Use these terms consistently:
- **Module**: Anything with an interface and an implementation (function, class, package, or vertical slice).
- **Interface**: Everything a caller must know to use the module correctly (type signatures, ordering constraints, invariants, error modes, and performance profile).
- **Implementation**: The internal code body of a module.
- **Depth**: Leverage at the interface. A module is **deep** when a large amount of behavior sits behind a small interface; **shallow** when the interface is nearly as complex as the implementation.
- **Seam** *(Michael Feathers)*: The public boundary where you can alter or observe behavior without editing inside the module; the location where an interface lives.
- **Adapter**: A concrete component that satisfies an interface at a seam (describes role, not substance).
- **Leverage**: What callers get from depth: more capability per unit of interface learned.
- **Locality**: What maintainers get from depth: changes, bugs, and invariants concentrate in one place rather than spreading across callers.

## 2. Deep vs. Shallow Modules

```text
Deep Module (Target)             Shallow Module (Avoid)
┌─────────────────────┐          ┌─────────────────────────────────┐
│   Small Interface   │          │       Large Interface           │  ← Many methods, leaky params
├─────────────────────┤          ├─────────────────────────────────┤
│                     │          │  Thin Implementation            │  ← Pass-through glue
│  Deep Implementation│          └─────────────────────────────────┘
│  (Hidden complexity)│
└─────────────────────┘
```

When evaluating an interface, ask:
- Can I reduce the number of public methods?
- Can I simplify parameters and hide intermediate state?
- Can I pull internal coordination into the module to create leverage?

## 3. Principles of Depth & The Deletion Test

- **Depth is in the interface, not the implementation**: A deep module can be internally composed of small collaborators, but they must not leak into the public interface.
- **The Deletion Test**: Imagine deleting the module. If complexity vanishes, it was a shallow pass-through. If complexity reappears scattered across $N$ callers, the module was earning its keep.
- **CRITICAL UI Exception to the Deletion Test**: In UI code, conditional rendering branches (`if (isOpen)`), wrapper elements, and ARIA attribute passthroughs constitute **observable user and accessibility behavior**. Deleting them alters what the user or screen reader experiences, rather than relocating structural complexity. **Never delete UI branches as "shallow pass-throughs."**
- **Hotspot Scoping (YAGNI)**: Deepen modules only on paths with high commit churn (`git log --oneline` hotspots). Deepening cold legacy code that nobody touches rarely pays back its refactoring cost.
- **The Interface is the Test Surface**: Callers and tests cross the same seam. If a test wants to reach past the interface to mock internal helpers, the module boundary is misplaced.
- **One adapter = hypothetical seam. Two adapters = real seam.** Do not introduce abstract seams unless multiple implementations actually exist.

## 4. Designing for Testability

1. **Accept dependencies, don't instantiate them internally**: Inject external service adapters at composition roots.
2. **Return results, don't mutate global state**: Prefer pure calculations within domain entities; isolate I/O to ports.
3. **Minimize surface area**: Fewer public methods = fewer tests needed; simpler parameters = faster test setup.

## 5. Reference Guides

- Consult [`DEEPENING.md`](DEEPENING.md) for dependency categories and seam discipline.
- Consult [`DESIGN-IT-TWICE.md`](DESIGN-IT-TWICE.md) to explore alternative interface shapes using parallel subagents.
