-- RP Buddy: etiqueta (activa/inactiva) de las carpetas, igual que la de los perfiles. Una carpeta inactiva se
-- oculta de la barra lateral y de la vista de carpetas, con los perfiles que contiene.

alter table public.folders add column label public.profile_label not null default 'active';
