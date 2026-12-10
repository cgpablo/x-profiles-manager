-- RP Buddy: filtro de etiquetas (activas/inactivas) por carpeta, sincronizado entre dispositivos.
-- Mapa { "<id de carpeta | vista>": ["active", "inactive"] }; una carpeta sin entrada solo muestra las activas.

alter table public.user_settings add column label_filters jsonb not null default '{}'::jsonb;
