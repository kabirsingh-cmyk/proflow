# Voice wrap-up eval fixtures

Kabir writes golden wrap-ups against a **made-up** shop price book (plan D13). No partner/customer data.

Runner (`npm run eval -- voice_wrapup`) comes with F3; until then keep cases as JSON stubs:

```json
{
  "id": "capacitor-replace",
  "input": {
    "transcript": "Replaced the dual run capacitor on the condenser, tested amps, unit cooling.",
    "priceBook": []
  },
  "golden": {
    "visitNotes": "…",
    "customerReportNotes": "…",
    "chargePriceBookItemIds": []
  }
}
```

Hard checks (plan §4 #1): every priced charge maps to a real `priceBookItemId`; book prices unchanged; unmatched work has no invented amount.
