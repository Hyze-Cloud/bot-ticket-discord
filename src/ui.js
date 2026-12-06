/** Tudo que o usuário vê: painel, mensagens do ticket, formulários e botões. */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";

export const COR = 0x5865f2;
export const COR_OK = 0x23a55a;
export const COR_FECHADO = 0x4e5058;

export const ID = {
  abrir: "tk:abrir",
  formulario: "tk:form:", // + índice da categoria
  assumir: "tk:assumir",
  fechar: "tk:fechar",
  fecharForm: "tk:fechar-form",
  nota: "tk:nota:", // + id do ticket + ":" + nota
};

export const CAMPO = { descricao: "descricao", extra: "extra", motivo: "motivo" };

export const numeroFormatado = (n) => `#${String(n).padStart(4, "0")}`;

/** Nome da thread: "#0042 · Financeiro · fulano" (máximo de 100 caracteres no Discord). */
export function nomeDaThread(numero, categoria, usuario) {
  const nome = usuario.replace(/[^\p{L}\p{N}._-]/gu, "").slice(0, 32) || "membro";
  return `${numeroFormatado(numero)} · ${categoria.slice(0, 40)} · ${nome}`.slice(0, 100);
}

export function painel({ titulo, descricao, categorias }) {
  const embed = new EmbedBuilder()
    .setColor(COR)
    .setTitle(titulo || "Central de atendimento")
    .setDescription(
      descricao ||
        "Precisa de ajuda? Escolha o assunto no menu abaixo.\n\nO atendimento acontece numa conversa privada só entre você e a equipe.",
    );
  const menu = new StringSelectMenuBuilder()
    .setCustomId(ID.abrir)
    .setPlaceholder("Escolha o assunto do atendimento")
    .addOptions(
      categorias.map((c, i) => ({
        label: c.nome,
        description: c.descricao?.slice(0, 100) || undefined,
        emoji: c.emoji || undefined,
        value: String(i),
      })),
    );
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

export function formularioAbertura(indice, categoria) {
  const modal = new ModalBuilder().setCustomId(ID.formulario + indice).setTitle(`Atendimento: ${categoria.nome}`.slice(0, 45));
  const linhas = [
    new TextInputBuilder()
      .setCustomId(CAMPO.descricao)
      .setLabel("Conte o que aconteceu")
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder("Quanto mais detalhes, mais rápido a equipe consegue ajudar.")
      .setMinLength(10)
      .setMaxLength(1500)
      .setRequired(true),
  ];
  if (categoria.pergunta) {
    linhas.push(
      new TextInputBuilder()
        .setCustomId(CAMPO.extra)
        .setLabel(categoria.pergunta.slice(0, 45))
        .setStyle(TextInputStyle.Short)
        .setMaxLength(200)
        .setRequired(false),
    );
  }
  return modal.addComponents(linhas.map((l) => new ActionRowBuilder().addComponents(l)));
}

export function botoesDoTicket({ assumidoPor } = {}) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(ID.assumir)
      .setLabel(assumidoPor ? "Assumido" : "Assumir")
      .setEmoji("🙋")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(Boolean(assumidoPor)),
    new ButtonBuilder().setCustomId(ID.fechar).setLabel("Fechar ticket").setEmoji("🔒").setStyle(ButtonStyle.Danger),
  );
}

export function boasVindasDoTicket({ ticket, categoria, autorId, descricao, extra, cargoStaff }) {
  const embed = new EmbedBuilder()
    .setColor(COR)
    .setTitle(`Ticket ${numeroFormatado(ticket.numero)} · ${categoria.nome}`)
    .setDescription(
      `Olá, <@${autorId}>! Recebemos seu pedido. Alguém da equipe vai responder por aqui.\n` +
        "Enquanto isso, mande prints ou qualquer detalhe que ajude.",
    )
    .addFields({ name: "O que aconteceu", value: descricao.slice(0, 1024) })
    .setTimestamp(ticket.aberto_em);
  if (extra) embed.addFields({ name: categoria.pergunta.slice(0, 256), value: extra.slice(0, 1024) });
  return {
    // Mencionar o cargo é o que coloca a equipe dentro da thread privada.
    content: cargoStaff ? `<@${autorId}> <@&${cargoStaff}>` : `<@${autorId}>`,
    embeds: [embed],
    components: [botoesDoTicket()],
    allowedMentions: { users: [autorId], roles: cargoStaff ? [cargoStaff] : [] },
  };
}

export function formularioFechamento() {
  return new ModalBuilder()
    .setCustomId(ID.fecharForm)
    .setTitle("Fechar ticket")
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId(CAMPO.motivo)
          .setLabel("Motivo (aparece na transcrição)")
          .setStyle(TextInputStyle.Short)
          .setPlaceholder("Ex.: resolvido, sem resposta, duplicado")
          .setMaxLength(200)
          .setRequired(false),
      ),
    );
}

export function resumoDoFechamento({ ticket, servidor, fechadoPor }) {
  return new EmbedBuilder()
    .setColor(COR_FECHADO)
    .setTitle(`Ticket ${numeroFormatado(ticket.numero)} fechado`)
    .addFields(
      { name: "Aberto por", value: `<@${ticket.autor_id}>`, inline: true },
      { name: "Fechado por", value: fechadoPor ? `<@${fechadoPor}>` : "Automático", inline: true },
      { name: "Atendente", value: ticket.assumido_por ? `<@${ticket.assumido_por}>` : "—", inline: true },
      { name: "Assunto", value: ticket.categoria, inline: true },
      { name: "Motivo", value: ticket.motivo || "—", inline: true },
    )
    .setFooter({ text: servidor })
    .setTimestamp(ticket.fechado_em);
}

export function pedidoDeNota(ticket, servidor) {
  const embed = new EmbedBuilder()
    .setColor(COR)
    .setTitle(`Seu atendimento ${numeroFormatado(ticket.numero)} foi encerrado`)
    .setDescription(
      `Obrigado por falar com **${servidor}**. A conversa completa está no arquivo anexo.\n\nComo foi o atendimento?`,
    );
  const linha = new ActionRowBuilder().addComponents(
    [1, 2, 3, 4, 5].map((n) =>
      new ButtonBuilder()
        .setCustomId(`${ID.nota}${ticket.id}:${n}`)
        .setLabel("★".repeat(n))
        .setStyle(n >= 4 ? ButtonStyle.Success : ButtonStyle.Secondary),
    ),
  );
  return { embeds: [embed], components: [linha] };
}
