-- RP Buddy: configuración de la extensión de YouTube, compartida entre los dispositivos de la cuenta.
-- Objeto { "fileName": "...", "config": { <opciones de la extensión> } }; null si no se ha cargado ninguna.

alter table public.user_settings add column youtube_config jsonb;
