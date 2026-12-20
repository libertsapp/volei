-- Ajuste 7 dos grupos independentes: mural da galera (v22.7), igual ao ajuste 19 do Terça, com grupo_id em tudo
-- (backend/cliente-do-grupo.js prende cada operação ao grupo). Instalação nova já nasce com as tabelas
-- (schema-grupos.sql). Pode rodar mais de uma vez.
create table if not exists grupos.mural_posts (
  grupo_id         uuid not null references grupos.grupos(id) on delete cascade,
  id               text not null,
  tipo             text not null check (tipo in ('foto', 'enquete')),
  autor_jogador_id text not null default '',
  autor_email      text not null default '',
  texto            text not null default '',
  foto_url         text,
  foto_arquivo     text,
  opcoes           jsonb,
  data             date not null,
  criado_em        timestamptz not null default now(),
  primary key (grupo_id, id)
);

create table if not exists grupos.mural_marcas (
  grupo_id   uuid not null references grupos.grupos(id) on delete cascade,
  post_id    text not null,
  jogador_id text not null,
  tipo       text not null check (tipo in ('reacao', 'voto', 'palpite', 'salve')),
  chave      text not null default '',
  valor      text not null default '',
  email      text not null default '',
  criado_em  timestamptz not null default now(),
  primary key (grupo_id, post_id, jogador_id, tipo, chave)
);

alter table grupos.mural_posts enable row level security;
alter table grupos.mural_marcas enable row level security;
