begin;

-- The new questionnaire supplements the historical reviews and ranking tables.
alter table public.visit_items
  add column name_key text generated always as (lower(trim(regexp_replace(raw_name, '\s+', ' ', 'g')))) stored,
  add column category_id smallint references public.food_categories(id) on delete set null,
  add column cuisine_id smallint references public.cuisines(id) on delete set null,
  add column menu_confirmed boolean not null default false;

alter table public.visit_items drop constraint visit_items_source_check;
alter table public.visit_items add constraint visit_items_source_check
  check (source in ('manual', 'receipt', 'menu_scan'));

-- Existing receipt data can contain repeated lines. Do not merge or remove it.
create unique index visit_items_confirmed_name_idx on public.visit_items(visit_id, name_key)
  where menu_confirmed;
revoke insert, update, delete on public.visit_items from public, anon, authenticated;

create table public.meal_reviews (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete restrict,
  visit_id uuid not null references public.visits(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  visited_on date not null,
  scoring_version text not null,
  score numeric(2,1) not null check (score between 1 and 5),
  answers jsonb not null,
  questionnaire_snapshot jsonb not null,
  context text,
  comment text check (char_length(comment) <= 2000),
  photos jsonb not null default '[]'::jsonb,
  published_at timestamptz not null default now(),
  unique (visit_id, user_id)
);

create index meal_reviews_restaurant_published_idx on public.meal_reviews(restaurant_id, published_at desc, id);
create index meal_reviews_user_published_idx on public.meal_reviews(user_id, published_at desc, id);
create index meal_reviews_photos_idx on public.meal_reviews using gin(photos jsonb_path_ops);

create table public.meal_review_dish_hearts (
  review_id uuid not null references public.meal_reviews(id) on delete cascade,
  visit_item_id bigint not null references public.visit_items(id) on delete restrict,
  primary key (review_id, visit_item_id)
);
create index meal_review_dish_hearts_item_idx on public.meal_review_dish_hearts(visit_item_id);

alter table public.meal_reviews enable row level security;
alter table public.meal_review_dish_hearts enable row level security;
create policy "read own meal review snapshots" on public.meal_reviews
  for select to authenticated using (user_id = auth.uid());
create policy "read own meal dish hearts" on public.meal_review_dish_hearts
  for select to authenticated using (exists (
    select 1 from public.meal_reviews r where r.id = review_id and r.user_id = auth.uid()
  ));
revoke all on public.meal_reviews, public.meal_review_dish_hearts from public, anon, authenticated;
grant select on public.meal_reviews, public.meal_review_dish_hearts to authenticated;

create function private.meal_questionnaire_v1() returns jsonb
language sql immutable set search_path = '' as $$
  select $questionnaire$
  {
    "version": "V1",
    "questions": [
      {"id":"taste","weight":50,"prompt":{"zh":"这顿饭整体味道怎么样？","en":"How did the food taste overall?"},"options":[
        {"id":1,"points":10,"label":{"zh":"不好吃，明显没达到预期","en":"Disappointing, well below expectations"}},
        {"id":2,"points":23,"label":{"zh":"尚可，但多数菜味道一般","en":"Passable, but most dishes were ordinary"}},
        {"id":3,"points":37,"label":{"zh":"好吃，多数菜都让我满意","en":"Good, I enjoyed most dishes"}},
        {"id":4,"points":50,"label":{"zh":"非常好吃，有让我记住的味道","en":"Excellent, the flavors stood out"}}
      ]},
      {"id":"value","weight":25,"prompt":{"zh":"以这次的花费来看，你觉得值吗？","en":"How was the value for what you spent?"},"options":[
        {"id":1,"points":10,"label":{"zh":"不值，这个价格明显偏高","en":"Poor value, clearly overpriced"}},
        {"id":2,"points":23,"label":{"zh":"略贵，以这次体验来说不太划算","en":"A little expensive for the experience"}},
        {"id":3,"points":37,"label":{"zh":"价格合理，和体验相符","en":"Fairly priced for the experience"}},
        {"id":4,"points":50,"label":{"zh":"很划算，体验超过了这个价位的预期","en":"Great value, exceeded expectations for the price"}}
      ]},
      {"id":"revisit","weight":25,"prompt":{"zh":"如果以后遇到类似的场合，你还会选这家吗？","en":"Would you choose this place again for a similar occasion?"},"options":[
        {"id":1,"points":10,"label":{"zh":"不会，想换另一家","en":"No, I would choose somewhere else"}},
        {"id":2,"points":23,"label":{"zh":"只有方便时才会考虑","en":"Only if it were convenient"}},
        {"id":3,"points":37,"label":{"zh":"愿意再来，也会考虑其他选择","en":"I would return, while still considering alternatives"}},
        {"id":4,"points":50,"label":{"zh":"会优先选这家","en":"It would be one of my first choices"}}
      ]}
    ],
    "context": {"prompt":{"zh":"这顿饭主要是什么场合？","en":"What was the occasion for this meal?"},"options":[
      {"id":"everyday","label":{"zh":"日常用餐","en":"Everyday meal"}},
      {"id":"friends_family","label":{"zh":"亲友聚餐","en":"Meal with friends or family"}},
      {"id":"work","label":{"zh":"工作或商务","en":"Work or business"}},
      {"id":"celebration","label":{"zh":"庆祝或特殊场合","en":"Celebration or special occasion"}}
    ]}
  }
  $questionnaire$::jsonb;
$$;

-- The draft UUID is chosen once by the form. Menu confirmation and opinion publication
-- can safely be retried in either order and keep the same visit.
create function private.resolve_meal_visit(
  p_restaurant_id uuid, p_visit_id uuid, p_new_visit_id uuid, p_visited_on date
) returns public.visits
language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
  meal public.visits;
  target_id uuid := coalesce(p_visit_id, p_new_visit_id);
begin
  if actor is null or not public.is_member() then
    raise exception 'meal_not_member' using errcode = '42501';
  end if;
  if p_restaurant_id is null or (p_visit_id is null) = (p_new_visit_id is null) then
    raise exception 'meal_invalid_visit' using errcode = '22023';
  end if;
  -- Restaurant removal locks the parent before its visits. Use the same order.
  perform 1 from public.restaurants r where r.id = p_restaurant_id for key share;
  if not found then
    raise exception 'meal_invalid_visit' using errcode = '22023';
  end if;

  if p_visit_id is null then
    if p_visited_on is null or p_visited_on < date '2000-01-01' or p_visited_on > current_date + 1 then
      raise exception 'meal_invalid_date' using errcode = '22023';
    end if;
    insert into public.visits(id, restaurant_id, created_by, visited_on, allow_friend_join)
    values (p_new_visit_id, p_restaurant_id, actor, p_visited_on, true)
    on conflict (id) do nothing;
  end if;

  select v.* into meal from public.visits v
  where v.id = target_id and v.restaurant_id = p_restaurant_id
    and exists (select 1 from public.visit_participants vp where vp.visit_id = v.id and vp.user_id = actor)
    and (p_new_visit_id is null or (v.created_by = actor and v.visited_on = p_visited_on))
  for update of v;
  if not found then
    raise exception 'meal_invalid_visit' using errcode = '22023';
  end if;
  perform 1 from public.visit_participants vp where vp.visit_id = meal.id and vp.user_id = actor for share;
  if not found then
    raise exception 'meal_invalid_visit' using errcode = '22023';
  end if;
  return meal;
end;
$$;

create function public.save_meal_menu(
  p_restaurant_id uuid, p_visit_id uuid, p_new_visit_id uuid, p_visited_on date, p_items jsonb
) returns table (visit_id uuid, items jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  meal public.visits;
  item jsonb;
  dish_name text;
  dish_key text;
  tag_category smallint;
  tag_cuisine smallint;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'meal_invalid_menu' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 40 then
    raise exception 'meal_invalid_menu' using errcode = '22023';
  end if;
  meal := private.resolve_meal_visit(p_restaurant_id, p_visit_id, p_new_visit_id, p_visited_on);

  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item) is distinct from 'object'
       or jsonb_typeof(item->'name') is distinct from 'string'
       or coalesce(item->>'source', '') not in ('manual', 'receipt', 'menu_scan') then
      raise exception 'meal_invalid_menu' using errcode = '22023';
    end if;
    dish_name := trim(regexp_replace(item->>'name', '\s+', ' ', 'g'));
    dish_key := lower(dish_name);
    if char_length(dish_name) not between 1 and 80
       or coalesce(item->>'categoryId', '1') !~ '^[1-9][0-9]{0,4}$'
       or coalesce(item->>'cuisineId', '1') !~ '^[1-9][0-9]{0,4}$' then
      raise exception 'meal_invalid_menu' using errcode = '22023';
    end if;
    select id into tag_category from public.food_categories where id = (item->>'categoryId')::int;
    select id into tag_cuisine from public.cuisines where id = (item->>'cuisineId')::int;
    if ((item->>'categoryId') is not null and tag_category is null)
       or ((item->>'cuisineId') is not null and tag_cuisine is null) then
      raise exception 'meal_invalid_menu' using errcode = '22023';
    end if;
    insert into public.visit_items as vi
      (visit_id, raw_name, source, category_id, cuisine_id, created_by, menu_confirmed)
    select meal.id, dish_name, item->>'source', tag_category, tag_cuisine, auth.uid(), true
    where not exists (select 1 from public.visit_items old where old.visit_id = meal.id and old.name_key = dish_key)
    on conflict do nothing;
  end loop;

  return query select meal.id, coalesce(jsonb_agg(jsonb_build_object(
    'id', vi.id::text, 'name', vi.raw_name, 'categoryId', vi.category_id, 'cuisineId', vi.cuisine_id
  ) order by vi.id), '[]'::jsonb)
  from public.visit_items vi where vi.visit_id = meal.id;
end;
$$;

create function public.submit_meal_review(
  p_review_id uuid, p_restaurant_id uuid, p_visit_id uuid, p_new_visit_id uuid, p_visited_on date,
  p_answers jsonb, p_context text, p_comment text, p_heart_ids bigint[], p_photos jsonb
) returns table (id uuid, visit_id uuid, score numeric, scoring_version text)
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  meal public.visits;
  saved public.meal_reviews;
  questionnaire jsonb := private.meal_questionnaire_v1();
  question jsonb;
  choice text;
  points integer := 0;
  photo jsonb;
  photo_path text;
  safe_photos jsonb := '[]'::jsonb;
  seen_paths text[] := array[]::text[];
begin
  if p_review_id is null or jsonb_typeof(p_answers) is distinct from 'object'
     or p_answers - array['taste', 'value', 'revisit'] <> '{}'::jsonb
     or char_length(p_comment) > 2000 or cardinality(p_heart_ids) > 40
     or jsonb_typeof(p_photos) is distinct from 'array' then
    raise exception 'meal_invalid_review' using errcode = '22023';
  end if;
  if jsonb_array_length(p_photos) > 6 then
    raise exception 'meal_invalid_review' using errcode = '22023';
  end if;
  for question in select value from jsonb_array_elements(questionnaire->'questions') loop
    choice := p_answers->>(question->>'id');
    if jsonb_typeof(p_answers->(question->>'id')) is distinct from 'number' or coalesce(choice, '') !~ '^[1-4]$' then
      raise exception 'meal_invalid_review' using errcode = '22023';
    end if;
    points := points + (question->'options'->(choice::int - 1)->>'points')::int * (question->>'weight')::int;
  end loop;
  if p_context is not null and not exists (
    select 1 from jsonb_array_elements(questionnaire->'context'->'options') as option where option->>'id' = p_context
  ) then
    raise exception 'meal_invalid_review' using errcode = '22023';
  end if;

  meal := private.resolve_meal_visit(p_restaurant_id, p_visit_id, p_new_visit_id, p_visited_on);
  select r.* into saved from public.meal_reviews r where r.visit_id = meal.id and r.user_id = actor;
  if found then
    return query select saved.id, saved.visit_id, saved.score, saved.scoring_version;
    return;
  end if;

  if exists (
    select 1 from unnest(p_heart_ids) as requested(item_id)
    where not exists (select 1 from public.visit_items vi where vi.id = requested.item_id and vi.visit_id = meal.id)
  ) then
    raise exception 'meal_invalid_dish' using errcode = '22023';
  end if;
  for photo in select value from jsonb_array_elements(p_photos) loop
    photo_path := photo->>'path';
    if jsonb_typeof(photo) is distinct from 'object' or photo_path is null
       or photo_path !~ ('^meals/' || p_review_id::text || '/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.webp$')
       or photo_path = any(seen_paths)
       or coalesce(photo->>'width', '1') !~ '^[1-9][0-9]{0,4}$'
       or coalesce(photo->>'height', '1') !~ '^[1-9][0-9]{0,4}$' then
      raise exception 'meal_invalid_photo' using errcode = '22023';
    end if;
    perform 1 from storage.objects o where o.bucket_id = 'review-photos' and o.name = photo_path
      and o.owner_id = actor::text for key share;
    if not found then
      raise exception 'meal_invalid_photo' using errcode = '22023';
    end if;
    seen_paths := array_append(seen_paths, photo_path);
    safe_photos := safe_photos || jsonb_build_array(jsonb_build_object(
      'path', photo_path, 'width', (photo->>'width')::int, 'height', (photo->>'height')::int
    ));
  end loop;

  insert into public.meal_reviews (
    id, restaurant_id, visit_id, user_id, visited_on, scoring_version, score,
    answers, questionnaire_snapshot, context, comment, photos
  ) values (
    p_review_id, meal.restaurant_id, meal.id, actor, meal.visited_on, questionnaire->>'version',
    round(points::numeric / 100) / 10, p_answers, questionnaire, p_context, nullif(trim(p_comment), ''), safe_photos
  ) returning * into saved;

  insert into public.meal_review_dish_hearts (review_id, visit_item_id)
  select saved.id, item_id from (select distinct item_id from unnest(p_heart_ids) as picked(item_id)) hearts;
  delete from public.wishlists w where w.user_id = actor and w.restaurant_id = p_restaurant_id;
  return query select saved.id, saved.visit_id, saved.score, saved.scoring_version;
end;
$$;

revoke all on function private.meal_questionnaire_v1(), private.resolve_meal_visit(uuid, uuid, uuid, date)
  from public, anon, authenticated;
revoke all on function public.save_meal_menu(uuid, uuid, uuid, date, jsonb),
  public.submit_meal_review(uuid, uuid, uuid, uuid, date, jsonb, text, text, bigint[], jsonb)
  from public, anon, authenticated;
grant execute on function public.save_meal_menu(uuid, uuid, uuid, date, jsonb),
  public.submit_meal_review(uuid, uuid, uuid, uuid, date, jsonb, text, text, bigint[], jsonb)
  to authenticated;

-- Leave the owner-only facts in the base tables. These member projections contain
-- opinion display fields and aggregates, without the answer vectors or membership IDs.
create view public.meal_review_cards with (security_barrier = true) as
select r.id, r.restaurant_id, r.score, r.scoring_version, r.published_at, r.visited_on, r.comment, r.photos,
  array(select vi.raw_name from public.meal_review_dish_hearts h
    join public.visit_items vi on vi.id = h.visit_item_id where h.review_id = r.id order by vi.id) as hearted_dishes
from public.meal_reviews r
where public.is_member();

create view public.meal_score_summary with (security_barrier = true) as
select r.restaurant_id, count(*)::int as review_count, round(avg(r.score), 1) as avg_score
from public.meal_reviews r
where public.is_member()
group by r.restaurant_id;

revoke all on public.meal_review_cards, public.meal_score_summary from public, anon, authenticated;
grant select on public.meal_review_cards, public.meal_score_summary to authenticated;

create function public.can_view_meal_photo(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_member() and exists (
    select 1 from public.meal_reviews r where r.photos @> jsonb_build_array(jsonb_build_object('path', p_path))
  );
$$;
revoke all on function public.can_view_meal_photo(text) from public, anon, authenticated;
grant execute on function public.can_view_meal_photo(text) to authenticated;
-- Storage assigns owner_id from the signed-in uploader's JWT. Only the random
-- review and file IDs are in the URL; meal opinion cards do not reveal the author.
create policy "members upload meal photos" on storage.objects for insert to authenticated with check (
  bucket_id = 'review-photos' and public.is_member() and owner_id = auth.uid()::text
  and name ~ '^meals/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.webp$'
);
create policy "owners and members read meal photos" on storage.objects for select to authenticated using (
  bucket_id = 'review-photos' and name like 'meals/%' and (owner_id = auth.uid()::text or public.can_view_meal_photo(name))
);
create policy "owners delete unpublished meal photos" on storage.objects for delete to authenticated using (
  bucket_id = 'review-photos' and name like 'meals/%' and owner_id = auth.uid()::text and not public.can_view_meal_photo(name)
);

notify pgrst, 'reload schema';

commit;
