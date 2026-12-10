-- RP Buddy: notificaciones pendientes de cada perfil. Un dispositivo que tiene el perfil abierto cuenta las notificaciones
-- (el número que X pone en el título de la pestaña) y los demás dispositivos de la cuenta las ven en sus tarjetas.
-- `observed_at` es cuándo se vio ese número: pasado un tiempo sin renovarse se enseña como desfasado.

create table public.profile_notifications (
  profile_id        uuid primary key,
  user_id           uuid not null,
  notif_count       integer not null default 0 check (notif_count between 0 and 9999),
  observed_at       timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  foreign key (profile_id, user_id) references public.profiles (id, user_id) on delete cascade
);

create index on public.profile_notifications (user_id, updated_at);

create trigger sync_guard before insert or update on public.profile_notifications
  for each row execute function public.sync_guard();

alter table public.profile_notifications enable row level security;
create policy own_rows on public.profile_notifications for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.profile_notifications from anon;
grant select, insert, update, delete on public.profile_notifications to authenticated;

alter publication supabase_realtime add table public.profile_notifications;
