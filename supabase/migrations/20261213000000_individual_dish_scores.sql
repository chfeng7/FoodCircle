begin;
create table public.meal_dish_scores (
  review_id uuid not null references public.meal_reviews(id) on delete cascade,
  visit_item_id bigint not null references public.visit_items(id) on delete restrict,
  stars smallint not null check (stars between 1 and 5),
  primary key (review_id,visit_item_id)
);
create index meal_dish_scores_item_idx on public.meal_dish_scores(visit_item_id);
alter table public.meal_dish_scores enable row level security;
revoke all on public.meal_dish_scores from public, anon, authenticated;
grant select on public.meal_dish_scores to authenticated;
create policy "read own dish scores" on public.meal_dish_scores for select to authenticated
  using (exists (select 1 from public.meal_reviews r where r.id=review_id and r.user_id=auth.uid()));

create function public.submit_scored_meal(
  p_review_id uuid,p_restaurant_id uuid,p_visit_id uuid,p_new_visit_id uuid,p_visited_on date,
  p_answers jsonb,p_comment text,p_heart_ids bigint[],p_photos jsonb,p_tastes jsonb,p_dish_scores jsonb
) returns table(id uuid,visit_id uuid,score numeric,scoring_version text)
language plpgsql security definer set search_path='' as $$
declare
  meal public.visits;
  saved record;
  inserted integer;
begin
  meal := private.resolve_meal_visit(p_restaurant_id,p_visit_id,p_new_visit_id,p_visited_on);
  return query select r.id,r.visit_id,r.score,r.scoring_version from public.meal_reviews r
    where r.visit_id=meal.id and r.user_id=auth.uid();
  if found then return; end if;
  if jsonb_typeof(p_dish_scores) is distinct from 'object' then
    raise exception 'invalid dish scores' using errcode='22023';
  end if;
  select * into strict saved from public.submit_meal_with_tastes(p_review_id,p_restaurant_id,meal.id,null,null,
    p_answers,p_comment,p_heart_ids,p_photos,p_tastes);
  insert into public.meal_dish_scores(review_id,visit_item_id,stars)
    select saved.id,vi.id,s.value::smallint from jsonb_each(p_dish_scores) s
    join public.visit_items vi on vi.id::text=s.key and vi.visit_id=meal.id
    where s.value in ('1','2','3','4','5');
  get diagnostics inserted=row_count;
  if inserted <> (select count(*) from jsonb_object_keys(p_dish_scores)) then
    raise exception 'invalid dish scores' using errcode='22023';
  end if;
  return query select saved.id,saved.visit_id,saved.score,saved.scoring_version;
end;
$$;
revoke all on function public.submit_scored_meal(uuid,uuid,uuid,uuid,date,jsonb,text,bigint[],jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.submit_scored_meal(uuid,uuid,uuid,uuid,date,jsonb,text,bigint[],jsonb,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
