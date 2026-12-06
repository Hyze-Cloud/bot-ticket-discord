import { Client, Events, GatewayIntentBits, MessageFlags, Partials } from "discord.js";
import { criarComandos, definicoes } from "./commands.js";
import { abrirStore } from "./store.js";
import { criarTickets } from "./tickets.js";
import { ID } from "./ui.js";

const TOKEN = process.env.DISCORD_TOKEN;
if (!TOKEN) {
  console.error("Defina DISCORD_TOKEN com o token do bot (Discord Developer Portal → Bot → Reset Token).");
  process.exit(1);
}

const store = await abrirStore();
const client = new Client({
  // Message Content é a única intent privilegiada: sem ela o Discord entrega as mensagens vazias e a
  // transcrição sairia sem texto. Ative em Developer Portal → Bot → Message Content Intent.
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  partials: [Partials.Channel],
});
const tickets = criarTickets({ client, store });
const comandos = criarComandos({ store });

client.once(Events.ClientReady, async (c) => {
  // Com GUILD_ID os comandos aparecem na hora nesse servidor; sem ele, valem para todos (pode levar alguns minutos).
  const guildId = process.env.GUILD_ID;
  if (guildId) await c.application.commands.set(definicoes, guildId);
  else await c.application.commands.set(definicoes);
  console.log(`Online como ${c.user.tag} em ${c.guilds.cache.size} servidor(es). Comandos ${guildId ? "do servidor" : "globais"} registrados.`);

  setInterval(() => tickets.fecharParados().catch((e) => console.warn(e.message)), 10 * 60_000);
  tickets.fecharParados().catch((e) => console.warn(e.message));
});

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.isChatInputCommand()) return await comandos.executar(i);
    if (i.isAutocomplete()) return await comandos.autocompletar(i);
    if (i.isStringSelectMenu() && i.customId === ID.abrir) return await tickets.aoEscolherCategoria(i);
    if (i.isModalSubmit() && i.customId.startsWith(ID.formulario)) return await tickets.aoEnviarFormulario(i);
    if (i.isModalSubmit() && i.customId === ID.fecharForm) return await tickets.aoConfirmarFechamento(i);
    if (i.isButton() && i.customId === ID.assumir) return await tickets.aoAssumir(i);
    if (i.isButton() && i.customId === ID.fechar) return await tickets.aoPedirFechamento(i);
    if (i.isButton() && i.customId.startsWith(ID.nota)) return await tickets.aoAvaliar(i);
  } catch (erro) {
    console.error(`Erro em ${i.customId ?? i.commandName}:`, erro);
    if (!i.isRepliable()) return;
    const resposta = { content: "Algo deu errado. Tente de novo em instantes.", flags: MessageFlags.Ephemeral };
    await (i.deferred || i.replied ? i.followUp(resposta) : i.reply(resposta)).catch(() => {});
  }
});

client.on(Events.MessageCreate, (m) => tickets.aoReceberMensagem(m).catch((e) => console.warn(e.message)));
client.on(Events.ThreadDelete, (t) => tickets.esquecerThread(t.id));

async function desligar() {
  await client.destroy();
  await store.fechar();
  process.exit(0);
}
process.on("SIGTERM", desligar);
process.on("SIGINT", desligar);

await client.login(TOKEN);
