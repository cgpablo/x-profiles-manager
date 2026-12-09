-- RP Buddy: enlaces personalizados de la barra lateral (Freedcamp y los que añada el usuario).
-- El orden y la visibilidad de los demás elementos siguen en user_sidebar_items / user_settings; el orden de un
-- enlace es su `id` dentro de user_sidebar_items.item_key.

create table public.user_sidebar_links (
  user_id           uuid not null references auth.users (id) on delete cascade,
  id                text not null check (char_length(id) between 1 and 64),  -- 'freedcamp' o un uuid
  label             text not null check (char_length(label) between 1 and 30),
  url               text not null check (url ~* '^https?://'),
  visible           boolean not null default true,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  primary key (user_id, id)
);

create index on public.user_sidebar_links (user_id, updated_at);

create trigger sync_guard before insert or update on public.user_sidebar_links
  for each row execute function public.sync_guard();

alter table public.user_sidebar_links enable row level security;
create policy own_rows on public.user_sidebar_links for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.user_sidebar_links from anon;
grant select, insert, update, delete on public.user_sidebar_links to authenticated;

-- Quien ya tenía Freedcamp activado lo conserva como enlace (los que lo tenían oculto lo reciben por defecto, oculto)
insert into public.user_sidebar_links (user_id, id, label, url, visible)
select user_id, 'freedcamp', 'Freedcamp', 'https://freedcamp.com/dashboard', true
from public.user_settings
where show_freedcamp
on conflict do nothing;

alter publication supabase_realtime add table public.user_sidebar_links;
