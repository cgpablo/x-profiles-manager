-- RP Buddy: roles de usuario. `admin` ve los ajustes avanzados de la app; el resto, no.
-- Solo se asigna con SQL (service_role / postgres): los permisos de escritura de `accounts` para los usuarios
-- se limitan a `display_name` y `public_key`, así que nadie puede cambiarse el rol a sí mismo.

create type public.app_role as enum ('user', 'admin');

alter table public.accounts add column role public.app_role not null default 'user';
