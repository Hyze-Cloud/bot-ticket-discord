import assert from "node:assert/strict";
import { test } from "node:test";
import { emojiValido } from "../src/commands.js";
import { duracao, estatisticas } from "../src/stats.js";
import { abrirSqlite, CATEGORIAS_PADRAO } from "../src/store.js";
import { markdown, renderTranscricao } from "../src/transcript.js";
import { nomeDaThread } from "../src/ui.js";

const H = 3_600_000;

function ticketBase(over = {}) {
  return {
    id: crypto.randomUUID(),
    guild_id: "g1",
    numero: 1,
    thread_id: crypto.randomUUID(),
    autor_id: "u1",
    categoria: "Suporte",
    status: "aberto",
    aberto_em: 1_000,
    ultima_atividade_em: 1_000,
    ...over,
  };
}

test("transcrição escapa HTML de quem escreveu e não deixa link javascript:", () => {
  const html = renderTranscricao({
    servidor: { nome: "Meu <servidor>" },
    ticket: { numero: 7, categoria: "Suporte", aberto_em: 0 },
    mensagens: [
      {
        autor: { id: "1", nome: "<img src=x onerror=alert(1)>" },
        conteudo: '<script>alert(1)</script> [x](javascript:alert(1)) "aspas"',
        criado_em: 0,
        anexos: [{ nome: "a.png", url: "javascript:alert(1)" }],
      },
    ],
  });
  assert.ok(!html.includes("<script>alert"));
  assert.ok(!html.includes("<img src=x"));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(html.includes("Ticket #0007 · Suporte"));
  assert.ok(html.includes("Meu &lt;servidor&gt;"));
});

test("markdown do Discord: negrito, código, menção e link, sem formatar dentro de bloco de código", () => {
  const html = markdown("**oi** `x<y` <@42> https://hyzecloud.com/a?b=1&c=2\n```js\n**não**\n```", { 42: "Ana" });
  assert.match(html, /<strong>oi<\/strong>/);
  assert.match(html, /<code>x&lt;y<\/code>/);
  assert.match(html, /@Ana/);
  assert.match(html, /href="https:\/\/hyzecloud\.com\/a\?b=1&amp;c=2"/);
  assert.match(html, /<pre><code>\*\*não\*\*<\/code><\/pre>/);
});

test("mensagens seguidas da mesma pessoa ficam agrupadas, como no Discord", () => {
  const autor = { id: "1", nome: "Ana" };
  const html = renderTranscricao({
    servidor: { nome: "S" },
    ticket: { numero: 1, categoria: "Outro", aberto_em: 0 },
    mensagens: [
      { autor, conteudo: "um", criado_em: 0 },
      { autor, conteudo: "dois", criado_em: 60_000 },
      { autor, conteudo: "três", criado_em: 60 * 60_000 },
    ],
  });
  assert.equal((html.match(/class="msg cont"/g) ?? []).length, 1);
});

test("estatísticas: médias de primeira resposta, resolução, nota e ranking de atendentes", () => {
  const s = estatisticas([
    ticketBase({ status: "fechado", primeira_resposta_em: 1_000 + 0.5 * H, fechado_em: 1_000 + 2 * H, assumido_por: "a", nota: 5 }),
    ticketBase({ status: "fechado", primeira_resposta_em: 1_000 + 1.5 * H, fechado_em: 1_000 + 4 * H, assumido_por: "a", nota: 3 }),
    ticketBase({ status: "fechado", fechado_em: 1_000 + H, assumido_por: "b", categoria: "Financeiro" }),
    ticketBase(),
  ]);
  assert.equal(s.abertos, 4);
  assert.equal(s.fechados, 3);
  assert.equal(s.emAndamento, 1);
  assert.equal(s.primeiraResposta, H);
  assert.equal(s.resolucao, (2 * H + 4 * H + H) / 3);
  assert.equal(s.notaMedia, 4);
  assert.deepEqual(s.atendentes[0], { id: "a", fechados: 2, notaMedia: 4 });
  assert.deepEqual(s.categorias[0], ["Suporte", 3]);
  assert.equal(duracao(95 * 60_000), "1 h 35 min");
  assert.equal(duracao(30_000), "menos de 1 min");
});

test("banco: numeração por servidor, ticket aberto por pessoa e configuração padrão", async () => {
  const store = await abrirSqlite(":memory:");
  await store.iniciar();
  assert.deepEqual((await store.config("g1")).categorias, CATEGORIAS_PADRAO);

  assert.equal(await store.proximoNumero("g1"), 1);
  const t = await store.criarTicket(ticketBase({ numero: 1 }));
  assert.equal(await store.proximoNumero("g1"), 2);
  assert.equal(await store.proximoNumero("g2"), 1);
  assert.equal((await store.ticketAbertoDe("g1", "u1")).id, t.id);

  await store.atualizarTicket(t.id, { status: "fechado", fechado_em: 5_000 });
  assert.equal(await store.ticketAbertoDe("g1", "u1"), null);
  assert.equal((await store.ticketPorThread(t.thread_id)).fechado_em, 5_000);

  const cfg = await store.salvarConfig("g1", { cargo_staff: "r1", inativo_horas: 24 });
  assert.equal(cfg.cargo_staff, "r1");
  assert.equal((await store.config("g1")).inativo_horas, 24);
  await store.fechar();
});

test("banco: a primeira resposta da equipe é gravada uma vez só", async () => {
  const store = await abrirSqlite(":memory:");
  await store.iniciar();
  const t = await store.criarTicket(ticketBase());
  await store.registrarResposta(t.id, 2_000);
  await store.registrarResposta(t.id, 9_000);
  const lido = await store.ticketPorId(t.id);
  assert.equal(lido.primeira_resposta_em, 2_000);
  assert.equal(lido.ultima_atividade_em, 9_000);
  await store.fechar();
});

test("banco: só fecha parado quem passou do limite do próprio servidor", async () => {
  const store = await abrirSqlite(":memory:");
  await store.iniciar();
  await store.salvarConfig("g1", { inativo_horas: 24 });
  await store.salvarConfig("g2", { inativo_horas: 0 }); // desligado
  const agora = 100 * H;
  const parado = await store.criarTicket(ticketBase({ ultima_atividade_em: agora - 25 * H }));
  await store.criarTicket(ticketBase({ ultima_atividade_em: agora - 2 * H, autor_id: "u2", numero: 2 }));
  await store.criarTicket(ticketBase({ guild_id: "g2", ultima_atividade_em: agora - 99 * H }));
  const lista = await store.ticketsParados(agora);
  assert.deepEqual(lista.map((t) => t.id), [parado.id]);
  await store.fechar();
});

test("emoji: aceita unicode e de servidor, recusa texto comum", () => {
  assert.equal(emojiValido("💳"), "💳");
  assert.equal(emojiValido("👍🏽"), "👍🏽");
  assert.equal(emojiValido("<:ticket:1528895224712003806>"), "<:ticket:1528895224712003806>");
  assert.equal(emojiValido("dinheiro"), undefined);
  assert.equal(emojiValido(""), undefined);
});

test("nome da thread cabe no limite do Discord e tira caracteres estranhos", () => {
  assert.equal(nomeDaThread(42, "Financeiro", "joão.silva"), "#0042 · Financeiro · joão.silva");
  assert.ok(nomeDaThread(1, "x".repeat(200), "y".repeat(200)).length <= 100);
  assert.equal(nomeDaThread(3, "Outro", "🔥🔥"), "#0003 · Outro · membro");
});
