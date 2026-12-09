-- Personas a las que se puede compartir (registradas y con el cifrado activado), para elegirlas de una lista.
create function public.list_share_candidates()
returns table (user_id uuid, email text, display_name text)
language sql stable security definer set search_path = '' as $$
  select a.user_id, a.email, a.display_name
  from public.accounts a
  where a.user_id <> (select auth.uid())
    and a.public_key is not null
  order by coalesce(a.display_name, a.email)
$$;

revoke execute on function public.list_share_candidates() from public, anon;
grant execute on function public.list_share_candidates() to authenticated;
