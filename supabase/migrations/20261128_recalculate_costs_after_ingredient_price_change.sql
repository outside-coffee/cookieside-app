-- Keep historical sales/order margins aligned with current ingredient costs.
-- When an ingredient unit price changes, recompute every affected sale using
-- the current recipe cost (including product format factor), then roll the
-- updated margins back up to the parent orders.

create or replace function public.recalculate_sales_costs_for_ingredient(p_ingredient_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
begin
  update public.sales s
  set
    margin = round(
      coalesce(s.total_amount,0) - (
        coalesce((
          select sum(r.qty_per_cookie * i.price_per_unit)
          from public.recipes r
          join public.ingredients i on i.id = r.ingredient_id
          where r.variety_id = s.variety_id
        ),0)
        * coalesce((
          select pf.cost_factor
          from public.product_formats pf
          where pf.id = s.format_id
        ),1)
        * coalesce(s.qty,0)
      ),
      3
    ),
    margin_pct = case
      when coalesce(s.total_amount,0) > 0 then round(
        (
          coalesce(s.total_amount,0) - (
            coalesce((
              select sum(r.qty_per_cookie * i.price_per_unit)
              from public.recipes r
              join public.ingredients i on i.id = r.ingredient_id
              where r.variety_id = s.variety_id
            ),0)
            * coalesce((
              select pf.cost_factor
              from public.product_formats pf
              where pf.id = s.format_id
            ),1)
            * coalesce(s.qty,0)
          )
        ) / s.total_amount * 100,
        1
      )
      else 0
    end
  where s.variety_id in (
    select distinct r.variety_id
    from public.recipes r
    where r.ingredient_id = p_ingredient_id
  );

  for v_order_id in
    select distinct s.order_id
    from public.sales s
    where s.order_id is not null
      and s.variety_id in (
        select distinct r.variety_id
        from public.recipes r
        where r.ingredient_id = p_ingredient_id
      )
  loop
    update public.orders o
    set margin = round(
      coalesce((select sum(s2.margin) from public.sales s2 where s2.order_id = o.id),0)
      + coalesce(o.delivery_fee,0)
      - coalesce(o.delivery_cost,0),
      3
    )
    where o.id = v_order_id;
  end loop;
end;
$$;

create or replace function public.recalculate_all_sales_costs()
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  update public.sales s
  set
    margin = round(
      coalesce(s.total_amount,0) - (
        coalesce((
          select sum(r.qty_per_cookie * i.price_per_unit)
          from public.recipes r
          join public.ingredients i on i.id = r.ingredient_id
          where r.variety_id = s.variety_id
        ),0)
        * coalesce((
          select pf.cost_factor
          from public.product_formats pf
          where pf.id = s.format_id
        ),1)
        * coalesce(s.qty,0)
      ),
      3
    ),
    margin_pct = case
      when coalesce(s.total_amount,0) > 0 then round(
        (
          coalesce(s.total_amount,0) - (
            coalesce((
              select sum(r.qty_per_cookie * i.price_per_unit)
              from public.recipes r
              join public.ingredients i on i.id = r.ingredient_id
              where r.variety_id = s.variety_id
            ),0)
            * coalesce((
              select pf.cost_factor
              from public.product_formats pf
              where pf.id = s.format_id
            ),1)
            * coalesce(s.qty,0)
          )
        ) / s.total_amount * 100,
        1
      )
      else 0
    end;

  update public.orders o
  set margin = round(
    coalesce((select sum(s.margin) from public.sales s where s.order_id = o.id),0)
    + coalesce(o.delivery_fee,0)
    - coalesce(o.delivery_cost,0),
    3
  )
  where exists (select 1 from public.sales s where s.order_id = o.id);
end;
$$;

create or replace function public.sync_sales_costs_after_ingredient_price_change()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if old.price_per_unit is distinct from new.price_per_unit then
    perform public.recalculate_sales_costs_for_ingredient(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists sync_sales_costs_after_ingredient_price_change on public.ingredients;
create trigger sync_sales_costs_after_ingredient_price_change
after update of price_per_unit on public.ingredients
for each row
when (old.price_per_unit is distinct from new.price_per_unit)
execute function public.sync_sales_costs_after_ingredient_price_change();

revoke all on function public.recalculate_sales_costs_for_ingredient(uuid) from public, anon;
revoke all on function public.recalculate_all_sales_costs() from public, anon;
revoke all on function public.sync_sales_costs_after_ingredient_price_change() from public, anon, authenticated;
grant execute on function public.recalculate_sales_costs_for_ingredient(uuid) to authenticated;
grant execute on function public.recalculate_all_sales_costs() to authenticated;

-- Backfill existing sales/orders once so all reporting pages start from the same cost base.
select public.recalculate_all_sales_costs();
