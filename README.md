# Bot de tickets para Discord

Atendimento organizado no seu servidor, em português: cada ticket vira uma conversa privada, a conversa inteira é salva em HTML quando fecha, quem abriu dá uma nota de 1 a 5 e a equipe vê o tempo de resposta. Tudo se configura por comandos, sem mexer no código.

[![Deploy na Hyze](.github/deploy-na-hyze.svg)](https://hyzecloud.com/pt-br/signup?utm_source=github&utm_medium=readme&utm_campaign=bot-ticket-discord)

![Transcrição de um ticket fechado](.github/transcricao.png)
<sub>Transcrição gerada pelo bot. Servidor, pessoas e conversa são ilustrativos.</sub>

## O que ele faz

- **Painel com menu de assuntos.** Até 25 assuntos (Suporte, Financeiro, Denúncia…), cada um com emoji, descrição e uma pergunta extra opcional, como "Número do pedido".
- **Ticket em thread privada.** Não cria um canal por ticket: a conversa abre dentro do canal do painel e só quem abriu e a equipe veem. O servidor não vira uma lista de `ticket-0001`, `ticket-0002`…
- **Um ticket por pessoa.** Quem já tem um aberto recebe o link dele em vez de abrir outro.
- **Assumir.** Alguém da equipe clica em "Assumir" e todo mundo sabe quem está cuidando.
- **Transcrição em HTML.** Ao fechar, a conversa inteira vai num arquivo que abre em qualquer navegador e parece o Discord, com anexos, embeds e quem é da equipe. Vai para o canal de logs e para a DM de quem abriu.
- **Nota de 1 a 5.** Junto com a transcrição, quem abriu recebe botões de estrelas na DM. A nota aparece no canal de logs.
- **Números da equipe.** `/tickets` mostra quantos abriram e fecharam, o tempo médio da primeira resposta, o tempo para resolver, a nota média e quem mais atendeu, em 7, 30 ou 90 dias.
- **Fecha ticket parado.** Opcional: fecha sozinho o ticket sem mensagens há X horas, com transcrição e tudo.
- **Banco à escolha.** SQLite num arquivo (nada para instalar) ou PostgreSQL com `DATABASE_URL`.

## Comandos

| Comando | Quem usa | Para quê |
|---|---|---|
| `/setup cargo_equipe [canal_logs] [fechar_parados_horas]` | admin | Define a equipe, o canal das transcrições e o fechamento automático |
| `/categoria adicionar nome [descricao] [emoji] [pergunta]` | admin | Adiciona um assunto ao menu |
| `/categoria remover nome` · `/categoria listar` | admin | Remove ou lista os assuntos |
| `/painel [canal] [titulo] [descricao]` | admin | Publica o painel. Rode de novo depois de mudar os assuntos |
| `/tickets [periodo]` | admin | Números do atendimento |
| `/ticket adicionar usuario` · `/ticket remover usuario` | equipe | Coloca ou tira alguém do ticket aberto |

Os comandos de admin pedem a permissão **Gerenciar servidor**. Dá para mudar quem vê cada um em Configurações do servidor → Integrações.

## Criar o bot no Discord

1. Em [discord.com/developers/applications](https://discord.com/developers/applications), crie uma aplicação e abra **Bot**.
2. Clique em **Reset Token** e guarde o token: ele é a senha do bot.
3. Ainda em **Bot**, ative **Message Content Intent**. Sem ela o Discord entrega as mensagens vazias e a transcrição sairia sem texto.
4. Convide o bot com este link, trocando `SEU_CLIENT_ID` pelo **Application ID** da página General Information:

   ```
   https://discord.com/oauth2/authorize?client_id=SEU_CLIENT_ID&scope=bot+applications.commands&permissions=360777501696
   ```

   O link já pede só o necessário: ver canais, enviar mensagens, links e arquivos, ler o histórico, mencionar o cargo da equipe e criar e gerenciar threads privadas.

## Rodar no seu PC

Precisa do Node.js 22.13 ou mais novo.

```bash
git clone https://github.com/Hyze-Cloud/bot-ticket-discord.git
cd bot-ticket-discord
npm install
DISCORD_TOKEN=seu_token GUILD_ID=id_do_servidor npm start
```

No Discord:

1. `/setup cargo_equipe:@Equipe canal_logs:#logs-tickets fechar_parados_horas:48`
2. No canal de atendimento: `/painel`
3. Teste abrindo um ticket com outra conta.

Para testar a transcrição, as estatísticas e o banco sem conectar no Discord: `npm test`.

## Deixar online 24 horas

No seu PC, o bot sai do ar quando o computador desliga ou a internet cai, e quem abrir ticket nessa hora fica sem resposta. Para ficar no ar o dia todo, ele precisa rodar num servidor.

Na [Hyze Cloud](https://hyzecloud.com/pt-br/bot-discord?utm_source=github&utm_medium=readme&utm_campaign=bot-ticket-discord):

1. Faça um fork deste repositório, ou baixe o ZIP (sem a pasta `node_modules`).
2. Crie a conta e um app novo, conectando o fork do GitHub ou enviando o ZIP. A Hyze reconhece o projeto Node.js sozinha.
3. Crie um banco **PostgreSQL** no mesmo painel e copie a URL de conexão.
4. Em variáveis, cadastre `DISCORD_TOKEN` e `DATABASE_URL`.
5. Faça o deploy. O log mostra `Online como …` quando o bot entra.

Use o PostgreSQL na hospedagem: o disco do app é recriado a cada deploy, e um SQLite guardado nele perderia os tickets e a configuração.

O plano Starter custa R$ 5,99 por mês, com 1 GB de memória para dividir entre o bot e o banco, servidores em São Paulo e pagamento por Pix ou cartão. Dá para testar 7 dias grátis, sem cartão.

Funciona em qualquer servidor com Node.js 22.13: o código não depende da Hyze.

## Variáveis

| Variável | Para quê | Padrão |
|---|---|---|
| `DISCORD_TOKEN` | Token do bot (obrigatório) | — |
| `GUILD_ID` | Registra os comandos só nesse servidor, na hora. Sem ela, os comandos valem para todos os servidores do bot e podem levar alguns minutos para aparecer | sem |
| `DATABASE_URL` | PostgreSQL. Use em hospedagem | sem: usa SQLite |
| `SQLITE_PATH` | Arquivo do SQLite | `data/tickets.db` |

Veja o `.env.example`.

## Como funciona por dentro

```
src/
  index.js       conexão com o Discord e roteamento das interações
  commands.js    comandos de barra (/setup, /painel, /categoria, /tickets, /ticket)
  tickets.js     abrir, assumir, fechar, avaliar e fechar parados
  transcript.js  HTML da transcrição (função pura, testada sem Discord)
  stats.js       números do /tickets
  store.js       SQLite ou PostgreSQL, mesma interface
  ui.js          painel, formulários, botões e embeds
test/
  tickets.test.js
```

Algumas escolhas:

- **Thread privada em vez de canal.** Canal por ticket esbarra no limite de 500 canais do servidor e polui a lista. Thread privada não tem esse limite e o histórico fica guardado no canal do painel.
- **A equipe entra por menção.** Mencionar o cargo na primeira mensagem é o que coloca os membros da equipe dentro da thread privada. Quem tem **Gerenciar threads** vê todas mesmo sem menção.
- **Primeira resposta registrada uma vez só,** direto no banco (`COALESCE`), então duas mensagens ao mesmo tempo não bagunçam a métrica.
- **A transcrição escapa tudo** o que veio do usuário e só aceita links `http(s)`, para que um ticket não injete script no HTML.
- **Abertura em fila por servidor,** para um clique duplo não criar dois tickets com o mesmo número.

## Licença

MIT. Use, mude e hospede onde quiser.

---

Feito pela [Hyze Cloud](https://hyzecloud.com/pt-br?utm_source=github&utm_medium=readme&utm_campaign=bot-ticket-discord), hospedagem brasileira de sites, APIs e bots.
