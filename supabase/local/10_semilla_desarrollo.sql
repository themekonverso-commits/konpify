-- SOLO LOCAL. Usuario de la vista previa (mismo id que src/lib/auth/sesion.ts).
-- No crea tiendas ni datos de negocio: eso se hace desde el panel.
insert into auth.users (id, email)
values ('00000000-0000-4000-8000-000000000001', 'vista-previa@konpify.local')
on conflict (id) do nothing;
