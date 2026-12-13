-- The portal "Pay" button was a mock: it called this function, which marked
-- the invoice paid with no money moving and no payment row. Real payments
-- are now recorded by the office (record_invoice_payment) or come from
-- QuickBooks, so a customer must not be able to mark their own invoice paid.
drop function if exists public.portal_record_invoice_payment(text, text);
