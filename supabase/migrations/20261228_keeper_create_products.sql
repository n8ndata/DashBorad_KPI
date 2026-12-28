-- V6: Allow warehouse keepers to create new product master records.
-- Existing product edits/deletes/imports remain admin-only.
drop policy if exists "products_insert_admin" on public.products;
drop policy if exists "products_insert_keeper" on public.products;
create policy "products_insert_keeper"
  on public.products
  for insert
  to authenticated
  with check (public.my_role() in ('admin', 'keeper'));
