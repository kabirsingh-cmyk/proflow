-- Remove God-console flags that nothing in the app reads.
-- Live flags remain the AI ones (ai_price_book_draft, ai_invoice_reply_triage).
delete from public.feature_flags
where organization_id is null
  and key in ('portal', 'payments_mock');
