-- Picture-first UI: an owner-set cover per site and a fixed icon per site phase,
-- so people who cannot read the screen language can still tell sites and
-- phases apart. Both are written by owners/admins only (no client grants).
alter table public.sites add column cover_url text
 check (cover_url is null or cover_url ~ '^(/[A-Za-z0-9._-][A-Za-z0-9._/-]*|https://[^\s]+)$');

alter table public.phases add column icon text not null default 'build'
 check (icon in ('foundation','structure','electrical','plumbing','roof','wall','floor','paint','demolish','build'));
