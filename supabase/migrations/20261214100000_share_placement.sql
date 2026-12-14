-- RP Buddy: dónde coloca el destinatario un perfil compartido (carpeta y orden), para que se sincronice entre sus dispositivos.
-- Solo el destinatario puede cambiarlo, y solo estas dos columnas (por eso va en una función y no en una política de UPDATE).

alter table public.profile_shares
  add column recipient_folder_id uuid,
  add column recipient_sort_order integer;

create function public.set_share_placement(p_share_id uuid, p_folder_id uuid, p_sort_order integer)
returns void
language sql security definer set search_path = '' as $$
  update public.profile_shares
  set recipient_folder_id = p_folder_id, recipient_sort_order = p_sort_order
  where id = p_share_id and recipient_id = (select auth.uid())
$$;

revoke execute on function public.set_share_placement(uuid, uuid, integer) from public, anon;
grant execute on function public.set_share_placement(uuid, uuid, integer) to authenticated;
