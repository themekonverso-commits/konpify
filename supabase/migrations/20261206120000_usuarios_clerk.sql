-- Inicio de sesión con Clerk.
-- Clerk identifica a cada persona con un id de texto (user_…). El resto del
-- esquema (miembros, auditoría, RLS con auth.uid()) usa el uuid de auth.users,
-- así que aquí se guarda la correspondencia y se crea el usuario interno la
-- primera vez que alguien entra. El servidor la llama tras verificar la sesión
-- con Clerk; nadie más puede ejecutarla.

create table privado.usuarios_clerk (
  clerk_id text primary key check (clerk_id ~ '^user_[A-Za-z0-9]{10,64}$'),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table privado.usuarios_clerk enable row level security;
revoke all on table privado.usuarios_clerk from public, anon, authenticated;

create or replace function privado.vincular_usuario_clerk(p_clerk text, p_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_usuario uuid;
begin
  if p_clerk is null or p_clerk !~ '^user_[A-Za-z0-9]{10,64}$' then
    raise exception 'Identificador de Clerk no válido.' using errcode = '22023';
  end if;

  select u.user_id into v_usuario from privado.usuarios_clerk u where u.clerk_id = p_clerk;

  if v_usuario is null and v_email is not null then
    -- Mismo correo que un usuario que ya existe (Clerk solo da correos
    -- verificados): se le vincula y conserva sus tiendas. Cubre a quien borró
    -- su cuenta de Clerk y volvió a crearla con el mismo correo.
    select a.id into v_usuario from auth.users a where lower(a.email) = v_email;
    if v_usuario is not null then
      delete from privado.usuarios_clerk where user_id = v_usuario;
      insert into privado.usuarios_clerk (clerk_id, user_id) values (p_clerk, v_usuario);
    end if;
  end if;

  if v_usuario is null then
    insert into auth.users (email) values (v_email) returning id into v_usuario;
    insert into privado.usuarios_clerk (clerk_id, user_id) values (p_clerk, v_usuario);
  elsif v_email is not null then
    -- El correo cambió en Clerk: se actualiza si nadie más lo usa.
    update auth.users a set email = v_email
      where a.id = v_usuario and a.email is distinct from v_email
        and not exists (select 1 from auth.users b where lower(b.email) = v_email and b.id <> v_usuario);
  end if;

  return v_usuario;
end $$;

revoke all on function privado.vincular_usuario_clerk(text, text) from public, anon, authenticated;
