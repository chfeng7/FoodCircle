begin;
create function public.submit_meal_v4(
  p_review_id uuid,p_restaurant_id uuid,p_visit_id uuid,p_new_visit_id uuid,p_visited_on date,
  p_answers jsonb,p_comment text,p_heart_ids bigint[],p_photos jsonb,p_tastes jsonb,p_dish_scores jsonb,p_dimensions jsonb
) returns table(id uuid,visit_id uuid,score numeric,scoring_version text)
language plpgsql security definer set search_path='' as $$
declare
  meal public.visits;
  saved record;
  questions constant jsonb := $questions$
[{"id":"satisfaction","weight":30,"prompt":{"zh":"这餐吃得满意吗？","en":"How satisfied were you?"},"options":[{"id":1,"points":10,"label":{"zh":"不满意","en":"Dissatisfied"}},{"id":2,"points":30,"label":{"zh":"一般","en":"Okay"}},{"id":3,"points":50,"label":{"zh":"满意","en":"Satisfied"}}]},
{"id":"value","weight":15,"prompt":{"zh":"这餐花得值吗？","en":"Was this meal worth the price?"},"options":[{"id":1,"points":10,"label":{"zh":"不太值","en":"Poor value"}},{"id":2,"points":30,"label":{"zh":"还行","en":"Fair value"}},{"id":3,"points":50,"label":{"zh":"值得","en":"Good value"}}]},
{"id":"revisit","weight":15,"prompt":{"zh":"下次还想来吗？","en":"Would you come back?"},"options":[{"id":1,"points":10,"label":{"zh":"不想来","en":"No"}},{"id":2,"points":30,"label":{"zh":"都可以","en":"Either way"}},{"id":3,"points":50,"label":{"zh":"还想来","en":"Yes"}}]}]
$questions$;
  dimensions constant jsonb := '[
    {"id":"flavor","weight":10,"label":{"zh":"口味","en":"Flavor"}},
    {"id":"environment","weight":10,"label":{"zh":"环境","en":"Atmosphere"}},
    {"id":"service","weight":10,"label":{"zh":"服务","en":"Service"}},
    {"id":"cleanliness","weight":10,"label":{"zh":"卫生","en":"Cleanliness"}}
  ]';
  weighted_points numeric;
begin
  meal := private.resolve_meal_visit(p_restaurant_id,p_visit_id,p_new_visit_id,p_visited_on);
  return query select r.id,r.visit_id,r.score,r.scoring_version from public.meal_reviews r
    where r.visit_id=meal.id and r.user_id=auth.uid();
  if found then return; end if;
  if jsonb_typeof(p_answers) is distinct from 'object' or p_answers - array['satisfaction','value','revisit'] <> '{}'::jsonb
    or exists(select 1 from jsonb_array_elements(questions) q where
      coalesce(p_answers->(q->>'id'),'null'::jsonb) not in ('1','2','3')) then
    raise exception 'invalid V4 answers' using errcode='22023';
  end if;
  if jsonb_typeof(p_dimensions) is distinct from 'object'
    or p_dimensions - array['flavor','environment','service','cleanliness'] <> '{}'::jsonb
    or exists(select 1 from jsonb_array_elements(dimensions) d where
      coalesce(p_dimensions->(d->>'id'),'null'::jsonb) not in ('1','2','3','4','5')) then
    raise exception 'invalid V4 star ratings' using errcode='22023';
  end if;
  select * into strict saved from public.submit_scored_meal(p_review_id,p_restaurant_id,meal.id,null,null,
    (p_answers - 'satisfaction') || jsonb_build_object('taste',p_answers->'satisfaction'),
    p_comment,p_heart_ids,p_photos,p_tastes,p_dish_scores);
  select sum((q->>'weight')::int * (q->'options'->((p_answers->>(q->>'id'))::int-1)->>'points')::int)
    into weighted_points from jsonb_array_elements(questions) q;
  select weighted_points + sum((d->>'weight')::int * (p_dimensions->>(d->>'id'))::int * 10) into weighted_points
    from jsonb_array_elements(dimensions) d;
  return query update public.meal_reviews r set scoring_version='V4',answers=p_answers,dimension_stars=p_dimensions,
    questionnaire_snapshot=r.questionnaire_snapshot || jsonb_build_object('version','V4','questions',questions,'dimensions',dimensions,'starRange',jsonb_build_array(1,5)),
    score=round(weighted_points/100)/10 where r.id=saved.id returning r.id,r.visit_id,r.score,r.scoring_version;
end;
$$;
revoke all on function public.submit_meal_v4(uuid,uuid,uuid,uuid,date,jsonb,text,bigint[],jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.submit_meal_v4(uuid,uuid,uuid,uuid,date,jsonb,text,bigint[],jsonb,jsonb,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
