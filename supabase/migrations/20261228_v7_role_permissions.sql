-- V7: Keeper has all warehouse/admin capabilities except user management.
-- Staff can view products and submit OUT transactions only.
drop policy if exists "products_insert_admin" on public.products;
drop policy if exists "products_insert_keeper" on public.products;
create policy "products_insert_keeper" on public.products
  for insert to authenticated
  with check (public.my_role() in ('admin', 'keeper'));

drop policy if exists "products_update_admin" on public.products;
drop policy if exists "products_update_keeper" on public.products;
create policy "products_update_keeper" on public.products
  for update to authenticated
  using (public.my_role() in ('admin', 'keeper'))
  with check (public.my_role() in ('admin', 'keeper'));

drop policy if exists "products_delete_admin" on public.products;
drop policy if exists "products_delete_keeper" on public.products;
create policy "products_delete_keeper" on public.products
  for delete to authenticated
  using (public.my_role() in ('admin', 'keeper'));

create or replace function public.record_transaction(
  p_product_id uuid,
  p_tx_type text,
  p_qty numeric,
  p_note text default ''
)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.my_role();
  v_product public.products;
  v_before numeric(14, 2);
  v_change numeric(14, 2);
  v_after numeric(14, 2);
  v_staff text;
  v_tx public.transactions;
begin
  if p_tx_type not in ('IN', 'OUT') then
    raise exception 'ประเภทรายการไม่ถูกต้อง';
  end if;
  if v_role not in ('admin', 'keeper') and not (v_role = 'staff' and p_tx_type = 'OUT') then
    raise exception 'ไม่มีสิทธิ์ทำรายการนี้';
  end if;
  if p_qty is null or p_qty <= 0 then
    raise exception 'จำนวนต้องมากกว่า 0';
  end if;

  select * into v_product from public.products where id = p_product_id for update;
  if not found then
    raise exception 'ไม่พบสินค้า';
  end if;

  v_before := v_product.quantity;
  if p_tx_type = 'IN' then
    v_change := p_qty;
    v_after := v_before + p_qty;
  else
    v_change := -p_qty;
    v_after := v_before - p_qty;
  end if;

  if v_after < 0 then
    raise exception 'สต็อกไม่พอ (คงเหลือ %)', v_before;
  end if;

  update public.products
  set quantity = v_after, updated_at = now()
  where id = p_product_id;

  select coalesce(full_name, '') into v_staff from public.profiles where user_id = auth.uid();

  insert into public.transactions
    (product_id, code, name, tx_type, qty_before, qty_change, qty_after, unit_price, total_value, staff, note)
  values
    (p_product_id, v_product.code, v_product.name, p_tx_type, v_before, v_change, v_after,
     v_product.unit_price, round(abs(v_change) * v_product.unit_price, 2), v_staff, coalesce(p_note, ''))
  returning * into v_tx;

  return v_tx;
end;
$$;

revoke all on function public.record_transaction(uuid, text, numeric, text) from public;
grant execute on function public.record_transaction(uuid, text, numeric, text) to authenticated;
