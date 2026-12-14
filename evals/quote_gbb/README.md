# Quote GBB eval fixtures

Kabir writes golden Good/Better/Best answers against a **made-up** shop price book (plan D13). No partner/customer data.

Runner (`npm run eval -- quote_gbb`) comes with F3; until then keep cases as JSON stubs:

```json
{
  "id": "furnace-capacitor",
  "input": { "title": "…", "priceBook": [], "context": "…" },
  "golden": { "good": [], "better": [], "best": [] }
}
```

Hard checks (plan §4 #4): every priced line maps to a real `priceBookItemId`; book prices unchanged; tier totals strictly increasing.
