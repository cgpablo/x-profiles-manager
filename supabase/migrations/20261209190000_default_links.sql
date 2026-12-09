-- RP Buddy: la app no trae enlaces en la barra lateral. Quien administra puede dejar enlaces preparados para un
-- correo concreto; se copian a su cuenta cuando se registra. Se gestiona solo con SQL (sin políticas RLS: ni
-- los usuarios ni la app pueden leerla ni escribirla).

create table public.account_default_links (
  email   text not null check (email = lower(email)),
  id      text not null check (char_length(id) between 1 and 64),
  label   text not null check (char_length(label) between 1 and 30),
  url     text not null check (url ~* '^https?://'),
  visible boolean not null default true,
  primary key (email, id)
);

alter table public.account_default_links enable row level security;
revoke all on public.account_default_links from anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.accounts (user_id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'));
  insert into public.user_settings (user_id) values (new.id);
  insert into public.user_sidebar_links (user_id, id, label, url, visible)
  select new.id, d.id, d.label, d.url, d.visible
  from public.account_default_links d
  where d.email = lower(new.email)
  on conflict do nothing;
  return new;
end $$;

-- El antiguo interruptor de Freedcamp ya no existe: Freedcamp es un enlace más
alter table public.user_settings drop column show_freedcamp;
