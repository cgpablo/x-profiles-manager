-- RP Buddy: avisos en vivo de los repartos de perfiles. Con REPLICA IDENTITY FULL un DELETE (revocación)
-- lleva todas las columnas, así que el destinatario lo recibe aunque el filtro sea por `recipient_id`.

alter table public.profile_shares replica identity full;

alter publication supabase_realtime add table public.profile_shares;
