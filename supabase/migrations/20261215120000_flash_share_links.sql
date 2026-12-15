-- Short share links for Flux Flashcards.
--
-- A share link used to carry the whole deck in the URL. Big decks made links
-- tens of thousands of characters long, which Messages and most chat apps
-- refuse to send. Now the deck is stored here and the link carries a 12-char id.
--
-- The table has no grants: nobody can list or read it directly. Two
-- security-definer functions are the only way in, so a deck can be read only
-- by someone who has its id.

create table if not exists public.flash_shares (
  id          text primary key,
  payload     jsonb not null,
  created_at  timestamptz not null default now()
);

alter table public.flash_shares enable row level security;
revoke all on public.flash_shares from anon, authenticated;

create or replace function public.flash_share_put(p_payload jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'payload must be an object';
  end if;
  if pg_column_size(p_payload) > 1000000 then
    raise exception 'deck too large to share';
  end if;
  loop
    v_id := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
    begin
      insert into public.flash_shares (id, payload) values (v_id, p_payload);
      return v_id;
    exception when unique_violation then
      -- try another id
    end;
  end loop;
end;
$$;

create or replace function public.flash_share_get(p_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select payload from public.flash_shares where id = p_id;
$$;

revoke all on function public.flash_share_put(jsonb) from public;
revoke all on function public.flash_share_get(text) from public;
grant execute on function public.flash_share_put(jsonb) to anon, authenticated;
grant execute on function public.flash_share_get(text) to anon, authenticated;
