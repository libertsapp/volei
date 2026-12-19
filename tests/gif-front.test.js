// 🎬 GIF dos campeões (v22.2), parte pura: paleta, indexação, compressão LZW e montagem do arquivo. O teste desmonta o
// GIF gerado com um leitor escrito aqui (independente do codificador) e confere pixel a pixel, quadro a quadro.
// Rodar: node tests/gif-front.test.js   (HTML_ARQUIVO=<outro .html> testa o Meme)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const arquivo = process.env.HTML_ARQUIVO ? path.resolve(process.env.HTML_ARQUIVO) : path.join(__dirname, '..', 'volei-dashboard.html');
const html = fs.readFileSync(arquivo, 'utf8').replace(/\r/g, '');
const ini = html.indexOf('// <gif-puro>');
const fim = html.indexOf('// </gif-puro>');
assert.ok(ini > -1 && fim > ini, 'bloco <gif-puro> não encontrado');
const G = new Function(html.slice(ini, fim) + 'return { gifPaleta, gifIndexar, gifLzw, montarGif, GIF_TRANSPARENTE };')();

let falhas = 0;
function t(nome, fn){ try { fn(); console.log('ok    -', nome); } catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }

// ---------- leitor de GIF mínimo (só o que o codificador usa) ----------
function lerGif(b){
  let p = 0;
  const u8 = () => b[p++], u16 = () => { const v = b[p] | (b[p + 1] << 8); p += 2; return v; };
  const assinatura = String.fromCharCode(...b.slice(0, 6)); p = 6;
  const w = u16(), h = u16(), pack = u8(); u8(); u8();
  const tam = pack & 0x80 ? 3 * (1 << ((pack & 7) + 1)) : 0;
  const paleta = b.slice(p, p + tam); p += tam;
  const quadros = []; let gce = null, repete = false, trailer = false;
  while(p < b.length){
    const tipo = u8();
    if(tipo === 0x3B){ trailer = true; break; }
    if(tipo === 0x21){
      const rotulo = u8();
      if(rotulo === 0xF9){ u8(); const pk = u8(); gce = { descarte: (pk >> 2) & 7, transp: pk & 1, atraso: u16(), indice: u8() }; u8(); }
      else if(rotulo === 0xFF){ const n = u8(); const id = String.fromCharCode(...b.slice(p, p + n)); p += n;
        if(id === 'NETSCAPE2.0'){ u8(); u8(); repete = u16() === 0; u8(); } else { let s; while((s = u8())) p += s; } }
      else { let s; while((s = u8())) p += s; }
      continue;
    }
    if(tipo === 0x2C){
      u16(); u16(); const qw = u16(), qh = u16(); u8();
      const minBits = u8(); const dados = [];
      let s; while((s = u8())){ for(let i = 0; i < s; i++) dados.push(b[p + i]); p += s; }
      quadros.push({ gce, indices: lzwDecodificar(dados, minBits, qw * qh) });
      gce = null; continue;
    }
    throw new Error('bloco desconhecido 0x' + tipo.toString(16) + ' na posição ' + (p - 1));
  }
  return { assinatura, w, h, paleta, quadros, repete, trailer };
}
function lzwDecodificar(dados, minBits, total){
  const limpar = 1 << minBits, fimDados = limpar + 1;
  let bits = minBits + 1, dic = [], prev = null, pos = 0;
  const reset = () => { dic = []; for(let i = 0; i < limpar; i++) dic[i] = [i]; dic[limpar] = []; dic[fimDados] = []; bits = minBits + 1; prev = null; };
  reset();
  const saida = [];
  const ler = () => { let v = 0; for(let i = 0; i < bits; i++, pos++){ if(dados[pos >> 3] & (1 << (pos & 7))) v |= 1 << i; } return v; };
  while(pos + bits <= dados.length * 8){
    const c = ler();
    if(c === limpar){ reset(); continue; }
    if(c === fimDados) break;
    let ent;
    if(c < dic.length) ent = dic[c];
    else if(c === dic.length && prev) ent = prev.concat(prev[0]);
    else throw new Error('código LZW inválido ' + c);
    saida.push(...ent);
    if(prev){ dic.push(prev.concat(ent[0])); if(dic.length === (1 << bits) && bits < 12) bits++; }
    prev = ent;
  }
  assert.equal(saida.length, total, 'quantidade de pixels decodificados');
  return saida;
}
const tirarBlocos = (blocos) => { const dados = []; let p = 0; let s; while((s = blocos[p++])){ for(let i = 0; i < s; i++) dados.push(blocos[p + i]); p += s; } return dados; };

t('LZW: volta igual em dados aleatórios (passa de 4096 códigos e reinicia a tabela)', () => {
  const n = 120000, v = new Uint8Array(n);
  let x = 12345; for(let i = 0; i < n; i++){ x = (x * 1103515245 + 12345) >>> 0; v[i] = (x >>> 16) % 200; }
  assert.deepEqual(lzwDecodificar(tirarBlocos(G.gifLzw(v)), 8, n), Array.from(v));
});
t('LZW: volta igual em sequência repetida (cadeias longas) e com um pixel só', () => {
  for(const v of [new Uint8Array(50000).fill(7), Uint8Array.from({ length: 30000 }, (_, i) => (i >> 4) % 3), new Uint8Array([42])]){
    assert.deepEqual(lzwDecodificar(tirarBlocos(G.gifLzw(v)), 8, v.length), Array.from(v));
  }
});
t('paleta: no máximo 255 cores reais; com poucas cores, acha cada uma exatamente', () => {
  const amostra = [];
  const cores = [[255,0,0],[0,255,0],[0,0,255],[255,215,0],[10,10,30]];
  for(let i = 0; i < 1000; i++) amostra.push(...cores[i % cores.length]);
  const pal = G.gifPaleta(new Uint8Array(amostra), 255);
  assert.equal(pal.length, 768);
  assert.equal(pal.cores, 5);
  const achadas = []; for(let i = 0; i < pal.cores; i++) achadas.push([pal[i*3], pal[i*3+1], pal[i*3+2]].join(','));
  for(const c of cores) assert.ok(achadas.includes(c.join(',')), 'falta ' + c);
  const muitas = new Uint8Array(30000).map((_, i) => (i * 37) % 256);
  assert.ok(G.gifPaleta(muitas, 255).cores <= 255);
});
t('indexar: cada pixel vai pra cor mais próxima e nunca usa o índice transparente', () => {
  const pal = G.gifPaleta(new Uint8Array([255,0,0, 0,0,255, 255,255,255, 0,0,0]), 255);
  const rgba = new Uint8Array([250,10,5,255, 5,0,240,255, 240,250,245,255, 8,8,8,255]);
  const idx = G.gifIndexar(rgba, pal, new Int16Array(32768).fill(-1));
  const cor = (i) => [pal[idx[i]*3], pal[idx[i]*3+1], pal[idx[i]*3+2]].join(',');
  assert.deepEqual([0,1,2,3].map(cor), ['255,0,0', '0,0,255', '255,255,255', '0,0,0']);
  assert.ok(![...idx].includes(G.GIF_TRANSPARENTE));
});
t('arquivo: GIF89a, tamanho, repete pra sempre, atraso, transparência a partir do 2º quadro, termina certo', () => {
  const W = 20, H = 15, pal = G.gifPaleta(new Uint8Array([255,0,0, 0,255,0, 0,0,255]), 255);
  const q1 = new Uint8Array(W * H).map((_, i) => i % 3);
  const q2 = new Uint8Array(q1); q2[5] = 2; q2[100] = 0;
  const q2diff = new Uint8Array(W * H).fill(G.GIF_TRANSPARENTE); q2diff[5] = q2[5]; q2diff[100] = q2[100];
  const gif = G.montarGif(W, H, pal, [{ lzw: G.gifLzw(q1), transparente: false }, { lzw: G.gifLzw(q2diff), transparente: true }], 8);
  const g = lerGif(gif);
  assert.equal(g.assinatura, 'GIF89a');
  assert.deepEqual([g.w, g.h], [W, H]);
  assert.equal(g.paleta.length, 768);
  assert.equal(g.repete, true);
  assert.equal(g.trailer, true);
  assert.equal(g.quadros.length, 2);
  assert.deepEqual(g.quadros[0].indices, Array.from(q1));
  assert.deepEqual(g.quadros[0].gce, { descarte: 1, transp: 0, atraso: 8, indice: 255 });
  assert.equal(g.quadros[1].gce.transp, 1);
  // compondo o 2º quadro por cima do 1º (descarte 1) dá exatamente q2
  const composto = g.quadros[0].indices.map((v, i) => g.quadros[1].indices[i] === 255 ? v : g.quadros[1].indices[i]);
  assert.deepEqual(composto, Array.from(q2));
});

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTODOS OS TESTES PASSARAM');
process.exit(falhas ? 1 : 0);
