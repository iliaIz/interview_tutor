# GLOSSARY.md & GLOSSARY-MAP.md Format Specification

## 1. `GLOSSARY.md` Entry Format

Every entry in `GLOSSARY.md` must follow this structure:

```markdown
### Order
A durable request from a Customer to purchase one or more Catalog Items.

- **Avoid**: Purchase, transaction, basket
- **Durable Owner**: `ordering-service` (persisted in `orders` table)
- **Invariants**: Must contain at least one line item; total amount must be non-negative; transitions from PENDING to CONFIRMED only after inventory reservation.
```

### Invariant Rules for Glossary Entries:
1. **Purity**: Zero SQL column types (`VARCHAR(255)`), zero JSON keys (`order_id`), zero framework annotations.
2. **Avoid List**: Comma-separated list of overloaded synonyms or legacy terms banned in this context.
3. **Durable Owner**: The specific bounded context or microservice that owns the persistent state for this entity.
4. **Invariants**: Core domain business rules that must hold across all state transitions.

---

## 2. `GLOSSARY-MAP.md` Format (Multi-Context Repositories)

When a repository contains multiple bounded contexts or services, maintain root `GLOSSARY-MAP.md` as an index table:

```markdown
# Glossary Map

| Bounded Context | Glossary Path | Classification | Durable Aggregates Owned | Integration Pattern |
| :--- | :--- | :--- | :--- | :--- |
| **Ordering** | `./src/ordering/GLOSSARY.md` | Core Domain | `Order`, `OrderItem` | Upstream to Fulfillment (Published Language: `OrderPlaced` event) |
| **Billing** | `./src/billing/GLOSSARY.md` | Supporting | `Invoice`, `Payment` | Customer/Supplier with Ordering; ACL over Stripe Gateway |
| **Fulfillment** | `./src/fulfillment/GLOSSARY.md` | Core Domain | `Shipment`, `PickList` | Conformist to Warehouse ERP |

### Integration Patterns:
- **Published Language (PL)**: Shared, versioned event schemas or Protobuf contracts.
- **Customer/Supplier (U/D)**: Upstream service evolves contracts while accommodating downstream needs.
- **Conformist (CF)**: Downstream service adopts upstream model directly without translation.
- **Anti-Corruption Layer (ACL)**: Dedicated translation adapter isolating internal domain from external types.
```
