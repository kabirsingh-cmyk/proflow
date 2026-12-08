-- Optional barcode on catalog items for USB-wedge / camera → SKU search.
-- Vertical-agnostic; demo HVAC barcodes backfilled by SKU.

alter table public.inventory_items
  add column if not exists barcode text not null default '';

create index if not exists inventory_items_org_barcode_idx
  on public.inventory_items (organization_id, barcode)
  where barcode <> '';

comment on column public.inventory_items.barcode is
  'Optional scan code (UPC/EAN/Code128/QR payload). Exact match via findItemByCode; empty is fine.';

-- Backfill known demo catalog rows (Edwards HVAC / any org with these SKUs).
update public.inventory_items set barcode = 'BC-HVAC-TH-WIFI' where sku = 'HVAC-TH-WIFI' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-HVAC-TH-STD' where sku = 'HVAC-TH-STD' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-HVAC-FLT-16' where sku = 'HVAC-FLT-16' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-HVAC-FLT-20' where sku = 'HVAC-FLT-20' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-HVAC-CNT-40' where sku = 'HVAC-CNT-40' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-HVAC-CAP-45' where sku = 'HVAC-CAP-45' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-PLB-PVC-90' where sku = 'PLB-PVC-90' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-PLB-BV-34' where sku = 'PLB-BV-34' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-PLB-PEX-C' where sku = 'PLB-PEX-C' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-ELE-WN-R' where sku = 'ELE-WN-R' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-ELE-RM-STUB' where sku = 'ELE-RM-STUB' and coalesce(barcode, '') = '';
update public.inventory_items set barcode = 'BC-GEN-SIL-W' where sku = 'GEN-SIL-W' and coalesce(barcode, '') = '';
