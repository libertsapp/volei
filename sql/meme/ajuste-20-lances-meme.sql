-- Ajuste 20 do Meme: lances do jogo ao vivo (v23.0), igual ao ajuste 20 do Terça, no schema "meme".
--   Cada toque no jogo ao vivo é uma linha (livro-caixa): lance de um jogador (saque, cortada, bolada...), toque direto
--   no número ("ponto" = +1 sem dono, "menos" = correção) e "fim" (encerra o jogo e dá +1 vitória ao vencedor).
--   "jogo" numera os jogos dentro da rodada; time_a × time_b são os dois times em quadra; time_index é o time do lance.
--   "ordem" (sequência do banco) guarda a ordem em que os toques aconteceram.
-- Pode ser executado mais de uma vez. Se a função nova for publicada antes deste SQL, nada quebra: o Ao Vivo só fica
-- sem os lances (só com as vitórias por time, como sempre).
create table if not exists meme.lances (
  id          text not null primary key,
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
  criado_em   timestamptz not null default now()
);
create index if not exists lances_round_id_idx on meme.lances (round_id);

alter table meme.lances enable row level security;
