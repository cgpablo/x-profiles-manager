-- RP Buddy: cambios en vivo también para contraseñas y correos cifrados y sus relaciones con los perfiles.

alter publication supabase_realtime add table
  public.passwords,
  public.mails,
  public.profile_passwords,
  public.profile_mails;
