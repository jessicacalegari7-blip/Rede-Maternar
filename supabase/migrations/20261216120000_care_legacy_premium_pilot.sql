-- Pilot: honor the two confirmed legacy Premium profiles without creating financial records.
create or replace function public.search_premium_care_city(requested_city text, requested_uf text default '')
returns table(id uuid, full_name text, public_slug text, specialties text[], bio text, services jsonb)
language sql stable security definer set search_path='' as $$
  select p.id,p.full_name::text,p.public_slug,p.specialties,left(p.bio,1500),
    coalesce((select jsonb_agg(jsonb_build_object('name',s.name,'description',left(s.description,600),'modes',s.attendance_modes) order by s.id)
      from public.marketplace_services s where s.professional_profile_id=p.id and (requested_city<>'' or 'online'=any(s.attendance_modes))),'[]'::jsonb)
  from public.marketplace_professionals p
  where p.plan <> 'free'
    and (
      (select c.status='active' and c.valid_until>now() from public.premium_contracts c
       where c.professional_id=p.id order by c.activated_at desc,c.id desc limit 1)
      or (p.public_slug in ('jessicacalegaric0a16e','paulasimas')
          and not exists(select 1 from public.premium_contracts c where c.professional_id=p.id))
    )
    and ((requested_city='' and exists(select 1 from public.marketplace_services s where s.professional_profile_id=p.id and 'online'=any(s.attendance_modes)))
      or exists(select 1 from unnest(p.visibility_cities || array[p.city||', '||p.state_code]) as c(label)
      where translate(lower(trim(split_part(c.label,',',1))),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc')=translate(lower(trim(requested_city)),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc')
      and (requested_uf='' or upper(trim(split_part(c.label,',',2)))=upper(requested_uf))))
  order by p.full_name,p.id
$$;
revoke all on function public.search_premium_care_city(text,text) from public;
grant execute on function public.search_premium_care_city(text,text) to anon, authenticated;
notify pgrst,'reload schema';
