-- Run against the local two-member preview after migrations. All sample rows roll back.
begin;
do $test$
declare
  host_id constant uuid := 'ee000000-0000-4000-a000-000000000001';
  friend_id constant uuid := 'ee000000-0000-4000-a000-000000000002';
  store_id uuid := gen_random_uuid();
  prior_store uuid := gen_random_uuid();
  visit_id uuid;
  current_store uuid;
  menu jsonb;
  feedback jsonb;
  saved record;
  result numeric;
  round_no integer;
begin
  insert into public.restaurants(id,place_provider,place_id,name,lat,lng,country_code)
    select id,'manual',id::text,'Taste test',30,118,'CN' from unnest(array[store_id, prior_store]) id;
  for round_no in 0..3 loop
    current_store := case when round_no in (1,2) then prior_store else store_id end;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',host_id)::text,true);
    visit_id := gen_random_uuid();
    select m.items into strict menu from public.save_meal_menu(current_store,null,visit_id,current_date,
      '[{"name":"焦糖布丁","source":"manual"},{"name":"麻辣牛肉","source":"manual"},{"name":"毛肚","source":"manual"}]') m;
    if menu->0->>'tasteKind' is distinct from 'sweet' or menu->1->>'tasteKind' is distinct from 'spicy'
        or menu->2->>'tasteKind' is distinct from 'seasoning' then raise exception 'unexpected dish classification'; end if;
    feedback := jsonb_build_array(
      jsonb_build_object('itemId',menu->0->>'id','kind','sweet','fit',1,'intensity',null),
      jsonb_build_object('itemId',menu->1->>'id','kind','spicy','fit',0,'intensity',2));
    select * into strict saved from public.submit_meal_with_tastes(gen_random_uuid(),current_store,visit_id,null,null,
      '{"taste":1,"value":1,"revisit":1}',null,'{}','[]',feedback);
    if saved.score <> 1 or (select count(*) from public.meal_dish_feedback f where f.review_id=saved.id) <> 2 then
      raise exception 'partial taste submission'; end if;
    if public.remove_shared_dish(current_store,visit_id,(menu->0->>'id')::bigint) <> 'reviewed' then
      raise exception 'removed a published taste'; end if;
    perform public.remove_shared_dish(current_store,visit_id,(menu->2->>'id')::bigint);
    if exists (select 1 from public.visit_items where id=(menu->2->>'id')::bigint) then
      raise exception 'unreviewed dish still present'; end if;
    select r.score into strict result from public.submit_meal_v2(gen_random_uuid(),current_store,visit_id,null,null,
      '{"taste":4,"value":4,"revisit":4}',null,'{}','[]','[]','{}','{"flavor":5,"environment":5,"service":5}') r;
    if result <> 1 then raise exception 'retry changed published score'; end if;
    if round_no < 3 then
      insert into public.visit_participants(visit_id,user_id) values(visit_id,friend_id);
      perform set_config('request.jwt.claims',jsonb_build_object('sub',friend_id)::text,true);
      perform public.submit_meal_with_tastes(gen_random_uuid(),current_store,visit_id,null,null,
        '{"taste":4,"value":4,"revisit":4}',null,'{}','[]',feedback);
    end if;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',host_id)::text,true);
    result := public.personal_meal_score(store_id);
    if (round_no < 2 and result is not null) or (round_no = 2 and result is distinct from 3.2) then
      raise exception 'unexpected personal estimate % in round %', result, round_no; end if;
  end loop;
  select meal_stars into strict result from public.restaurant_discovery_pins where id=store_id;
  if result is distinct from 2.8 then raise exception 'unexpected map rating %',result; end if;
  visit_id := gen_random_uuid();
  select * into strict saved from public.submit_meal_v2(gen_random_uuid(),store_id,null,visit_id,current_date,
    '{"taste":3,"value":3,"revisit":3}',null,'{}','[]','[]','{}','{"flavor":5,"environment":2,"service":4}');
  if saved.score is distinct from 3.6 or saved.scoring_version is distinct from 'V2' then
    raise exception 'unexpected V2 score'; end if;
  visit_id := gen_random_uuid();
  select * into strict saved from public.submit_meal_v3(gen_random_uuid(),store_id,null,visit_id,current_date,
    '{"satisfaction":3,"value":1,"revisit":3}',null,'{}','[]','[]','{}','{"flavor":5,"environment":5,"service":5}');
  if saved.score is distinct from 4.4 or saved.scoring_version is distinct from 'V3' then
    raise exception 'unexpected V3 score'; end if;
  visit_id := gen_random_uuid();
  select * into strict saved from public.submit_meal_v4(gen_random_uuid(),store_id,null,visit_id,current_date,
    '{"satisfaction":3,"value":1,"revisit":3}',null,'{}','[]','[]','{}','{"flavor":5,"environment":5,"service":5,"cleanliness":1}');
  if saved.score is distinct from 4.0 or saved.scoring_version is distinct from 'V4' then
    raise exception 'unexpected V4 score'; end if;
end;
$test$;
rollback;
