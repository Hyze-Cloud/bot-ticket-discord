/** Números da equipe a partir dos tickets de um período. Função pura, sem Discord. */

const media = (lista) => (lista.length ? lista.reduce((a, b) => a + b, 0) / lista.length : null);

/** 95 min → "1 h 35 min"; 40 s → "menos de 1 min". */
export function duracao(ms) {
  if (ms === null || ms === undefined) return "—";
  if (ms < 60_000) return "menos de 1 min";
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  return `${Math.round(h / 24)} dias`;
}

export function estatisticas(tickets) {
  const fechados = tickets.filter((t) => t.status === "fechado");
  const respondidos = tickets.filter((t) => t.primeira_resposta_em);
  const notas = fechados.map((t) => t.nota).filter((n) => n);

  const porAtendente = new Map();
  for (const t of fechados) {
    if (!t.assumido_por) continue;
    const a = porAtendente.get(t.assumido_por) ?? { id: t.assumido_por, fechados: 0, notas: [] };
    a.fechados += 1;
    if (t.nota) a.notas.push(t.nota);
    porAtendente.set(t.assumido_por, a);
  }

  const porCategoria = new Map();
  for (const t of tickets) porCategoria.set(t.categoria, (porCategoria.get(t.categoria) ?? 0) + 1);

  return {
    abertos: tickets.length,
    emAndamento: tickets.length - fechados.length,
    fechados: fechados.length,
    primeiraResposta: media(respondidos.map((t) => t.primeira_resposta_em - t.aberto_em)),
    resolucao: media(fechados.map((t) => t.fechado_em - t.aberto_em)),
    notaMedia: media(notas),
    avaliacoes: notas.length,
    atendentes: [...porAtendente.values()]
      .map((a) => ({ id: a.id, fechados: a.fechados, notaMedia: media(a.notas) }))
      .sort((a, b) => b.fechados - a.fechados)
      .slice(0, 5),
    categorias: [...porCategoria.entries()].sort((a, b) => b[1] - a[1]),
  };
}
