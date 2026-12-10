begin;

-- Leave the legacy ten-point columns intact. A star score has its own scale.
create view public.restaurant_discovery_pins with (security_invoker = true) as
select p.*, m.avg_score as meal_stars, coalesce(m.review_count, 0) as meal_review_count
from public.restaurant_pins p left join public.meal_score_summary m on m.restaurant_id = p.id;

grant select on public.restaurant_discovery_pins to authenticated;

-- Keep the existing deletion checks for all historical activity. If they reject a
-- deletion, roll back the removal of the creator's meal reviews as well.
alter function public.remove_own_restaurant(uuid) rename to remove_own_restaurant_before_meals;
revoke all on function public.remove_own_restaurant_before_meals(uuid) from public, anon, authenticated;

create function public.remove_own_restaurant(p_restaurant uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  photo_paths jsonb;
  outcome jsonb;
begin
  perform 1 from public.restaurants where id = p_restaurant and created_by = actor for update;
  if not found then return '{"status":"unavailable"}'::jsonb; end if;
  perform 1 from public.visits where restaurant_id = p_restaurant order by id for update;
  if exists (select 1 from public.meal_reviews where restaurant_id = p_restaurant and user_id <> actor)
    then return '{"status":"shared"}'::jsonb; end if;

  select coalesce(jsonb_agg(photo->>'path'), '[]'::jsonb) into photo_paths
  from public.meal_reviews r cross join lateral jsonb_array_elements(r.photos) photo
  where r.restaurant_id = p_restaurant and r.user_id = actor;
  begin
    delete from public.meal_reviews where restaurant_id = p_restaurant and user_id = actor;
    outcome := public.remove_own_restaurant_before_meals(p_restaurant);
    if outcome->>'status' <> 'removed' then raise sqlstate 'FC001'; end if;
  exception when sqlstate 'FC001' then
    return outcome;
  end;
  return jsonb_set(outcome, '{photoPaths}', (outcome->'photoPaths') || photo_paths);
end;
$$;
revoke all on function public.remove_own_restaurant(uuid) from public, anon;
grant execute on function public.remove_own_restaurant(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
