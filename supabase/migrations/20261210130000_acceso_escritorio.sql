-- Inicio de sesión de la app de escritorio a través del navegador del sistema.
--
-- Google no deja iniciar sesión dentro de navegadores integrados (como la ventana de Electron).
-- La app abre Chrome/Safari en /acceso/escritorio con un reto (SHA-256 de un secreto que solo
-- conoce la app). Tras iniciar sesión, el navegador crea aquí un código de un solo uso y lo pasa a
-- la app por konpify://acceso?codigo=…; la app lo canjea con el secreto y recibe un ticket de Clerk
-- con el que abre la sesión en su ventana. Quien intercepte el enlace konpify:// no tiene el secreto.
--
-- Solo lo usa el servidor (comoServicio): sin permisos para anon ni authenticated.

create table public.desktop_sign_ins (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  challenge text not null check (challenge ~ '^[A-Za-z0-9_-]{43}$'),
  clerk_user_id text not null check (char_length(clerk_user_id) between 1 and 100),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index desktop_sign_ins_expires_idx on public.desktop_sign_ins (expires_at);

alter table public.desktop_sign_ins enable row level security;
revoke all on table public.desktop_sign_ins from anon, authenticated;
