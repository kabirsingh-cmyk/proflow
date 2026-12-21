-- invoices.pdf_path is unused. Invoice PDFs are not stored on the row,
-- no app code or database function reads or writes the column, and every
-- current invoice has a null value.
alter table public.invoices drop column if exists pdf_path;
