begin;

alter table public.visit_items drop constraint visit_items_taste_kind_check,
  add constraint visit_items_taste_kind_check check (taste_kind in ('sweet','spicy','seasoning'));
alter table public.meal_dish_feedback drop constraint meal_dish_feedback_kind_check,
  add constraint meal_dish_feedback_kind_check check (kind in ('sweet','spicy','seasoning'));

-- Retain specific sweet/heat classifications. Everything else can be described by seasoning.
alter function private.dish_taste_kind(text,smallint,text) rename to specific_dish_taste_kind;
create function private.dish_taste_kind(p_name text,p_category smallint,p_hint text) returns text
language sql stable set search_path = '' as $$
  select coalesce(private.specific_dish_taste_kind(p_name,p_category,p_hint),'seasoning');
$$;
revoke all on function private.dish_taste_kind(text,smallint,text) from public, anon, authenticated;
update public.visit_items set taste_kind = private.dish_taste_kind(raw_name,category_id,null) where taste_kind is null;

create function public.remove_shared_dish(p_restaurant_id uuid,p_visit_id uuid,p_item_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform private.resolve_meal_visit(p_restaurant_id,p_visit_id,null,null);
  delete from public.visit_items where visit_id=p_visit_id and id=p_item_id;
  return 'removed';
exception when foreign_key_violation then
  return 'reviewed';
end;
$$;
revoke all on function public.remove_shared_dish(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.remove_shared_dish(uuid,uuid,bigint) to authenticated;
notify pgrst, 'reload schema';
commit;
