-- RP Buddy: etiqueta (:) / :() que el destinatario da a un perfil compartido, sincronizada entre sus dispositivos.

alter table public.profile_shares add column recipient_label public.profile_label not null default 'active';

drop function public.set_share_placement(uuid, uuid, integer);

create function public.set_share_placement(p_share_id uuid, p_folder_id uuid, p_sort_order integer, p_label public.profile_label default 'active')
returns void
language sql security definer set search_path = '' as $$
  update public.profile_shares
  set recipient_folder_id = p_folder_id, recipient_sort_order = p_sort_order, recipient_label = p_label
  where id = p_share_id and recipient_id = (select auth.uid())
$$;

revoke execute on function public.set_share_placement(uuid, uuid, integer, public.profile_label) from public, anon;
grant execute on function public.set_share_placement(uuid, uuid, integer, public.profile_label) to authenticated;
