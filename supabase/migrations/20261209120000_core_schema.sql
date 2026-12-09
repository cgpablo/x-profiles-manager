-- RP Buddy: esquema base (cuentas, dispositivos, ajustes, carpetas, perfiles, contraseñas, correos, borradores).
-- Sincronización "el último cambio gana": cada fila lleva client_updated_at (momento de la edición en el
-- dispositivo) y updated_at (reloj del servidor, usado como cursor de descarga).

-- ───────────────────────── Tipos ─────────────────────────

create type public.profile_label     as enum ('active', 'inactive');
create type public.fc_link_kind      as enum ('ig', 'x', 'sc');
create type public.browser_engine    as enum ('chromium', 'gecko');
create type public.theme_preference  as enum ('system', 'light', 'dark', 'dim');
create type public.window_layout     as enum ('floating', 'tiled');
create type public.focus_method      as enum ('auto', 'winapi', 'cdp');
create type public.extension_kind    as enum ('ublock_origin_lite', 'twitter_control');
create type public.device_platform   as enum ('macos', 'windows', 'linux', 'android');

-- ───────────────────────── Funciones comunes ─────────────────────────

-- Último cambio gana: ignora (sin error) una escritura más antigua que la ya guardada.
create function public.sync_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.client_updated_at < old.client_updated_at then
      return null;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ───────────────────────── Acceso restringido ─────────────────────────

create table public.allowed_emails (
  email text primary key check (email = lower(email))
);
alter table public.allowed_emails enable row level security;
-- Sin políticas: solo accesible con el rol postgres / service_role.

create function public.enforce_allowed_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.allowed_emails where email = lower(new.email)) then
    raise exception 'Este correo no tiene acceso a RP Buddy' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger enforce_allowed_email
  before insert on auth.users
  for each row execute function public.enforce_allowed_email();

-- ───────────────────────── Cuentas ─────────────────────────

create table public.accounts (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  email        text not null,
  display_name text,
  public_key   text,                       -- clave pública X25519 (base64) para recibir compartidos
  created_at   timestamptz not null default now()
);

create table public.user_settings (
  user_id                 uuid primary key references auth.users (id) on delete cascade,
  theme                   public.theme_preference not null default 'dim',
  backup_icons            boolean not null default false,
  show_password_manager   boolean not null default false,
  show_mail_manager       boolean not null default false,
  show_character_hub      boolean not null default false,
  show_freedcamp          boolean not null default false,
  show_dashboard          boolean not null default true,
  show_post_helper        boolean not null default true,
  show_directory          boolean not null default false,
  ext_ublock_origin_lite  boolean not null default false,
  ext_twitter_control     boolean not null default false,
  created_at              timestamptz not null default now(),
  client_updated_at       timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

create table public.user_sidebar_items (
  user_id           uuid not null references auth.users (id) on delete cascade,
  item_key          text not null,
  position          integer not null,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  primary key (user_id, item_key)
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.accounts (user_id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'));
  insert into public.user_settings (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Claves de cifrado extremo a extremo. Todo lo que contiene está ya cifrado en el cliente.
create table public.user_keys (
  user_id                 uuid primary key references auth.users (id) on delete cascade,
  kdf_algo                text not null default 'argon2id',
  kdf_salt                text not null,
  kdf_memory_kib          integer not null,
  kdf_iterations          integer not null,
  kdf_parallelism         integer not null,
  wrapped_dek             text not null,   -- clave de datos envuelta con la passphrase
  dek_nonce               text not null,
  recovery_wrapped_dek    text not null,   -- misma clave envuelta con la clave de recuperación
  recovery_nonce          text not null,
  wrapped_private_key     text not null,   -- clave privada X25519 cifrada con la clave de datos
  private_key_nonce       text not null,
  key_version             smallint not null default 1,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- ───────────────────────── Dispositivos ─────────────────────────

create table public.devices (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  name              text not null,
  platform          public.device_platform not null,
  last_seen_at      timestamptz,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  unique (id, user_id)
);

create table public.device_settings (
  device_id                uuid primary key,
  user_id                  uuid not null,
  browser_engine           public.browser_engine not null default 'chromium',
  chrome_path              text,
  edge_path                text,
  gecko_path               text,
  profiles_dir             text,
  window_layout            public.window_layout,
  auto_launch_on_startup   boolean not null default false,
  enable_focus_windows     boolean,
  developer_mode           boolean not null default false,
  focus_method_windows     public.focus_method,
  debug_mode               boolean not null default false,
  created_at               timestamptz not null default now(),
  client_updated_at        timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  foreign key (device_id, user_id) references public.devices (id, user_id) on delete cascade
);

-- ───────────────────────── Carpetas ─────────────────────────

create table public.folders (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  name              text not null,
  color             text not null,
  icon              text not null,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  unique (id, user_id)
);

-- ───────────────────────── Contraseñas y correos (cifrados) ─────────────────────────

create table public.passwords (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  name              text not null,
  ciphertext        text not null,         -- AES-256-GCM con la clave del elemento
  nonce             text not null,
  wrapped_item_key  text not null,         -- clave del elemento envuelta con la clave de datos
  item_key_nonce    text not null,
  enc_version       smallint not null default 1,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  unique (id, user_id)
);

create table public.mails (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  email_ciphertext  text not null,
  nonce             text not null,
  wrapped_item_key  text not null,
  item_key_nonce    text not null,
  enc_version       smallint not null default 1,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  unique (id, user_id)
);

-- ───────────────────────── Perfiles ─────────────────────────

create table public.profiles (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  name              text not null,
  color             text not null,
  icon              text not null,
  image_path        text,                  -- ruta del objeto en Storage: {user_id}/{profile_id}.ext
  x_account         text,
  folder_id         uuid,
  sort_order        integer,
  starred           boolean not null default false,
  label             public.profile_label not null default 'active',
  locked            boolean not null default true,
  directory_url     text,                  -- enlace (p. ej. carpeta de Drive) válido en cualquier dispositivo
  pin_password_id   uuid,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  unique (id, user_id),
  foreign key (folder_id, user_id) references public.folders (id, user_id) on delete set null (folder_id),
  foreign key (pin_password_id, user_id) references public.passwords (id, user_id) on delete set null (pin_password_id)
);

create table public.profile_fc_links (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null,
  profile_id        uuid not null,
  kind              public.fc_link_kind not null,
  value             text not null,         -- usuario (ig, x) o texto del enlace (sc)
  url               text,
  position          integer not null default 0,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  foreign key (profile_id, user_id) references public.profiles (id, user_id) on delete cascade,
  check (kind <> 'sc' or url is not null)
);

create table public.profile_passwords (
  user_id           uuid not null,
  profile_id        uuid not null,
  password_id       uuid not null,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  primary key (profile_id, password_id),
  foreign key (profile_id, user_id) references public.profiles (id, user_id) on delete cascade,
  foreign key (password_id, user_id) references public.passwords (id, user_id) on delete cascade
);

create table public.profile_mails (
  user_id           uuid not null,
  profile_id        uuid not null,
  mail_id           uuid not null,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  primary key (profile_id, mail_id),
  foreign key (profile_id, user_id) references public.profiles (id, user_id) on delete cascade,
  foreign key (mail_id, user_id) references public.mails (id, user_id) on delete cascade
);

-- Estado de un perfil que solo tiene sentido en un dispositivo concreto.
create table public.profile_device_state (
  profile_id               uuid not null,
  device_id                uuid not null,
  user_id                  uuid not null,
  directory_path           text,
  last_accessed_at         timestamptz,
  x_logged_in              boolean,
  x_login_checked_at       timestamptz,
  auto_login_clicked_at    timestamptz,
  extensions_prompt_shown  boolean not null default false,
  created_at               timestamptz not null default now(),
  client_updated_at        timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  primary key (profile_id, device_id),
  foreign key (profile_id, user_id) references public.profiles (id, user_id) on delete cascade,
  foreign key (device_id, user_id) references public.devices (id, user_id) on delete cascade
);

create table public.profile_device_extensions (
  profile_id        uuid not null,
  device_id         uuid not null,
  user_id           uuid not null,
  extension         public.extension_kind not null,
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  primary key (profile_id, device_id, extension),
  foreign key (profile_id, user_id) references public.profiles (id, user_id) on delete cascade,
  foreign key (device_id, user_id) references public.devices (id, user_id) on delete cascade
);

-- ───────────────────────── Borradores del Post Helper ─────────────────────────

create table public.post_drafts (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  profile_id        uuid,
  title             text,
  body              text not null default '',
  separator         text,
  marker            text,
  post_limit        integer check (post_limit is null or post_limit > 0),
  created_at        timestamptz not null default now(),
  client_updated_at timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  foreign key (profile_id, user_id) references public.profiles (id, user_id) on delete set null (profile_id)
);

-- ───────────────────────── Índices ─────────────────────────

create index on public.devices (user_id, updated_at);
create index on public.folders (user_id, updated_at);
create index on public.passwords (user_id, updated_at);
create index on public.mails (user_id, updated_at);
create index on public.profiles (user_id, updated_at);
create index on public.profiles (folder_id);
create index on public.profile_fc_links (user_id, updated_at);
create index on public.profile_fc_links (profile_id);
create index on public.profile_passwords (user_id, updated_at);
create index on public.profile_passwords (password_id);
create index on public.profile_mails (user_id, updated_at);
create index on public.profile_mails (mail_id);
create index on public.profile_device_state (user_id, updated_at);
create index on public.profile_device_state (device_id);
create index on public.profile_device_extensions (user_id, updated_at);
create index on public.profile_device_extensions (device_id);
create index on public.device_settings (user_id, updated_at);
create index on public.user_settings (user_id, updated_at);
create index on public.user_sidebar_items (user_id, updated_at);
create index on public.post_drafts (user_id, updated_at);
create index on public.post_drafts (profile_id);

-- ───────────────────────── Triggers de sincronización ─────────────────────────

do $$
declare t text;
begin
  foreach t in array array[
    'devices','device_settings','folders','passwords','mails','profiles','profile_fc_links',
    'profile_passwords','profile_mails','profile_device_state','profile_device_extensions',
    'post_drafts','user_settings','user_sidebar_items'
  ] loop
    execute format('create trigger sync_guard before insert or update on public.%I
                    for each row execute function public.sync_guard()', t);
  end loop;
end $$;

-- ───────────────────────── RLS: cada usuario solo ve lo suyo ─────────────────────────

do $$
declare t text;
begin
  foreach t in array array[
    'devices','device_settings','folders','passwords','mails','profiles','profile_fc_links',
    'profile_passwords','profile_mails','profile_device_state','profile_device_extensions',
    'post_drafts','user_settings','user_sidebar_items','user_keys'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy own_rows on public.%I for all to authenticated
                    using (user_id = (select auth.uid()))
                    with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

alter table public.accounts enable row level security;
create policy own_account_read on public.accounts for select to authenticated
  using (user_id = (select auth.uid()));
create policy own_account_update on public.accounts for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ───────────────────────── Privilegios ─────────────────────────

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on public.allowed_emails from authenticated;
revoke insert, delete on public.accounts from authenticated;
revoke update on public.accounts from authenticated;
grant update (display_name, public_key) on public.accounts to authenticated;
