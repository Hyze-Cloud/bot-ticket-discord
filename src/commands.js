/** Comandos de barra. Toda a configuração acontece aqui, dentro do Discord. */
import {
  ChannelType,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { duracao, estatisticas } from "./stats.js";
import { ehEquipe } from "./tickets.js";
import { COR, painel } from "./ui.js";

const efemero = (content) => ({ content, flags: MessageFlags.Ephemeral });
const MAX_CATEGORIAS = 25; // limite de opções de um menu do Discord

export const definicoes = [
  new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Configura o bot de tickets neste servidor")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addRoleOption((o) => o.setName("cargo_equipe").setDescription("Cargo de quem atende os tickets").setRequired(true))
    .addChannelOption((o) =>
      o
        .setName("canal_logs")
        .setDescription("Canal que recebe a transcrição e a nota de cada ticket fechado")
        .addChannelTypes(ChannelType.GuildText),
    )
    .addIntegerOption((o) =>
      o
        .setName("fechar_parados_horas")
        .setDescription("Fecha sozinho o ticket sem mensagens por X horas (0 desliga)")
        .setMinValue(0)
        .setMaxValue(720),
    ),

  new SlashCommandBuilder()
    .setName("painel")
    .setDescription("Publica o painel para abrir tickets")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addChannelOption((o) =>
      o.setName("canal").setDescription("Onde publicar (padrão: este canal)").addChannelTypes(ChannelType.GuildText),
    )
    .addStringOption((o) => o.setName("titulo").setDescription("Título do painel").setMaxLength(256))
    .addStringOption((o) => o.setName("descricao").setDescription("Texto do painel (use \\n para quebrar linha)").setMaxLength(2000)),

  new SlashCommandBuilder()
    .setName("categoria")
    .setDescription("Gerencia os assuntos do menu de tickets")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) =>
      s
        .setName("adicionar")
        .setDescription("Adiciona um assunto ao menu")
        .addStringOption((o) => o.setName("nome").setDescription("Ex.: Financeiro").setRequired(true).setMaxLength(50))
        .addStringOption((o) => o.setName("descricao").setDescription("Aparece embaixo do nome no menu").setMaxLength(100))
        .addStringOption((o) => o.setName("emoji").setDescription("Um emoji, ex.: 💳"))
        .addStringOption((o) =>
          o.setName("pergunta").setDescription("Pergunta extra no formulário, ex.: Número do pedido").setMaxLength(45),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("remover")
        .setDescription("Remove um assunto do menu")
        .addStringOption((o) => o.setName("nome").setDescription("Assunto").setRequired(true).setAutocomplete(true)),
    )
    .addSubcommand((s) => s.setName("listar").setDescription("Mostra os assuntos atuais")),

  new SlashCommandBuilder()
    .setName("tickets")
    .setDescription("Números do atendimento: volume, tempo de resposta e notas")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) =>
      o
        .setName("periodo")
        .setDescription("Período")
        .addChoices({ name: "7 dias", value: 7 }, { name: "30 dias", value: 30 }, { name: "90 dias", value: 90 }),
    ),

  new SlashCommandBuilder()
    .setName("ticket")
    .setDescription("Ações dentro de um ticket")
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) =>
      s
        .setName("adicionar")
        .setDescription("Coloca alguém neste ticket")
        .addUserOption((o) => o.setName("usuario").setDescription("Quem entra").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("remover")
        .setDescription("Tira alguém deste ticket")
        .addUserOption((o) => o.setName("usuario").setDescription("Quem sai").setRequired(true)),
    ),
].map((c) => c.toJSON());

/** Aceita emoji unicode ou de servidor (<:nome:id>). Texto comum vira undefined para o menu não quebrar. */
export function emojiValido(texto) {
  const s = (texto ?? "").trim();
  if (!s) return undefined;
  if (/^<a?:\w{2,32}:\d{17,20}>$/.test(s)) return s;
  if (/^\p{Extended_Pictographic}(️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*$/u.test(s)) return s;
  if (/^\p{Regional_Indicator}{2}$/u.test(s)) return s;
  return undefined;
}

export function criarComandos({ store }) {
  async function setup(i) {
    const cargo = i.options.getRole("cargo_equipe", true);
    const logs = i.options.getChannel("canal_logs");
    const horas = i.options.getInteger("fechar_parados_horas");
    const mudancas = { cargo_staff: cargo.id };
    if (logs) mudancas.canal_logs = logs.id;
    if (horas !== null) mudancas.inativo_horas = horas;
    const config = await store.salvarConfig(i.guildId, mudancas);

    const avisos = [];
    if (logs) {
      const falta = logs.permissionsFor(i.guild.members.me)?.missing([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
      ]);
      if (falta?.length) avisos.push(`⚠️ Não consigo enviar arquivos em ${logs}. Falta: ${falta.join(", ")}.`);
    }

    const embed = new EmbedBuilder()
      .setColor(COR)
      .setTitle("Tickets configurados")
      .addFields(
        { name: "Equipe", value: `<@&${config.cargo_staff}>`, inline: true },
        { name: "Logs", value: config.canal_logs ? `<#${config.canal_logs}>` : "não definido", inline: true },
        {
          name: "Fechar parados",
          value: config.inativo_horas ? `após ${config.inativo_horas} h sem mensagens` : "desligado",
          inline: true,
        },
        { name: "Assuntos", value: config.categorias.map((c) => `${c.emoji ?? "•"} ${c.nome}`).join("\n") },
      )
      .setFooter({ text: "Próximo passo: /painel no canal de atendimento" });
    await i.reply({ content: avisos.join("\n") || undefined, embeds: [embed], flags: MessageFlags.Ephemeral });
  }

  async function publicarPainel(i) {
    const canal = i.options.getChannel("canal") ?? i.channel;
    if (canal.type !== ChannelType.GuildText) return i.reply(efemero("Escolha um canal de texto comum."));
    const falta = canal.permissionsFor(i.guild.members.me)?.missing([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.CreatePrivateThreads,
      PermissionFlagsBits.SendMessagesInThreads,
      PermissionFlagsBits.ManageThreads,
    ]);
    if (falta?.length) return i.reply(efemero(`Preciso destas permissões em ${canal}: ${falta.join(", ")}.`));

    const config = await store.config(i.guildId);
    if (!config.cargo_staff) return i.reply(efemero("Rode /setup antes, para eu saber quem é a equipe."));
    if (!config.categorias.length) return i.reply(efemero("Adicione pelo menos um assunto com /categoria adicionar."));

    const descricao = i.options.getString("descricao")?.replace(/\\n/g, "\n");
    await canal.send(painel({ titulo: i.options.getString("titulo"), descricao, categorias: config.categorias }));
    await i.reply(efemero(`Painel publicado em ${canal}. Os tickets abrem como conversas privadas dentro dele.`));
  }

  async function categoria(i) {
    const sub = i.options.getSubcommand();
    const config = await store.config(i.guildId);
    const lista = [...config.categorias];

    if (sub === "listar") {
      const texto = lista
        .map((c, n) => `**${n + 1}.** ${c.emoji ?? "•"} ${c.nome}${c.descricao ? ` · ${c.descricao}` : ""}${c.pergunta ? `\n  ↳ pergunta extra: ${c.pergunta}` : ""}`)
        .join("\n");
      return i.reply(efemero(texto || "Nenhum assunto. Use /categoria adicionar."));
    }

    if (sub === "adicionar") {
      const nome = i.options.getString("nome", true).trim();
      if (lista.length >= MAX_CATEGORIAS) return i.reply(efemero("O menu do Discord aceita no máximo 25 assuntos."));
      if (lista.some((c) => c.nome.toLowerCase() === nome.toLowerCase())) return i.reply(efemero(`Já existe o assunto "${nome}".`));
      const emojiTexto = i.options.getString("emoji");
      const emoji = emojiValido(emojiTexto);
      lista.push({
        nome,
        descricao: i.options.getString("descricao")?.trim() || undefined,
        emoji,
        pergunta: i.options.getString("pergunta")?.trim() || undefined,
      });
      await store.salvarConfig(i.guildId, { categorias: lista });
      const aviso = emojiTexto && !emoji ? ' (o emoji não era válido e ficou de fora)' : "";
      return i.reply(efemero(`Assunto "${nome}" adicionado${aviso}. Rode /painel de novo para atualizar o menu.`));
    }

    if (sub === "remover") {
      const nome = i.options.getString("nome", true);
      const restante = lista.filter((c) => c.nome !== nome);
      if (restante.length === lista.length) return i.reply(efemero(`Não encontrei o assunto "${nome}".`));
      await store.salvarConfig(i.guildId, { categorias: restante });
      return i.reply(efemero(`Assunto "${nome}" removido. Rode /painel de novo para atualizar o menu.`));
    }
  }

  async function autocompletarCategoria(i) {
    const config = await store.config(i.guildId);
    const busca = i.options.getFocused().toLowerCase();
    await i.respond(
      config.categorias
        .filter((c) => c.nome.toLowerCase().includes(busca))
        .slice(0, 25)
        .map((c) => ({ name: c.nome, value: c.nome })),
    );
  }

  async function relatorio(i) {
    const dias = i.options.getInteger("periodo") ?? 30;
    const lista = await store.ticketsDesde(i.guildId, Date.now() - dias * 86_400_000);
    const s = estatisticas(lista);
    const nota = (n) => (n ? `${n.toFixed(1).replace(".", ",")} ★` : "—");
    const embed = new EmbedBuilder()
      .setColor(COR)
      .setTitle(`Atendimento nos últimos ${dias} dias`)
      .addFields(
        { name: "Abertos", value: String(s.abertos), inline: true },
        { name: "Fechados", value: String(s.fechados), inline: true },
        { name: "Em andamento", value: String(s.emAndamento), inline: true },
        { name: "1ª resposta (média)", value: duracao(s.primeiraResposta), inline: true },
        { name: "Resolução (média)", value: duracao(s.resolucao), inline: true },
        { name: "Nota média", value: `${nota(s.notaMedia)} (${s.avaliacoes} avaliações)`, inline: true },
        {
          name: "Quem mais atendeu",
          value: s.atendentes.map((a, n) => `${n + 1}. <@${a.id}> · ${a.fechados} tickets · ${nota(a.notaMedia)}`).join("\n") || "—",
        },
        { name: "Assuntos", value: s.categorias.map(([c, n]) => `${c}: ${n}`).join(" · ") || "—" },
      );
    await i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }

  async function acaoNoTicket(i) {
    const ticket = await store.ticketPorThread(i.channelId);
    if (!ticket || ticket.status !== "aberto") return i.reply(efemero("Use este comando dentro de um ticket aberto."));
    const config = await store.config(i.guildId);
    if (!ehEquipe(i.member, config)) return i.reply(efemero("Só a equipe pode mudar quem participa do ticket."));
    const usuario = i.options.getUser("usuario", true);
    if (i.options.getSubcommand() === "adicionar") {
      await i.channel.members.add(usuario.id);
      return i.reply({ content: `➕ <@${usuario.id}> entrou no ticket.`, allowedMentions: { parse: [] } });
    }
    if (usuario.id === ticket.autor_id) return i.reply(efemero("Quem abriu o ticket não pode ser removido."));
    await i.channel.members.remove(usuario.id);
    return i.reply({ content: `➖ <@${usuario.id}> saiu do ticket.`, allowedMentions: { parse: [] } });
  }

  const porNome = { setup, painel: publicarPainel, categoria, tickets: relatorio, ticket: acaoNoTicket };
  return {
    executar: (i) => porNome[i.commandName]?.(i),
    autocompletar: (i) => (i.commandName === "categoria" ? autocompletarCategoria(i) : undefined),
  };
}
