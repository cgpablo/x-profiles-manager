-- RP Buddy: Storage para imágenes de perfil y limpieza programada.

-- ───────────────────────── Storage ─────────────────────────
-- Ruta de los objetos: {user_id}/{profile_id}.{ext}

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-images', 'profile-images', false, 5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
on conflict (id) do nothing;

create policy "profile images: owner full access" on storage.objects
  for all to authenticated
  using (bucket_id = 'profile-images' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'profile-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

create function public.can_read_shared_image(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles p
    join public.profile_shares s on s.profile_id = p.id
    where p.image_path = p_path
      and s.recipient_id = (select auth.uid())
      and (s.expires_at is null or s.expires_at > now())
  )
$$;
revoke execute on function public.can_read_shared_image(text) from public, anon;
grant execute on function public.can_read_shared_image(text) to authenticated;

create policy "profile images: shared read" on storage.objects
  for select to authenticated
  using (bucket_id = 'profile-images' and public.can_read_shared_image(name));

-- ───────────────────────── Limpieza programada (pg_cron) ─────────────────────────

create extension if not exists pg_cron with schema pg_catalog;

-- Compartidos caducados: se borran junto con las claves selladas (cascada).
select cron.schedule(
  'rpbuddy-purge-expired-shares', '17 3 * * *',
  $$ delete from public.profile_shares where expires_at is not null and expires_at < now() $$
);

-- Marcas de borrado antiguas: ya han tenido tiempo de propagarse a todos los dispositivos.
select cron.schedule(
  'rpbuddy-purge-tombstones', '37 3 * * *',
  $$
    delete from public.profile_device_extensions where deleted_at < now() - interval '90 days';
    delete from public.profile_passwords         where deleted_at < now() - interval '90 days';
    delete from public.profile_mails             where deleted_at < now() - interval '90 days';
    delete from public.profile_fc_links          where deleted_at < now() - interval '90 days';
    delete from public.post_drafts               where deleted_at < now() - interval '90 days';
    delete from public.user_sidebar_items        where deleted_at < now() - interval '90 days';
    delete from public.profiles                  where deleted_at < now() - interval '90 days';
    delete from public.folders                   where deleted_at < now() - interval '90 days';
    delete from public.passwords                 where deleted_at < now() - interval '90 days';
    delete from public.mails                     where deleted_at < now() - interval '90 days';
    delete from public.devices                   where deleted_at < now() - interval '90 days';
  $$
);

-- Las tablas nuevas no deben quedar abiertas al rol anónimo.
revoke all on all tables in schema public from anon;
