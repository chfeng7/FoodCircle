-- Only the creator can remove a place. Keep other members' activity intact,
-- including rows the creator cannot see through ordinary review/wishlist RLS.
begin;
create or replace function public.remove_own_restaurant(p_restaurant uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  actor uuid := auth.uid();
  photo_paths jsonb;
begin
  if actor is null then return '{"status":"unavailable"}'::jsonb; end if;
  perform 1 from public.restaurants where id = p_restaurant and created_by = actor for update;
  if not found then return '{"status":"unavailable"}'::jsonb; end if;

  -- FK writes take key-share locks. Lock children before checking their dependents too.
  perform 1 from public.visits where restaurant_id = p_restaurant order by id for update;
  perform 1 from public.dishes where restaurant_id = p_restaurant order by id for update;
  perform 1 from public.reviews where restaurant_id = p_restaurant order by id for update;
  if exists (select 1 from public.reviews where restaurant_id = p_restaurant and user_id <> actor)
    or exists (select 1 from public.wishlists where restaurant_id = p_restaurant and user_id <> actor)
    or exists (select 1 from public.visits where restaurant_id = p_restaurant and created_by <> actor)
    or exists (select 1 from public.visit_participants vp join public.visits v on v.id = vp.visit_id
               where v.restaurant_id = p_restaurant and vp.user_id <> actor)
    or exists (select 1 from public.visit_items vi join public.visits v on v.id = vi.visit_id
               where v.restaurant_id = p_restaurant and vi.created_by is distinct from actor)
    or exists (select 1 from public.restaurant_food_categories where restaurant_id = p_restaurant and tagged_by is distinct from actor)
    or exists (select 1 from public.dishes where restaurant_id = p_restaurant and created_by is distinct from actor)
    or exists (select 1 from public.dish_food_categories dc join public.dishes d on d.id = dc.dish_id
               where d.restaurant_id = p_restaurant and dc.tagged_by is distinct from actor)
    or exists (select 1 from public.meetup_requests where restaurant_id = p_restaurant)
  then return '{"status":"shared"}'::jsonb; end if;

  select coalesce(jsonb_agg(p.storage_path), '[]'::jsonb) into photo_paths
  from public.photos p join public.reviews r on r.id = p.review_id
  where r.restaurant_id = p_restaurant and p.user_id = actor and split_part(p.storage_path, '/', 1) = actor::text;
  delete from public.restaurants where id = p_restaurant and created_by = actor;
  return jsonb_build_object('status', 'removed', 'photoPaths', photo_paths);
end;
$function$;
revoke all on function public.remove_own_restaurant(uuid) from public, anon;
grant execute on function public.remove_own_restaurant(uuid) to authenticated;
commit;
