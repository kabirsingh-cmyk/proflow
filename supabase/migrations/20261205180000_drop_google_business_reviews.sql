-- Remove Google Business Profile reviews tables (product surface retired).

drop policy if exists google_reviews_write on public.google_reviews;
drop policy if exists google_reviews_select on public.google_reviews;
drop policy if exists google_business_connections_write on public.google_business_connections;
drop policy if exists google_business_connections_select on public.google_business_connections;

drop table if exists public.google_reviews;
drop table if exists public.google_business_connections;
