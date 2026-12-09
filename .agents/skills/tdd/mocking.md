# Mocking Policy: Zero Internal Mocks & Real-Wire Seams

## 1. The Zero Internal Mock Policy

**Mocks are strictly banned for internal codebase collaborators.**

### NEVER Mock:
- Domain entities, aggregates, and value objects (`Order`, `User`, `Money`).
- Internal domain calculators, validators, and policy services.
- Internal repository interfaces when running integration tests at an API seam.
- Anything you control inside the repository boundary.

**The Shallow Seam Failure**: Extracting a 15-line generic repository interface and mocking it in unit tests results in tautological testing—asserting only what the mock was configured to return while SQL queries, column types, transaction rollbacks, and database constraints remain 100% untested.

---

## 2. Permitted External Boundary Stubs

You may stub ONLY external, third-party systems outside the organization's control:

| Boundary | Permitted Testing Approach | Prohibited Anti-Pattern |
| :--- | :--- | :--- |
| **Relational Database** | **Real-Wire Ephemeral Database**: PostgreSQL 16+ via Testcontainers (with reuse) or PGlite / SQLite WAL mode. | Mocking SQL drivers or repository methods (`mockRepo.save(...)`). |
| **Message Broker (Kafka / RabbitMQ)** | Real-Wire Broker Testcontainer or embedded in-memory broker. | Stubbing message emitters with `jest.fn()` or `MagicMock`. |
| **Third-Party Payment API (Stripe, etc.)** | Wire-level contract stubs (WireMock, MSW, Prism) asserting exact HTTP request bodies. | In-memory object mocking bypassing serialization. |
| **System Clock / Time** | Explicit clock abstraction or test clock freezing (`time_machine`, `freezegun`). | Hardcoded `sleep()` statements. |

---

## 3. Sociable Unit Tests

Unit tests should be **sociable**:
- Instantiate the deep module's public entrypoint.
- Let all internal domain objects execute as real production code.
- Assert on observable outcomes (return values, emitted domain events, or persisted state).
