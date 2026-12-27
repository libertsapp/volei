-- Ajuste 8 dos grupos independentes: lances do jogo ao vivo (v23.0), igual ao ajuste 20 do Terça, com grupo_id
-- (backend/cliente-do-grupo.js prende cada operação ao grupo). Instalação nova já nasce com a tabela (schema-grupos.sql).
--   Cada toque no jogo ao vivo é uma linha (livro-caixa): lance de um jogador (saque, cortada, bolada...), toque direto
--   no número ("ponto" = +1 sem dono, "menos" = correção) e "fim" (encerra o jogo e dá +1 vitória ao vencedor).
--   "jogo" numera os jogos dentro da rodada; time_a × time_b são os dois times em quadra; time_index é o time do lance.
--   "ordem" (sequência do banco) guarda a ordem em que os toques aconteceram.
-- Pode ser executado mais de uma vez. Se a função nova for publicada antes deste SQL, nada quebra: o Ao Vivo só fica
-- sem os lances (só com as vitórias por time, como sempre).
create table if not exists grupos.lances (
  grupo_id    uuid not null references grupos.grupos(id) on delete cascade,
  id          text not null,
  ordem       bigint generated always as identity,
  round_id    text not null,
  data        date not null,
  jogo        integer not null,
  time_a      integer not null,
  time_b      integer not null,
  time_index  integer not null,
  jogador_id  text not null default '',
  tipo        text not null,
  autor_email text not null default '',
  criado_em   timestamptz not null default now(),
  primary key (grupo_id, id)
);
create index if not exists lances_grupo_round_idx on grupos.lances (grupo_id, round_id);

alter table grupos.lances enable row level security;

-- sem isto a service_role (a funcao grupos-api) nao enxerga a tabela: o "grant ... on all tables" do schema-grupos.sql
-- so vale para as tabelas que existiam quando ele rodou
grant select, insert, update, delete on grupos.lances to service_role;
