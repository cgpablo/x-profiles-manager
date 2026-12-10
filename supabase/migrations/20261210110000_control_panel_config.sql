-- RP Buddy: configuración de Control Panel for Twitter, compartida entre los dispositivos de la cuenta.
-- Objeto { "fileName": "...", "config": { <opciones de la extensión> } }; null si no se ha cargado ninguna.

alter table public.user_settings add column control_panel_config jsonb;
