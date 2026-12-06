/**
 * Onde os tickets e a configuração de cada servidor ficam guardados.
 *
 * Sem DATABASE_URL: SQLite num arquivo (padrão `data/tickets.db`), que já vem no Node 22.13+.
 * Com DATABASE_URL: PostgreSQL. Use em servidores onde o disco é apagado a cada deploy.
 *
 * As duas implementações têm a mesma interface e todos os métodos são assíncronos.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const CATEGORIAS_PADRAO = [
  { nome: "Suporte", descricao: "Dúvidas e problemas com o servidor", emoji: "🛟" },
  { nome: "Financeiro", descricao: "Compras, pagamentos e reembolsos", emoji: "💳" },
  { nome: "Denúncia", descricao: "Reportar um membro ou situação", emoji: "🚩" },
  { nome: "Parceria", descricao: "Propostas de parceria e divulgação", emoji: "🤝" },
  { nome: "Outro", descricao: "Qualquer outro assunto", emoji: "💬" },
];

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS config (
    guild_id TEXT PRIMARY KEY,
    cargo_staff TEXT,
    canal_logs TEXT,
    inativo_horas INTEGER NOT NULL DEFAULT 0,
    categorias TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    guild_id TEXT NOT NULL,
    numero INTEGER NOT NULL,
    thread_id TEXT NOT NULL UNIQUE,
    autor_id TEXT NOT NULL,
    categoria TEXT NOT NULL,
    status TEXT NOT NULL,
    assumido_por TEXT,
    aberto_em BIGINT NOT NULL,
    primeira_resposta_em BIGINT,
    ultima_atividade_em BIGINT NOT NULL,
    fechado_em BIGINT,
    fechado_por TEXT,
    motivo TEXT,
    nota INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS tickets_guild_status ON tickets (guild_id, status)`,
];

const COLUNAS_TICKET = [
  "id", "guild_id", "numero", "thread_id", "autor_id", "categoria", "status", "assumido_por",
  "aberto_em", "primeira_resposta_em", "ultima_atividade_em", "fechado_em", "fechado_por", "motivo", "nota",
];

/** Linha do banco → objeto com números de verdade (o Postgres devolve BIGINT como texto). */
function paraTicket(linha) {
  if (!linha) return null;
  const num = (v) => (v === null || v === undefined ? null : Number(v));
  return {
    ...linha,
    numero: Number(linha.numero),
    aberto_em: Number(linha.aberto_em),
    primeira_resposta_em: num(linha.primeira_resposta_em),
    ultima_atividade_em: Number(linha.ultima_atividade_em),
    fechado_em: num(linha.fechado_em),
    nota: num(linha.nota),
  };
}

function paraConfig(guildId, linha) {
  if (!linha) {
    return { guild_id: guildId, cargo_staff: null, canal_logs: null, inativo_horas: 0, categorias: CATEGORIAS_PADRAO };
  }
  return { ...linha, inativo_horas: Number(linha.inativo_horas), categorias: JSON.parse(linha.categorias) };
}

/**
 * Traduz uma consulta com `?` para o dialeto do banco. O SQL é o mesmo nos dois:
 * só os marcadores mudam (`$1, $2…` no Postgres).
 */
function comMarcadores(sql, dialeto) {
  if (dialeto !== "pg") return sql;
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

function montar(executar, dialeto, fechar) {
  const q = (sql, params = []) => executar(comMarcadores(sql, dialeto), params);

  return {
    async iniciar() {
      for (const sql of SCHEMA) await q(sql);
    },

    async config(guildId) {
      const [linha] = await q("SELECT * FROM config WHERE guild_id = ?", [guildId]);
      return paraConfig(guildId, linha);
    },

    async salvarConfig(guildId, mudancas) {
      const atual = await this.config(guildId);
      const nova = { ...atual, ...mudancas };
      await q(
        `INSERT INTO config (guild_id, cargo_staff, canal_logs, inativo_horas, categorias) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (guild_id) DO UPDATE SET cargo_staff = excluded.cargo_staff, canal_logs = excluded.canal_logs,
           inativo_horas = excluded.inativo_horas, categorias = excluded.categorias`,
        [guildId, nova.cargo_staff, nova.canal_logs, nova.inativo_horas, JSON.stringify(nova.categorias)],
      );
      return nova;
    },

    async proximoNumero(guildId) {
      const [linha] = await q("SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM tickets WHERE guild_id = ?", [guildId]);
      return Number(linha.n);
    },

    async criarTicket(t) {
      await q(
        `INSERT INTO tickets (${COLUNAS_TICKET.join(", ")}) VALUES (${COLUNAS_TICKET.map(() => "?").join(", ")})`,
        COLUNAS_TICKET.map((c) => t[c] ?? null),
      );
      return t;
    },

    async ticketPorThread(threadId) {
      const [linha] = await q("SELECT * FROM tickets WHERE thread_id = ?", [threadId]);
      return paraTicket(linha);
    },

    async ticketPorId(id) {
      const [linha] = await q("SELECT * FROM tickets WHERE id = ?", [id]);
      return paraTicket(linha);
    },

    async ticketAbertoDe(guildId, autorId) {
      const [linha] = await q(
        "SELECT * FROM tickets WHERE guild_id = ? AND autor_id = ? AND status = 'aberto' ORDER BY aberto_em DESC LIMIT 1",
        [guildId, autorId],
      );
      return paraTicket(linha);
    },

    async atualizarTicket(id, mudancas) {
      const campos = Object.keys(mudancas).filter((c) => COLUNAS_TICKET.includes(c) && c !== "id");
      if (!campos.length) return;
      await q(`UPDATE tickets SET ${campos.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, [
        ...campos.map((c) => mudancas[c]),
        id,
      ]);
    },

    /** Marca a primeira resposta da equipe só uma vez: a condição no UPDATE evita sobrescrever. */
    async registrarResposta(id, quando) {
      await q(
        "UPDATE tickets SET primeira_resposta_em = COALESCE(primeira_resposta_em, ?), ultima_atividade_em = ? WHERE id = ?",
        [quando, quando, id],
      );
    },

    async registrarAtividade(id, quando) {
      await q("UPDATE tickets SET ultima_atividade_em = ? WHERE id = ?", [quando, id]);
    },

    async ticketsParados(antesDe) {
      const linhas = await q(
        `SELECT t.* FROM tickets t JOIN config c ON c.guild_id = t.guild_id
         WHERE t.status = 'aberto' AND c.inativo_horas > 0 AND t.ultima_atividade_em < ? - c.inativo_horas * 3600000`,
        [antesDe],
      );
      return linhas.map(paraTicket);
    },

    async ticketsDesde(guildId, desde) {
      const linhas = await q("SELECT * FROM tickets WHERE guild_id = ? AND aberto_em >= ?", [guildId, desde]);
      return linhas.map(paraTicket);
    },

    async fechar() {
      await fechar?.();
    },
  };
}

export async function abrirSqlite(arquivo) {
  const { DatabaseSync } = await import("node:sqlite");
  if (arquivo !== ":memory:") mkdirSync(dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec("PRAGMA journal_mode = WAL");
  const executar = async (sql, params) => {
    const st = db.prepare(sql);
    return /^\s*(SELECT|WITH)/i.test(sql) ? st.all(...params) : (st.run(...params), []);
  };
  return montar(executar, "sqlite", () => db.close());
}

export async function abrirPostgres(url) {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  const executar = async (sql, params) => (await pool.query(sql, params)).rows;
  return montar(executar, "pg", () => pool.end());
}

export async function abrirStore() {
  const store = process.env.DATABASE_URL
    ? await abrirPostgres(process.env.DATABASE_URL)
    : await abrirSqlite(process.env.SQLITE_PATH || "data/tickets.db");
  await store.iniciar();
  return store;
}
