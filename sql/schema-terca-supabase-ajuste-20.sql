-- Ajuste 20: lances do jogo ao vivo (v23.0). Uma tabela, "lances".
--   Cada toque no jogo ao vivo é uma linha (livro-caixa): lance de um jogador (saque, cortada, bolada...), toque direto
--   no número ("ponto" = +1 sem dono, "menos" = correção) e "fim" (encerra o jogo e dá +1 vitória ao vencedor).
--   "jogo" numera os jogos dentro da rodada; time_a × time_b são os dois times em quadra; time_index é o time do lance.
--   "ordem" (sequência do banco) guarda a ordem em que os toques aconteceram.
-- Pode ser executado mais de uma vez. Se a função nova for publicada antes deste SQL, nada quebra: o Ao Vivo só fica
-- sem os lances (só com as vitórias por time, como sempre).
-- QUEM RODA: o usuário (ou o assistente via "npx supabase db query --linked -f"), schema public, o do Terça.
create table if not exists lances (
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
create index if not exists lances_round_id_idx on lances (round_id);

-- como as outras tabelas: RLS ligado e nenhuma política (só a service_role, que ignora o RLS, chega aqui)
alter table lances enable row level security;
