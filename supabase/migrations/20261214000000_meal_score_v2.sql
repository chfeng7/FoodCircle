begin;
alter table public.meal_reviews add column dimension_stars jsonb;

create function public.submit_meal_v2(
  p_review_id uuid,p_restaurant_id uuid,p_visit_id uuid,p_new_visit_id uuid,p_visited_on date,
  p_answers jsonb,p_comment text,p_heart_ids bigint[],p_photos jsonb,p_tastes jsonb,p_dish_scores jsonb,p_dimensions jsonb
) returns table(id uuid,visit_id uuid,score numeric,scoring_version text)
language plpgsql security definer set search_path='' as $$
declare
  meal public.visits;
  saved record;
  snapshot jsonb;
  dimensions constant jsonb := '[
    {"id":"flavor","weight":10,"label":{"zh":"口味","en":"Flavor"}},
    {"id":"environment","weight":15,"label":{"zh":"环境","en":"Atmosphere"}},
    {"id":"service","weight":15,"label":{"zh":"服务","en":"Service"}}
  ]';
  star_points numeric;
  question_points numeric;
begin
  meal := private.resolve_meal_visit(p_restaurant_id,p_visit_id,p_new_visit_id,p_visited_on);
  return query select r.id,r.visit_id,r.score,r.scoring_version from public.meal_reviews r
    where r.visit_id=meal.id and r.user_id=auth.uid();
  if found then return; end if;
  if jsonb_typeof(p_dimensions) is distinct from 'object'
     or p_dimensions - array['flavor','environment','service'] <> '{}'::jsonb
     or exists(select 1 from jsonb_array_elements(dimensions) d where
       coalesce(p_dimensions->(d->>'id'),'null'::jsonb) not in ('1','2','3','4','5')) then
    raise exception 'invalid meal dimensions' using errcode='22023';
  end if;
  select * into strict saved from public.submit_scored_meal(p_review_id,p_restaurant_id,meal.id,null,null,
    p_answers,p_comment,p_heart_ids,p_photos,p_tastes,p_dish_scores);

  select jsonb_build_object('version','V2','dimensions',dimensions,'starRange',jsonb_build_array(1,5),
    'questions',jsonb_agg(q || jsonb_build_object('weight',(q->>'weight')::int * 60 / 100) order by pos))
    into snapshot from jsonb_array_elements(private.meal_questionnaire_v1()->'questions') with ordinality question(q,pos);
  select sum((q->>'weight')::int * (q->'options'->((p_answers->>(q->>'id'))::int-1)->>'points')::int)
    into question_points from jsonb_array_elements(snapshot->'questions') q;
  select sum((d->>'weight')::int * (p_dimensions->>(d->>'id'))::int * 10)
    into star_points from jsonb_array_elements(dimensions) d;
  return query update public.meal_reviews r set scoring_version='V2',questionnaire_snapshot=snapshot,
    dimension_stars=p_dimensions,score=round((question_points+star_points)/100)/10 where r.id=saved.id
    returning r.id,r.visit_id,r.score,r.scoring_version;
end;
$$;
revoke all on function public.submit_meal_v2(uuid,uuid,uuid,uuid,date,jsonb,text,bigint[],jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.submit_meal_v2(uuid,uuid,uuid,uuid,date,jsonb,text,bigint[],jsonb,jsonb,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
