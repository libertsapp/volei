-- Ajuste 19 do Meme: mural da galera (v22.7), igual ao ajuste 19 do Terça, no schema "meme". Duas tabelas:
--   mural_posts  = o que as pessoas postam: 📷 foto do dia e 📊 enquete (os posts automáticos — campeão, estreia,
--                  recorde... — NÃO ficam aqui: o app monta a partir das rodadas);
--   mural_marcas = o que cada jogador marcou: reação num post (chave = o emoji), voto numa enquete (valor = nº da opção),
--                  palpite numa rodada (post_id = 'palpite:<id da rodada>', valor = nº do time) e salve
--                  (post_id = 'salve:<quem recebeu>', chave = o dia; serve pra limitar a 1 por pessoa por dia).
-- QUEM RODA: o usuário (ou o assistente via "npx supabase db query --linked -f"), schema meme.
-- Pode ser executado mais de uma vez. Se a função nova for publicada antes deste SQL, nada quebra: o app só fica sem
-- o mural compartilhado.
create table if not exists meme.mural_posts (
  id               text primary key,
  tipo             text not null check (tipo in ('foto', 'enquete')),
  autor_jogador_id text not null default '',
  autor_email      text not null default '',
  texto            text not null default '',
  foto_url         text,
  foto_arquivo     text,
  opcoes           jsonb,
  data             date not null,
  criado_em        timestamptz not null default now()
);

create table if not exists meme.mural_marcas (
  post_id    text not null,
  jogador_id text not null,
  tipo       text not null check (tipo in ('reacao', 'voto', 'palpite', 'salve')),
  chave      text not null default '',
  valor      text not null default '',
  email      text not null default '',
  criado_em  timestamptz not null default now(),
  primary key (post_id, jogador_id, tipo, chave)
);

-- como as outras tabelas: RLS ligado e nenhuma política (só a service_role, que ignora o RLS, chega aqui)
alter table meme.mural_posts enable row level security;
alter table meme.mural_marcas enable row level security;
