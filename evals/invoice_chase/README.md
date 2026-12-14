# Invoice chase (#14.1) eval fixtures

Kabir writes golden reminder drafts against **synthetic** overdue invoices (plan D13). No partner/customer data.

Runner (`npm run eval -- invoice_chase`) comes with F3; until then keep cases as JSON stubs:

```json
{
  "id": "14d-firm",
  "input": {
    "daysOverdue": 14,
    "stage": 14,
    "balanceCents": 48500,
    "invoiceNumber": "INV-1042",
    "customerFirstName": "Alex"
  },
  "golden": {
    "tone": "firm",
    "mustInclude": ["INV-1042", "485.00"]
  }
}
```

Hard checks: dollar amounts and invoice number appear unchanged; no HTML; tone matches stage band (friendly ≤7, firm ~14, final ≥30). Ranking fixtures separately assert `chasePriorityScore` order.
