-- Only check-ins created with the new form are discoverable by the host's friends.
alter table public.visits add column allow_friend_join boolean not null default false;

create function public.joinable_meals(p_restaurant uuid)
returns table (visit_id uuid, visited_on date, host_name text)
language sql stable security definer set search_path = '' as $$
  select v.id, v.visited_on, p.nickname
  from public.visits v join public.profiles p on p.id = v.created_by
  where v.restaurant_id = p_restaurant and v.allow_friend_join
    and public.is_member() and public.are_friends(auth.uid(), v.created_by)
    and not public.is_visit_participant(v.id)
  order by v.visited_on desc, v.created_at desc
  limit 30;
$$;

create function public.join_meal(p_restaurant uuid, p_visit uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform v.id from public.visits v
  where v.id = p_visit and v.restaurant_id = p_restaurant and v.allow_friend_join
    and public.is_member() and public.are_friends(auth.uid(), v.created_by)
  for share;
  if not found then return false; end if;
  insert into public.visit_participants (visit_id, user_id, added_by)
  values (p_visit, auth.uid(), auth.uid()) on conflict do nothing;
  delete from public.wishlists where restaurant_id = p_restaurant and user_id = auth.uid();
  return true;
end;
$$;
revoke all on function public.joinable_meals(uuid), public.join_meal(uuid, uuid) from public, anon;
grant execute on function public.joinable_meals(uuid), public.join_meal(uuid, uuid) to authenticated;

-- A member-wide review and its dishes, photos and scores can be read before writing a review.
-- Other audiences keep the existing relationship and blind-review checks.
create or replace function public.can_view_review(p_review uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.reviews r where r.id = p_review and (
      r.user_id = auth.uid() or
      (public.can_view_content(r.user_id, r.visibility) and
       (r.visibility = 'all_members' or not public.is_blind_for(r.restaurant_id)))
    )
  );
$$;
alter policy "read visible reviews" on public.reviews using (public.can_view_review(id));
