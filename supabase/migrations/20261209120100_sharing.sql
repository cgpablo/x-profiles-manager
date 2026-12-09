-- RP Buddy: compartir perfiles en solo lectura, con caducidad.
-- El dueño re-envuelve las claves de los elementos con la clave pública del destinatario (sealed box),
-- así que el servidor nunca ve contraseñas ni passphrases.

create type public.share_status as enum ('pending', 'accepted');

create table public.profile_shares (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  profile_id   uuid not null,
  status       public.share_status not null default 'pending',
  expires_at   timestamptz,                -- null = para siempre
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, owner_id),
  unique (profile_id, recipient_id),
  check (owner_id <> recipient_id),
  foreign key (profile_id, owner_id) references public.profiles (id, user_id) on delete cascade
);

create table public.password_shares (
  share_id          uuid not null,
  owner_id          uuid not null,
  password_id       uuid not null,
  sealed_item_key   text not null,         -- clave del elemento sellada con la clave pública del destinatario
  created_at        timestamptz not null default now(),
  primary key (share_id, password_id),
  foreign key (share_id, owner_id) references public.profile_shares (id, owner_id) on delete cascade,
  foreign key (password_id, owner_id) references public.passwords (id, user_id) on delete cascade
);

create table public.mail_shares (
  share_id          uuid not null,
  owner_id          uuid not null,
  mail_id           uuid not null,
  sealed_item_key   text not null,
  created_at        timestamptz not null default now(),
  primary key (share_id, mail_id),
  foreign key (share_id, owner_id) references public.profile_shares (id, owner_id) on delete cascade,
  foreign key (mail_id, owner_id) references public.mails (id, user_id) on delete cascade
);

create index on public.profile_shares (recipient_id);
create index on public.profile_shares (profile_id);
create index on public.profile_shares (expires_at) where expires_at is not null;
create index on public.password_shares (password_id);
create index on public.mail_shares (mail_id);

-- ───────────────────────── Funciones de acceso ─────────────────────────
-- security definer + search_path vacío: evitan recursión de RLS entre tablas.

create function public.is_profile_shared_with_me(p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profile_shares s
    where s.profile_id = p_profile
      and s.recipient_id = (select auth.uid())
      and (s.expires_at is null or s.expires_at > now())
  )
$$;

create function public.is_password_shared_with_me(p_password uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.password_shares ps
    join public.profile_shares s on s.id = ps.share_id
    where ps.password_id = p_password
      and s.recipient_id = (select auth.uid())
      and (s.expires_at is null or s.expires_at > now())
  )
$$;

create function public.is_mail_shared_with_me(p_mail uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.mail_shares ms
    join public.profile_shares s on s.id = ms.share_id
    where ms.mail_id = p_mail
      and s.recipient_id = (select auth.uid())
      and (s.expires_at is null or s.expires_at > now())
  )
$$;

create function public.is_share_mine_as_recipient(p_share uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profile_shares s
    where s.id = p_share
      and s.recipient_id = (select auth.uid())
      and (s.expires_at is null or s.expires_at > now())
  )
$$;

create function public.has_share_with(p_other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profile_shares s
    where (s.owner_id = (select auth.uid()) and s.recipient_id = p_other)
       or (s.recipient_id = (select auth.uid()) and s.owner_id = p_other
           and (s.expires_at is null or s.expires_at > now()))
  )
$$;

-- El destinatario solo puede aceptar; no puede cambiar la caducidad.
create function public.accept_share(p_share uuid) returns void
language sql security definer set search_path = '' as $$
  update public.profile_shares
     set status = 'accepted', updated_at = now()
   where id = p_share
     and recipient_id = (select auth.uid())
     and (expires_at is null or expires_at > now())
$$;

-- Busca a un usuario por correo para compartirle algo. Solo devuelve lo mínimo.
create function public.find_user_for_share(p_email text)
returns table (user_id uuid, display_name text, public_key text)
language sql stable security definer set search_path = '' as $$
  select a.user_id, a.display_name, a.public_key
  from public.accounts a
  where a.email = lower(p_email)
    and a.user_id <> (select auth.uid())
    and a.public_key is not null
$$;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_profile_shared_with_me(uuid), public.is_password_shared_with_me(uuid),
  public.is_mail_shared_with_me(uuid), public.is_share_mine_as_recipient(uuid),
  public.has_share_with(uuid), public.accept_share(uuid), public.find_user_for_share(text)
  to authenticated;

-- ───────────────────────── RLS de los compartidos ─────────────────────────

alter table public.profile_shares enable row level security;
alter table public.password_shares enable row level security;
alter table public.mail_shares enable row level security;

create policy owner_all on public.profile_shares for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy recipient_read on public.profile_shares for select to authenticated
  using (recipient_id = (select auth.uid()) and (expires_at is null or expires_at > now()));
create policy recipient_leave on public.profile_shares for delete to authenticated
  using (recipient_id = (select auth.uid()));

create policy owner_all on public.password_shares for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy recipient_read on public.password_shares for select to authenticated
  using (public.is_share_mine_as_recipient(share_id));

create policy owner_all on public.mail_shares for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy recipient_read on public.mail_shares for select to authenticated
  using (public.is_share_mine_as_recipient(share_id));

-- Lectura de lo compartido en las tablas de datos (solo SELECT: el destinatario nunca escribe).
create policy shared_read on public.profiles for select to authenticated
  using (public.is_profile_shared_with_me(id));
create policy shared_read on public.profile_fc_links for select to authenticated
  using (public.is_profile_shared_with_me(profile_id));
create policy shared_read on public.passwords for select to authenticated
  using (public.is_password_shared_with_me(id));
create policy shared_read on public.mails for select to authenticated
  using (public.is_mail_shared_with_me(id));

-- Ver nombre y clave pública de la otra parte de un compartido.
create policy counterpart_read on public.accounts for select to authenticated
  using (public.has_share_with(user_id));

revoke all on public.profile_shares, public.password_shares, public.mail_shares from anon;
grant select, insert, update, delete on public.profile_shares, public.password_shares, public.mail_shares to authenticated;
