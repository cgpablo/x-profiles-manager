-- RP Buddy: cambios en vivo. Los dispositivos de una misma cuenta se avisan al instante de que hay algo
-- nuevo que descargar. Supabase aplica RLS a los eventos: cada usuario solo recibe los suyos.

alter publication supabase_realtime add table
  public.folders,
  public.profiles,
  public.profile_fc_links,
  public.user_settings,
  public.user_sidebar_items,
  public.device_settings;
