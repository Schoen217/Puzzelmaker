-- Zweedse puzzel: woordenbank
-- Plak dit in Supabase > SQL Editor > New query en druk op Run.

create table if not exists public.words (
  id          uuid primary key default gen_random_uuid(),
  answer      text not null,                 -- genormaliseerd: alleen A-Z, hoofdletters
  clue        text not null,                 -- de vraag zoals in Excel
  clue_key    text not null,                 -- vraag in kleine letters, voor dubbelen-controle
  source_file text,                          -- uit welk Excel-bestand komt dit woord
  created_at  timestamptz not null default now(),
  constraint words_answer_format check (answer ~ '^[A-Z]{2,25}$'),
  constraint words_unique_pair unique (answer, clue_key)
);

alter table public.words enable row level security;

-- Let op: deze regels geven iedereen met de site-link + key lees-, voeg-toe- en verwijderrechten.
-- Prima voor privégebruik; voeg later inloggen toe als je de site breed deelt.
drop policy if exists "words_select" on public.words;
drop policy if exists "words_insert" on public.words;
drop policy if exists "words_delete" on public.words;
create policy "words_select" on public.words for select to anon using (true);
create policy "words_insert" on public.words for insert to anon with check (true);
create policy "words_delete" on public.words for delete to anon using (true);

grant select, insert, delete on public.words to anon;
