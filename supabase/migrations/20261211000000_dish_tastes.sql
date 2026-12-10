begin;

alter table public.visit_items add column taste_kind text check (taste_kind in ('sweet', 'spicy'));

create function private.dish_taste_kind(p_name text, p_category smallint, p_hint text) returns text
language sql stable set search_path = '' as $$
  select case
    when p_hint in ('sweet', 'spicy') then p_hint
    when exists (select 1 from public.food_categories where id = p_category and slug = 'dessert')
      or p_name ~* '(布丁|双皮奶|冰淇淋|冰激凌|奶茶|蛋糕|提拉米苏|甜品|杨枝甘露|pudding|ice cream|tiramisu|milk tea)' then 'sweet'
    when p_name ~* '(麻辣|辣子|香辣|酸辣|剁椒|水煮牛肉|水煮鱼|麻婆|spicy|sichuan pepper)' then 'spicy'
  end;
$$;
revoke all on function private.dish_taste_kind(text, smallint, text) from public, anon, authenticated;

update public.visit_items set taste_kind = private.dish_taste_kind(raw_name, category_id, null);

-- Keep the existing meal resolver, locking, normalization and idempotent menu inserts.
alter function public.save_meal_menu(uuid, uuid, uuid, date, jsonb) set schema private;
revoke all on function private.save_meal_menu(uuid, uuid, uuid, date, jsonb) from public, anon, authenticated;
create function public.save_meal_menu(
  p_restaurant_id uuid, p_visit_id uuid, p_new_visit_id uuid, p_visited_on date, p_items jsonb
) returns table (visit_id uuid, items jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  meal_id uuid;
begin
  select m.visit_id into strict meal_id from private.save_meal_menu(
    p_restaurant_id, p_visit_id, p_new_visit_id, p_visited_on, p_items) m;
  update public.visit_items vi set taste_kind = private.dish_taste_kind(vi.raw_name, vi.category_id,
    case when item->>'source' = 'menu_scan' then item->>'tasteKind' end)
  from jsonb_array_elements(p_items) item
  where vi.visit_id = meal_id and vi.taste_kind is null
    and vi.name_key = lower(trim(regexp_replace(item->>'name', '\s+', ' ', 'g')));
  return query select meal_id, coalesce(jsonb_agg(jsonb_build_object(
    'id', vi.id::text, 'name', vi.raw_name, 'categoryId', vi.category_id,
    'cuisineId', vi.cuisine_id, 'tasteKind', vi.taste_kind
  ) order by vi.id), '[]'::jsonb) from public.visit_items vi where vi.visit_id = meal_id;
end;
$$;

create table public.meal_dish_feedback (
  review_id uuid not null references public.meal_reviews(id) on delete cascade,
  visit_item_id bigint not null references public.visit_items(id) on delete restrict,
  kind text not null check (kind in ('sweet', 'spicy')),
  fit smallint check (fit between -1 and 1),
  intensity smallint constraint meal_dish_feedback_intensity check (intensity is null or (kind = 'spicy' and intensity between 0 and 3)),
  schema_version smallint not null default 1,
  check (fit is not null or intensity is not null),
  primary key (review_id, visit_item_id)
);
create index meal_dish_feedback_item_idx on public.meal_dish_feedback(visit_item_id);
alter table public.meal_dish_feedback enable row level security;
create policy "read own dish observations" on public.meal_dish_feedback for select to authenticated
  using (exists (select 1 from public.meal_reviews r where r.id = review_id and r.user_id = auth.uid()));
revoke all on public.meal_dish_feedback from public, anon, authenticated;
grant select on public.meal_dish_feedback to authenticated;

create function public.submit_meal_with_tastes(
  p_review_id uuid, p_restaurant_id uuid, p_visit_id uuid, p_new_visit_id uuid, p_visited_on date,
  p_answers jsonb, p_comment text, p_heart_ids bigint[], p_photos jsonb, p_tastes jsonb
) returns table (id uuid, visit_id uuid, score numeric, scoring_version text)
language plpgsql security definer set search_path = '' as $$
declare
  meal public.visits;
  saved record;
  inserted_count integer;
begin
  meal := private.resolve_meal_visit(p_restaurant_id, p_visit_id, p_new_visit_id, p_visited_on);
  -- Lock before checking, so two submissions cannot amend each other's published feedback.
  return query select r.id, r.visit_id, r.score, r.scoring_version from public.meal_reviews r
    where r.visit_id = meal.id and r.user_id = auth.uid();
  if found then return; end if;
  if jsonb_typeof(p_tastes) is distinct from 'array' then
    raise exception 'meal_invalid_tastes' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_tastes) a group by a->>'itemId' having count(*) > 1) then
    raise exception 'meal_duplicate_dish' using errcode = '22023';
  end if;

  select * into strict saved from public.submit_meal_review(
    p_review_id, p_restaurant_id, meal.id, null, null, p_answers, null, p_comment, p_heart_ids, p_photos);
  -- This edition asks only the three scored questions.
  update public.meal_reviews r set questionnaire_snapshot = r.questionnaire_snapshot - 'context' where r.id = saved.id;

  insert into public.meal_dish_feedback(review_id, visit_item_id, kind, fit, intensity)
    select saved.id, vi.id, vi.taste_kind, (a->>'fit')::smallint, (a->>'intensity')::smallint
    from jsonb_array_elements(p_tastes) a
    join public.visit_items vi on vi.visit_id = meal.id and vi.id::text = a->>'itemId' and vi.taste_kind = a->>'kind'
    where jsonb_typeof(a->'itemId') = 'string' and a->'fit' in ('null','-1','0','1')
      and a->'intensity' in ('null','0','1','2','3')
      and (a->>'fit' is not null or a->>'intensity' is not null)
      and (vi.taste_kind = 'spicy' or a->>'intensity' is null);
  get diagnostics inserted_count = row_count;
  if inserted_count <> jsonb_array_length(p_tastes) then
    raise exception 'meal_invalid_tastes' using errcode = '22023';
  end if;
  return query select saved.id, saved.visit_id, saved.score, saved.scoring_version;
end;
$$;

-- Limit repeated visits by one diner and correlated votes from a single table.
create view private.meal_weights_v1 as
select restaurant_id, visit_id, user_id, score, 1::numeric / (
  count(*) over (partition by restaurant_id, user_id) *
  sqrt((count(*) over (partition by restaurant_id, visit_id))::numeric)
) as weight from public.meal_reviews;
revoke all on private.meal_weights_v1 from public, anon, authenticated;

create or replace view public.meal_score_summary with (security_barrier = true) as
select restaurant_id, count(*)::int as review_count, round(sum(score * weight) / sum(weight), 1) as avg_score,
  count(distinct user_id)::int as diner_count, count(distinct visit_id)::int as visit_count
from private.meal_weights_v1 where public.is_member() group by restaurant_id;

create function public.personal_meal_score(p_restaurant_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  with target as (
    select * from private.meal_weights_v1 where restaurant_id = p_restaurant_id and public.is_member()
  ), shared_meals as (
    select peer.user_id, me.visit_id, avg(1 - abs(mine.fit - theirs.fit)) as agreement
    from public.meal_reviews me
    join public.meal_dish_feedback mine on mine.review_id = me.id and mine.fit is not null
    join public.meal_dish_feedback theirs on theirs.visit_item_id = mine.visit_item_id and theirs.kind = mine.kind
      and theirs.schema_version = mine.schema_version and theirs.fit is not null
    join public.meal_reviews peer on peer.id = theirs.review_id and peer.user_id <> me.user_id
    where me.user_id = auth.uid() and me.restaurant_id <> p_restaurant_id
      and peer.user_id in (select t.user_id from target t)
    group by peer.user_id, me.visit_id
  ), affinity as (
    select user_id, 1 + 0.5 * sum(agreement) / (count(*) + 3) as multiplier
    from shared_meals group by user_id having count(*) >= 2
  ), weighted as (
    select t.score, t.weight * coalesce(a.multiplier, 1) as weight, coalesce(a.multiplier, 1) as multiplier
    from target t left join affinity a using (user_id)
  )
  select case when min(multiplier) <> max(multiplier) then round(sum(score * weight) / sum(weight), 1) end
  from weighted;
$$;

revoke all on function public.save_meal_menu(uuid, uuid, uuid, date, jsonb),
  public.submit_meal_with_tastes(uuid, uuid, uuid, uuid, date, jsonb, text, bigint[], jsonb, jsonb),
  public.personal_meal_score(uuid) from public, anon, authenticated;
grant execute on function public.save_meal_menu(uuid, uuid, uuid, date, jsonb),
  public.submit_meal_with_tastes(uuid, uuid, uuid, uuid, date, jsonb, text, bigint[], jsonb, jsonb),
  public.personal_meal_score(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
