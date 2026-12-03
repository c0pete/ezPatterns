-- Mis proyectos (ezpatterns.app): esquema de Supabase.
-- Se corre una vez en Supabase › SQL Editor. Se puede volver a correr: no borra datos.
--
-- Regla de la suite: en la nube se guardan solo recetas (código generativo), nunca imágenes.
-- La base lo hace cumplir: no hay buckets de Storage, cada receta pesa menos de 64 KB
-- y se rechaza cualquier "data:" (imágenes en base64) adentro.

create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  color       text check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.recipes (
  id           uuid primary key,                       -- lo genera el navegador (sirve para sincronizar)
  owner        uuid not null default auth.uid() references auth.users on delete cascade,
  project_id   uuid references public.projects on delete set null,
  name         text not null check (char_length(name) between 1 and 120),
  kind         text not null check (kind in ('pattern', 'filter', 'material')),
  recipe       jsonb not null,
  needs_input  boolean not null default false,          -- depende de una imagen del usuario que no se guarda
  tags         text[] not null default '{}',
  favorite     boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,                            -- papelera (y para que el borrado se sincronice)
  constraint recipe_is_ezlab  check (recipe->>'format' = 'ezlab.recipe'),
  constraint recipe_max_64kb  check (pg_column_size(recipe) < 65536),
  constraint recipe_no_binary check (recipe::text !~* 'data:[a-z]+/')
);

create index if not exists recipes_owner_updated on public.recipes (owner, updated_at desc);
create index if not exists projects_owner on public.projects (owner);

-- Cada usuario ve y toca solo lo suyo.
alter table public.projects enable row level security;
alter table public.recipes  enable row level security;

drop policy if exists "projects: dueño" on public.projects;
create policy "projects: dueño" on public.projects for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "recipes: dueño" on public.recipes;
create policy "recipes: dueño" on public.recipes for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

-- Los proyectos nuevos de Supabase no dan permisos automáticos sobre tablas nuevas: solo usuarios con sesión.
revoke all on public.projects, public.recipes from anon;
grant select, insert, update, delete on public.projects, public.recipes to authenticated;

-- Tope por usuario, para que nadie llene la base.
create or replace function public.recipes_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.recipes where owner = new.owner) >= 2000 then
    raise exception 'Llegaste al máximo de 2000 recetas guardadas.';
  end if;
  return new;
end $$;
drop trigger if exists recipes_limit on public.recipes;
create trigger recipes_limit before insert on public.recipes
  for each row execute function public.recipes_limit();
