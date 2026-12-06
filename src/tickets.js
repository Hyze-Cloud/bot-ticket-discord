/** O ciclo de vida do ticket: abrir, assumir, registrar respostas, fechar e avaliar. */
import { randomUUID } from "node:crypto";
import { AttachmentBuilder, ChannelType, MessageFlags, PermissionFlagsBits } from "discord.js";
import { renderTranscricao } from "./transcript.js";
import {
  CAMPO,
  ID,
  boasVindasDoTicket,
  botoesDoTicket,
  formularioAbertura,
  formularioFechamento,
  nomeDaThread,
  numeroFormatado,
  pedidoDeNota,
  resumoDoFechamento,
} from "./ui.js";

const efemero = (content) => ({ content, flags: MessageFlags.Ephemeral });

/** Equipe = tem o cargo configurado ou pode gerenciar threads/servidor. */
export function ehEquipe(membro, config) {
  if (!membro) return false;
  if (config.cargo_staff && membro.roles?.cache?.has(config.cargo_staff)) return true;
  return Boolean(
    membro.permissions?.has?.(PermissionFlagsBits.ManageThreads) || membro.permissions?.has?.(PermissionFlagsBits.ManageGuild),
  );
}

/** Abre um ticket por vez por servidor: evita dois tickets com o mesmo número num clique duplo. */
const filas = new Map();
function emFila(chave, tarefa) {
  const anterior = filas.get(chave) ?? Promise.resolve();
  const atual = anterior.then(tarefa, tarefa);
  filas.set(chave, atual.catch(() => {}));
  return atual;
}

export function criarTickets({ client, store }) {
  /** Menu do painel → abre o formulário da categoria escolhida. */
  async function aoEscolherCategoria(interacao) {
    const config = await store.config(interacao.guildId);
    const indice = Number(interacao.values[0]);
    const categoria = config.categorias[indice];
    if (!categoria) return interacao.reply(efemero("Esse assunto não existe mais. Peça para a equipe atualizar o painel."));

    const aberto = await store.ticketAbertoDe(interacao.guildId, interacao.user.id);
    if (aberto) return interacao.reply(efemero(`Você já tem um atendimento aberto: <#${aberto.thread_id}>`));

    // Volta o menu para o estado inicial, para a próxima pessoa poder escolher a mesma opção.
    await interacao.showModal(formularioAbertura(indice, categoria));
    await interacao.message.edit({ components: interacao.message.components }).catch(() => {});
  }

  /** Formulário enviado → cria a thread privada e registra o ticket. */
  async function aoEnviarFormulario(interacao) {
    await interacao.deferReply({ flags: MessageFlags.Ephemeral });
    const config = await store.config(interacao.guildId);
    const indice = Number(interacao.customId.slice(ID.formulario.length));
    const categoria = config.categorias[indice];
    if (!categoria) return interacao.editReply("Esse assunto não existe mais. Peça para a equipe atualizar o painel.");

    const canal = interacao.channel;
    if (!canal || canal.type !== ChannelType.GuildText) {
      return interacao.editReply("O painel precisa ficar num canal de texto comum para abrir as conversas privadas.");
    }
    const faltando = canal
      .permissionsFor(interacao.guild.members.me)
      ?.missing([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.CreatePrivateThreads,
        PermissionFlagsBits.SendMessagesInThreads,
        PermissionFlagsBits.ManageThreads,
      ]);
    if (faltando?.length) {
      return interacao.editReply(`Não tenho permissão para abrir tickets neste canal. Falta: ${faltando.join(", ")}.`);
    }

    const descricao = interacao.fields.getTextInputValue(CAMPO.descricao);
    const extra = categoria.pergunta ? interacao.fields.getTextInputValue(CAMPO.extra) : "";

    const resultado = await emFila(interacao.guildId, async () => {
      const aberto = await store.ticketAbertoDe(interacao.guildId, interacao.user.id);
      if (aberto) return { jaAberto: aberto };

      const numero = await store.proximoNumero(interacao.guildId);
      const thread = await canal.threads.create({
        name: nomeDaThread(numero, categoria.nome, interacao.user.username),
        type: ChannelType.PrivateThread,
        invitable: false,
        autoArchiveDuration: 10080,
        reason: `Ticket ${numeroFormatado(numero)} de ${interacao.user.tag}`,
      });
      const agora = Date.now();
      const ticket = await store.criarTicket({
        id: randomUUID(),
        guild_id: interacao.guildId,
        numero,
        thread_id: thread.id,
        autor_id: interacao.user.id,
        categoria: categoria.nome,
        status: "aberto",
        aberto_em: agora,
        ultima_atividade_em: agora,
      });
      return { ticket, thread };
    });

    if (resultado.jaAberto) return interacao.editReply(`Você já tem um atendimento aberto: <#${resultado.jaAberto.thread_id}>`);

    const { ticket, thread } = resultado;
    await thread.members.add(interacao.user.id);
    await thread.send(
      boasVindasDoTicket({ ticket, categoria, autorId: interacao.user.id, descricao, extra, cargoStaff: config.cargo_staff }),
    );
    await interacao.editReply(`Pronto! Seu atendimento foi aberto em ${thread}.`);
  }

  async function aoAssumir(interacao) {
    const ticket = await store.ticketPorThread(interacao.channelId);
    if (!ticket || ticket.status !== "aberto") return interacao.reply(efemero("Este ticket já foi encerrado."));
    const config = await store.config(interacao.guildId);
    if (!ehEquipe(interacao.member, config)) return interacao.reply(efemero("Só a equipe pode assumir tickets."));
    if (ticket.assumido_por) return interacao.reply(efemero(`Este ticket já está com <@${ticket.assumido_por}>.`));

    await store.atualizarTicket(ticket.id, { assumido_por: interacao.user.id });
    await interacao.update({ components: [botoesDoTicket({ assumidoPor: interacao.user.id })] });
    await interacao.channel.send({
      content: `🙋 <@${interacao.user.id}> assumiu este atendimento.`,
      allowedMentions: { parse: [] },
    });
  }

  async function aoPedirFechamento(interacao) {
    const ticket = await store.ticketPorThread(interacao.channelId);
    if (!ticket || ticket.status !== "aberto") return interacao.reply(efemero("Este ticket já foi encerrado."));
    const config = await store.config(interacao.guildId);
    // Quem abriu também pode encerrar o próprio ticket.
    if (interacao.user.id !== ticket.autor_id && !ehEquipe(interacao.member, config)) {
      return interacao.reply(efemero("Só a equipe ou quem abriu o ticket pode fechá-lo."));
    }
    await interacao.showModal(formularioFechamento());
  }

  async function aoConfirmarFechamento(interacao) {
    const ticket = await store.ticketPorThread(interacao.channelId);
    if (!ticket || ticket.status !== "aberto") return interacao.reply(efemero("Este ticket já foi encerrado."));
    const motivo = interacao.fields.getTextInputValue(CAMPO.motivo).trim() || "Resolvido";
    // Responde antes de arquivar: depois a thread fica travada e não aceita mais mensagens.
    await interacao.reply({
      content: `🔒 Ticket fechado por <@${interacao.user.id}> · ${motivo}. Gerando a transcrição…`,
      allowedMentions: { parse: [] },
    });
    await fechar(ticket, { fechadoPor: interacao.user.id, motivo });
  }

  /** Lê a conversa inteira (de 100 em 100, o máximo da API) em ordem cronológica. */
  async function lerMensagens(thread, config, limite = 5000) {
    const todas = [];
    let antes;
    while (todas.length < limite) {
      const lote = await thread.messages.fetch({ limit: 100, before: antes });
      if (!lote.size) break;
      todas.push(...lote.values());
      antes = lote.last().id;
      if (lote.size < 100) break;
    }
    return todas.reverse().map((m) => ({
      autor: {
        id: m.author.id,
        nome: m.member?.displayName ?? m.author.globalName ?? m.author.username,
        avatar: m.author.displayAvatarURL({ size: 64, extension: "png" }),
        bot: m.author.bot,
        staff: !m.author.bot && ehEquipe(m.member, config),
      },
      conteudo: m.content,
      criado_em: m.createdTimestamp,
      anexos: [...m.attachments.values()].map((a) => ({ nome: a.name, url: a.url })),
      embeds: m.embeds.map((e) => ({
        titulo: e.title,
        descricao: e.description,
        cor: e.hexColor,
        campos: e.fields.map((f) => ({ nome: f.name, valor: f.value })),
      })),
    }));
  }

  /**
   * Fecha o ticket: registra, gera a transcrição, manda para o canal de logs e para quem abriu (com o
   * pedido de nota), e por fim trava e arquiva a thread. Usado pelo botão e pelo fechamento automático.
   */
  async function fechar(ticket, { fechadoPor = null, motivo }) {
    const agora = Date.now();
    await store.atualizarTicket(ticket.id, { status: "fechado", fechado_em: agora, fechado_por: fechadoPor, motivo });
    const fechado = { ...ticket, status: "fechado", fechado_em: agora, fechado_por: fechadoPor, motivo };
    cacheThreads.set(ticket.thread_id, null);

    const thread = await client.channels.fetch(ticket.thread_id).catch(() => null);
    const guild = await client.guilds.fetch(ticket.guild_id);
    const config = await store.config(ticket.guild_id);
    if (!thread) return fechado; // a thread foi apagada à mão: só fica registrado

    if (!fechadoPor) await thread.send(`🔒 Ticket fechado automaticamente: ${motivo}.`).catch(() => {});

    const html = renderTranscricao({
      servidor: { nome: guild.name, icone: guild.iconURL({ size: 128, extension: "png" }) },
      ticket: fechado,
      mensagens: await lerMensagens(thread, config),
    });
    const arquivo = () =>
      new AttachmentBuilder(Buffer.from(html, "utf8"), { name: `ticket-${String(ticket.numero).padStart(4, "0")}.html` });

    if (config.canal_logs) {
      const logs = await client.channels.fetch(config.canal_logs).catch(() => null);
      await logs
        ?.send({ embeds: [resumoDoFechamento({ ticket: fechado, servidor: guild.name, fechadoPor })], files: [arquivo()] })
        .catch((e) => console.warn(`Não consegui enviar a transcrição para os logs: ${e.message}`));
    }

    const autor = await client.users.fetch(ticket.autor_id).catch(() => null);
    // DM fechada não é erro: muita gente bloqueia mensagem de servidor.
    await autor?.send({ ...pedidoDeNota(fechado, guild.name), files: [arquivo()] }).catch(() => {});

    await thread.setLocked(true).catch(() => {});
    await thread.setArchived(true).catch(() => {});
    return fechado;
  }

  /** Botão de estrelas na DM. Só quem abriu pode dar nota, e só uma vez. */
  async function aoAvaliar(interacao) {
    const [ticketId, nota] = interacao.customId.slice(ID.nota.length).split(":");
    const ticket = await store.ticketPorId(ticketId);
    if (!ticket || ticket.autor_id !== interacao.user.id) return interacao.reply(efemero("Não encontrei esse atendimento."));
    if (ticket.nota) return interacao.update({ components: [] });

    await store.atualizarTicket(ticket.id, { nota: Number(nota) });
    await interacao.update({
      embeds: interacao.message.embeds,
      components: [],
      content: `Obrigado! Você deu ${"★".repeat(Number(nota))}${"☆".repeat(5 - Number(nota))} para o atendimento.`,
    });

    const config = await store.config(ticket.guild_id);
    if (config.canal_logs) {
      const logs = await client.channels.fetch(config.canal_logs).catch(() => null);
      await logs
        ?.send({
          content: `${"★".repeat(Number(nota))} Ticket ${numeroFormatado(ticket.numero)} recebeu nota **${nota}/5** de <@${ticket.autor_id}>${ticket.assumido_por ? ` (atendente: <@${ticket.assumido_por}>)` : ""}.`,
          allowedMentions: { parse: [] },
        })
        .catch(() => {});
    }
  }

  /** Cada mensagem numa thread de ticket: marca a 1ª resposta da equipe e a última atividade. */
  const cacheThreads = new Map(); // threadId → ticketId | null, para não consultar o banco a cada mensagem
  async function aoReceberMensagem(mensagem) {
    if (mensagem.author.bot || !mensagem.channel.isThread()) return;
    let ticketId = cacheThreads.get(mensagem.channelId);
    if (ticketId === undefined) {
      const t = await store.ticketPorThread(mensagem.channelId);
      ticketId = t && t.status === "aberto" ? t.id : null;
      cacheThreads.set(mensagem.channelId, ticketId);
      if (cacheThreads.size > 5000) cacheThreads.delete(cacheThreads.keys().next().value);
    }
    if (!ticketId) return;
    const ticket = await store.ticketPorId(ticketId);
    if (!ticket || ticket.status !== "aberto") return cacheThreads.set(mensagem.channelId, null);

    const config = await store.config(mensagem.guildId);
    const respostaDaEquipe = mensagem.author.id !== ticket.autor_id && ehEquipe(mensagem.member, config);
    if (respostaDaEquipe) await store.registrarResposta(ticket.id, mensagem.createdTimestamp);
    else await store.registrarAtividade(ticket.id, mensagem.createdTimestamp);
  }

  /** Fecha tickets sem mensagens há mais tempo que o limite do servidor (`/setup inativo_horas`). */
  async function fecharParados() {
    for (const ticket of await store.ticketsParados(Date.now())) {
      cacheThreads.delete(ticket.thread_id);
      await fechar(ticket, { motivo: "sem mensagens no prazo configurado" }).catch((e) =>
        console.warn(`Falha ao fechar ticket parado ${ticket.id}: ${e.message}`),
      );
    }
  }

  return {
    aoEscolherCategoria,
    aoEnviarFormulario,
    aoAssumir,
    aoPedirFechamento,
    aoConfirmarFechamento,
    aoAvaliar,
    aoReceberMensagem,
    fecharParados,
    esquecerThread: (id) => cacheThreads.delete(id),
  };
}
