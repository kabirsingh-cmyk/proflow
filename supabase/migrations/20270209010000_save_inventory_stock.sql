-- Save a stock change in one transaction: insert each movement once, then
-- add or subtract that quantity. Optional purchase-order receive, transfer
-- fulfill, or count post run in the same call.
--
-- Security invoker, so the current row rules still apply.
-- Apply this before the matching app deploy. Do not apply it to a live
-- database from this change. Do not add a trigger on inventory_movements:
-- the live app still writes totals until that deploy, and a trigger would
-- count each move twice.

create or replace function public.save_inventory_stock(
  p_movements jsonb default '[]'::jsonb,
  p_purchase_order jsonb default null,
  p_transfer jsonb default null,
  p_count jsonb default null,
  p_item_costs jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_org uuid;
  v_movement jsonb;
  v_id text;
  v_inserted text;
  v_item text;
  v_from text;
  v_to text;
  v_qty numeric;
  v_po public.inventory_purchase_orders;
  v_po_id text;
  v_lines jsonb;
  v_line jsonb;
  v_saved jsonb;
  v_item_id text;
  v_add numeric;
  v_ordered numeric;
  v_received numeric;
  v_all_received boolean;
  v_any_received boolean;
  v_transfer public.inventory_transfers;
  v_count public.inventory_counts;
  v_count_lines jsonb := '[]'::jsonb;
  v_typed boolean;
  v_counted numeric;
  v_current numeric;
  v_delta numeric;
  v_cost jsonb;
  v_changed jsonb := '[]'::jsonb;
  v_balances jsonb;
  v_replay boolean := false;
  v_ids text[] := '{}';
  v_request_line jsonb;
  v_line_cost integer;
  v_line_sku text;
begin
  if p_movements is null or jsonb_typeof(p_movements) <> 'array' then
    p_movements := '[]'::jsonb;
  end if;
  if p_item_costs is null or jsonb_typeof(p_item_costs) <> 'array' then
    p_item_costs := '[]'::jsonb;
  end if;

  v_org := coalesce(
    nullif(p_purchase_order->>'organization_id', '')::uuid,
    nullif(p_transfer->>'organization_id', '')::uuid,
    nullif(p_count->>'organization_id', '')::uuid,
    nullif(p_movements->0->>'organization_id', '')::uuid
  );
  if v_org is null then
    raise exception 'Stock change is missing a shop';
  end if;

  select coalesce(array_agg(m->>'id'), '{}')
    into v_ids
  from jsonb_array_elements(p_movements) m;

  -- Lock the order and transfer before the already-saved check so a second
  -- copy of the same receive or fulfill waits, then sees the saved movements.
  if p_purchase_order is not null and p_purchase_order <> 'null'::jsonb then
    perform 1
    from public.inventory_purchase_orders
    where id = p_purchase_order->>'id'
      and organization_id = v_org
    for update;
  end if;
  if p_transfer is not null and p_transfer <> 'null'::jsonb then
    perform 1
    from public.inventory_transfers
    where id = p_transfer->>'id'
      and organization_id = v_org
    for update;
  end if;

  -- Same change already saved: return current balances and change nothing.
  if coalesce(array_length(v_ids, 1), 0) > 0
     and not exists (
       select 1
       from unnest(v_ids) as wanted(id)
       where not exists (
         select 1 from public.inventory_movements existing
         where existing.id = wanted.id
       )
     )
  then
    v_replay := true;
  end if;

  if p_count is not null and p_count <> 'null'::jsonb then
    select * into v_count
    from public.inventory_counts
    where id = p_count->>'id'
      and organization_id = v_org
    for update;
    if not found then
      raise exception 'Count not found';
    end if;
    if v_count.status = 'posted' then
      if not exists (
        select 1
        from jsonb_array_elements(coalesce(p_count->'lines', '[]'::jsonb)) wanted
        where not exists (
          select 1
          from jsonb_array_elements(coalesce(v_count.lines, '[]'::jsonb)) saved
          where coalesce(saved->>'itemId', saved->>'item_id')
              = coalesce(wanted->>'itemId', wanted->>'item_id')
            and coalesce((saved->>'countedQty')::numeric, (saved->>'counted_qty')::numeric)
              is not distinct from
              coalesce((wanted->>'countedQty')::numeric, (wanted->>'counted_qty')::numeric)
        )
      ) and (
        exists (
          select 1 from public.inventory_movements
          where count_id = v_count.id
        )
        or jsonb_array_length(coalesce(p_count->'lines', '[]'::jsonb)) > 0
      ) then
        v_replay := true;
      else
        raise exception 'Count already posted';
      end if;
    elsif v_count.status is distinct from 'draft' then
      raise exception 'Count already posted';
    end if;
  end if;

  if v_replay then
    for v_movement in select value from jsonb_array_elements(p_movements)
    loop
      if nullif(v_movement->>'from_location_id', '') is not null then
        v_changed := v_changed || jsonb_build_array(jsonb_build_object(
          'location_id', v_movement->>'from_location_id',
          'item_id', v_movement->>'item_id'
        ));
      end if;
      if nullif(v_movement->>'to_location_id', '') is not null then
        v_changed := v_changed || jsonb_build_array(jsonb_build_object(
          'location_id', v_movement->>'to_location_id',
          'item_id', v_movement->>'item_id'
        ));
      end if;
    end loop;
    if p_count is not null and p_count <> 'null'::jsonb then
      for v_line in
        select value from jsonb_array_elements(coalesce(v_count.lines, '[]'::jsonb))
      loop
        v_changed := v_changed || jsonb_build_array(jsonb_build_object(
          'location_id', v_count.location_id,
          'item_id', coalesce(v_line->>'itemId', v_line->>'item_id')
        ));
      end loop;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'location_id', b.location_id,
      'item_id', b.item_id,
      'qty', b.qty,
      'updated_at', b.updated_at
    )), '[]'::jsonb)
      into v_balances
    from public.inventory_balances b
    where b.organization_id = v_org
      and exists (
        select 1
        from jsonb_array_elements(v_changed) c
        where c->>'location_id' = b.location_id
          and c->>'item_id' = b.item_id
      );
    return v_balances;
  end if;

  -- Purchase order receive: lock, check remaining, update there.
  if p_purchase_order is not null and p_purchase_order <> 'null'::jsonb then
    v_po_id := p_purchase_order->>'id';
    select * into v_po
    from public.inventory_purchase_orders
    where id = v_po_id
      and organization_id = v_org
    for update;
    if not found then
      raise exception 'Order not found';
    end if;
    if v_po.status not in ('ordered', 'partial') then
      raise exception 'Order is not open for receive';
    end if;

    if not v_replay then
      v_lines := coalesce(v_po.lines, '[]'::jsonb);
      for v_movement in select value from jsonb_array_elements(p_movements)
      loop
        if nullif(v_movement->>'purchase_order_id', '') is distinct from v_po.id then
          continue;
        end if;
        v_item_id := v_movement->>'item_id';
        v_add := coalesce((v_movement->>'qty')::numeric, 0);
        select value into v_saved
        from jsonb_array_elements(v_lines) saved
        where coalesce(saved->>'itemId', saved->>'item_id') = v_item_id
        limit 1;
        if v_saved is null then
          raise exception 'Item % is not on this order', v_item_id;
        end if;
        v_ordered := coalesce((v_saved->>'qtyOrdered')::numeric, (v_saved->>'qty_ordered')::numeric, 0);
        v_received := coalesce((v_saved->>'qtyReceived')::numeric, (v_saved->>'qty_received')::numeric, 0);
        if v_add > v_ordered - v_received then
          raise exception 'Cannot receive % — % remaining', v_add, v_ordered - v_received;
        end if;
        select value into v_request_line
        from jsonb_array_elements(coalesce(p_purchase_order->'lines', '[]'::jsonb)) asked
        where coalesce(asked->>'itemId', asked->>'item_id') = v_item_id
        limit 1;
        v_line_cost := coalesce(
          (v_request_line->>'unitCostCents')::integer,
          (v_request_line->>'unit_cost_cents')::integer
        );
        v_line_sku := coalesce(
          nullif(v_request_line->>'supplierSku', ''),
          nullif(v_request_line->>'supplier_sku', '')
        );
        v_saved := v_saved || jsonb_build_object(
          'qtyReceived', v_received + v_add,
          'itemId', v_item_id,
          'unitCostCents', coalesce(v_line_cost, (v_saved->>'unitCostCents')::integer, (v_saved->>'unit_cost_cents')::integer),
          'supplierSku', coalesce(v_line_sku, v_saved->>'supplierSku', v_saved->>'supplier_sku', '')
        );
        select coalesce(jsonb_agg(
          case
            when coalesce(saved->>'itemId', saved->>'item_id') = v_item_id then v_saved
            else saved
          end
        ), '[]'::jsonb)
          into v_lines
        from jsonb_array_elements(v_lines) saved;
      end loop;

      v_all_received := true;
      v_any_received := false;
      for v_line in select value from jsonb_array_elements(v_lines)
      loop
        v_ordered := coalesce((v_line->>'qtyOrdered')::numeric, (v_line->>'qty_ordered')::numeric, 0);
        v_received := coalesce((v_line->>'qtyReceived')::numeric, (v_line->>'qty_received')::numeric, 0);
        if v_received < v_ordered then
          v_all_received := false;
        end if;
        if v_received > 0 then
          v_any_received := true;
        end if;
      end loop;

      update public.inventory_purchase_orders
      set
        lines = v_lines,
        status = case
          when v_all_received then 'received'
          when v_any_received then 'partial'
          else status
        end,
        received_at = case
          when v_all_received then coalesce((p_purchase_order->>'received_at')::timestamptz, now())
          else received_at
        end,
        received_by_name = coalesce(p_purchase_order->>'received_by_name', received_by_name)
      where id = v_po.id;
    end if;
  end if;

  -- Transfer fulfill: lock and move only if still requested.
  if p_transfer is not null and p_transfer <> 'null'::jsonb then
    select * into v_transfer
    from public.inventory_transfers
    where id = p_transfer->>'id'
      and organization_id = v_org
    for update;
    if not found then
      raise exception 'Transfer not found';
    end if;
    if v_transfer.status is distinct from 'requested' then
      raise exception 'Transfer is not open';
    end if;
  end if;

  -- Count post: lock and post only if still a draft.
  -- A posted count that is the same change already returned above.

  -- Insert each movement once. Skip a movement id that already exists.
  -- Count posts compute their own variance from typed lines.
  if p_count is null or p_count = 'null'::jsonb then
    for v_movement in select value from jsonb_array_elements(p_movements)
    loop
      v_id := v_movement->>'id';
      v_item := v_movement->>'item_id';
      v_from := nullif(v_movement->>'from_location_id', '');
      v_to := nullif(v_movement->>'to_location_id', '');
      v_qty := coalesce((v_movement->>'qty')::numeric, 0);
      if v_id is null or v_item is null or v_qty <= 0 then
        raise exception 'Stock movement is incomplete';
      end if;

      insert into public.inventory_movements (
        id, organization_id, movement_type, item_id, from_location_id, to_location_id,
        qty, job_id, transfer_id, count_id, purchase_order_id, actor_name, note,
        shortage_reason, created_at
      ) values (
        v_id,
        v_org,
        v_movement->>'movement_type',
        v_item,
        v_from,
        v_to,
        v_qty,
        nullif(v_movement->>'job_id', ''),
        nullif(v_movement->>'transfer_id', ''),
        nullif(v_movement->>'count_id', ''),
        nullif(v_movement->>'purchase_order_id', ''),
        coalesce(v_movement->>'actor_name', ''),
        coalesce(v_movement->>'note', ''),
        coalesce(v_movement->>'shortage_reason', ''),
        coalesce((v_movement->>'created_at')::timestamptz, now())
      )
      on conflict (id) do nothing
      returning id into v_inserted;

      if v_inserted is null then
        if v_from is not null then
          v_changed := v_changed || jsonb_build_array(jsonb_build_object(
            'location_id', v_from, 'item_id', v_item
          ));
        end if;
        if v_to is not null then
          v_changed := v_changed || jsonb_build_array(jsonb_build_object(
            'location_id', v_to, 'item_id', v_item
          ));
        end if;
        continue;
      end if;

      if v_from is not null then
        insert into public.inventory_balances (organization_id, location_id, item_id, qty)
        values (v_org, v_from, v_item, 0)
        on conflict (location_id, item_id) do nothing;
        update public.inventory_balances
        set qty = qty - v_qty
        where location_id = v_from and item_id = v_item;
        v_changed := v_changed || jsonb_build_array(jsonb_build_object(
          'location_id', v_from, 'item_id', v_item
        ));
      end if;
      if v_to is not null then
        insert into public.inventory_balances (organization_id, location_id, item_id, qty)
        values (v_org, v_to, v_item, 0)
        on conflict (location_id, item_id) do nothing;
        update public.inventory_balances
        set qty = qty + v_qty
        where location_id = v_to and item_id = v_item;
        v_changed := v_changed || jsonb_build_array(jsonb_build_object(
          'location_id', v_to, 'item_id', v_item
        ));
      end if;
    end loop;
  end if;

  if p_transfer is not null and p_transfer <> 'null'::jsonb then
    update public.inventory_transfers
    set
      status = 'fulfilled',
      fulfilled_by_name = coalesce(p_transfer->>'fulfilled_by_name', fulfilled_by_name),
      fulfilled_at = coalesce((p_transfer->>'fulfilled_at')::timestamptz, now())
    where id = v_transfer.id;
  end if;

  if p_count is not null and p_count <> 'null'::jsonb then
    for v_line in
      select value from jsonb_array_elements(coalesce(p_count->'lines', v_count.lines, '[]'::jsonb))
    loop
      v_typed := coalesce((v_line->>'typed')::boolean, false)
        or (
          coalesce((v_line->>'countedQty')::numeric, (v_line->>'counted_qty')::numeric)
          is distinct from
          coalesce((v_line->>'systemQty')::numeric, (v_line->>'system_qty')::numeric)
        );
      if v_typed then
        v_line := v_line || jsonb_build_object('typed', true);
        v_item_id := coalesce(v_line->>'itemId', v_line->>'item_id');
        v_counted := coalesce((v_line->>'countedQty')::numeric, (v_line->>'counted_qty')::numeric, 0);
        insert into public.inventory_balances (organization_id, location_id, item_id, qty)
        values (v_org, v_count.location_id, v_item_id, 0)
        on conflict (location_id, item_id) do nothing;
        select qty into v_current
        from public.inventory_balances
        where location_id = v_count.location_id and item_id = v_item_id
        for update;
        v_current := coalesce(v_current, 0);
        v_delta := v_counted - v_current;
        update public.inventory_balances
        set qty = v_counted
        where location_id = v_count.location_id and item_id = v_item_id;
        if v_delta <> 0 then
          insert into public.inventory_movements (
            id, organization_id, movement_type, item_id, from_location_id, to_location_id,
            qty, count_id, actor_name, note, created_at
          ) values (
            coalesce(
              (
                select m->>'id'
                from jsonb_array_elements(p_movements) m
                where m->>'item_id' = v_item_id
                limit 1
              ),
              'cnt-' || v_count.id || '-' || v_item_id
            ),
            v_org,
            'count_variance',
            v_item_id,
            case when v_delta < 0 then v_count.location_id else null end,
            case when v_delta > 0 then v_count.location_id else null end,
            abs(v_delta),
            v_count.id,
            coalesce(p_count->>'counted_by_name', v_count.counted_by_name, ''),
            coalesce(p_count->>'note', v_count.note, ''),
            now()
          )
          on conflict (id) do nothing;
        end if;
        v_changed := v_changed || jsonb_build_array(jsonb_build_object(
          'location_id', v_count.location_id, 'item_id', v_item_id
        ));
      end if;
      v_count_lines := v_count_lines || jsonb_build_array(v_line);
    end loop;

    update public.inventory_counts
    set
      status = 'posted',
      lines = v_count_lines,
      note = coalesce(p_count->>'note', note),
      posted_at = coalesce((p_count->>'posted_at')::timestamptz, now())
    where id = v_count.id;
  end if;

  -- A receive with a cost updates only those fields, never the whole part row.
  for v_cost in select value from jsonb_array_elements(p_item_costs)
  loop
    update public.inventory_items
    set
      cost_cents = coalesce((v_cost->>'cost_cents')::integer, cost_cents),
      last_cost_cents = coalesce((v_cost->>'last_cost_cents')::integer, last_cost_cents),
      last_received_at = coalesce((v_cost->>'last_received_at')::timestamptz, last_received_at),
      supplier_id = coalesce(nullif(v_cost->>'supplier_id', ''), supplier_id),
      supplier_sku = coalesce(v_cost->>'supplier_sku', supplier_sku)
    where id = v_cost->>'item_id'
      and organization_id = v_org;
  end loop;

  if p_purchase_order is not null
     and p_purchase_order <> 'null'::jsonb
     and not v_replay
     and jsonb_array_length(p_item_costs) = 0
  then
    for v_line in
      select value from jsonb_array_elements(coalesce(p_purchase_order->'lines', '[]'::jsonb))
    loop
      v_item_id := coalesce(v_line->>'itemId', v_line->>'item_id');
      if coalesce((v_line->>'unitCostCents')::integer, (v_line->>'unit_cost_cents')::integer) is null then
        continue;
      end if;
      update public.inventory_items
      set
        cost_cents = coalesce((v_line->>'unitCostCents')::integer, (v_line->>'unit_cost_cents')::integer, cost_cents),
        last_cost_cents = coalesce((v_line->>'unitCostCents')::integer, (v_line->>'unit_cost_cents')::integer, last_cost_cents),
        last_received_at = now(),
        supplier_id = coalesce(v_po.supplier_id, supplier_id),
        supplier_sku = coalesce(nullif(v_line->>'supplierSku', ''), nullif(v_line->>'supplier_sku', ''), supplier_sku)
      where id = v_item_id
        and organization_id = v_org;
    end loop;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'location_id', b.location_id,
    'item_id', b.item_id,
    'qty', b.qty,
    'updated_at', b.updated_at
  )), '[]'::jsonb)
    into v_balances
  from public.inventory_balances b
  where b.organization_id = v_org
    and exists (
      select 1
      from jsonb_array_elements(v_changed) c
      where c->>'location_id' = b.location_id
        and c->>'item_id' = b.item_id
    );

  return v_balances;
end;
$$;

revoke all on function public.save_inventory_stock(jsonb, jsonb, jsonb, jsonb, jsonb) from public;
revoke all on function public.save_inventory_stock(jsonb, jsonb, jsonb, jsonb, jsonb) from anon;
grant execute on function public.save_inventory_stock(jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;
