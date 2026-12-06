/**
 * Transcrição do ticket em um único arquivo HTML, sem dependências: abre em qualquer navegador,
 * mesmo offline, e fica parecida com o próprio Discord.
 *
 * Função pura: recebe dados simples (não objetos do discord.js), o que deixa testar sem conectar.
 */

const escapar = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const URL_SEGURA = /^https?:\/\/[^\s"'<>]+$/i;

/** Markdown do Discord (o básico): código, negrito, itálico, riscado, citação e links. Sempre escapa antes. */
export function markdown(texto, nomes = {}) {
  const blocos = [];
  // Blocos de código primeiro: o que está dentro deles não é formatado.
  let s = String(texto ?? "").replace(/```(?:[\w-]+\n)?([\s\S]*?)```/g, (_, code) => {
    blocos.push(`<pre><code>${escapar(code.replace(/^\n|\n$/g, ""))}</code></pre>`);
    return `\u0000${blocos.length - 1}\u0000`;
  });
  s = escapar(s);
  s = s
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_\n]+)__/g, "<u>$1</u>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/~~([^~\n]+)~~/g, "<s>$1</s>")
    .replace(/^&gt; (.*)$/gm, "<blockquote>$1</blockquote>")
    .replace(/&lt;@!?(\d+)&gt;/g, (_, id) => `<span class="mencao">@${escapar(nomes[id] ?? "usuário")}</span>`)
    .replace(/&lt;@&amp;(\d+)&gt;/g, () => `<span class="mencao">@cargo</span>`)
    .replace(/(https?:\/\/[^\s<]+)/g, (url) => {
      const limpa = url.replace(/&amp;/g, "&");
      return URL_SEGURA.test(limpa) ? `<a href="${escapar(limpa)}" target="_blank" rel="noopener">${url}</a>` : url;
    })
    .replace(/\n/g, "<br>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => blocos[Number(i)]);
}

const dataHora = (ms, fuso) =>
  new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: fuso }).format(new Date(ms));

const iniciais = (nome) => escapar((nome || "?").trim().slice(0, 1).toUpperCase());

function avatar(m) {
  if (m.autor.avatar && URL_SEGURA.test(m.autor.avatar)) {
    return `<img class="av" src="${escapar(m.autor.avatar)}" alt="" loading="lazy">`;
  }
  return `<div class="av vazio">${iniciais(m.autor.nome)}</div>`;
}

function anexos(m) {
  return (m.anexos ?? [])
    .filter((a) => URL_SEGURA.test(a.url))
    .map((a) =>
      /\.(png|jpe?g|gif|webp)(\?|$)/i.test(a.nome)
        ? `<a href="${escapar(a.url)}" target="_blank" rel="noopener"><img class="img" src="${escapar(a.url)}" alt="${escapar(a.nome)}" loading="lazy"></a>`
        : `<a class="arquivo" href="${escapar(a.url)}" target="_blank" rel="noopener">📎 ${escapar(a.nome)}</a>`,
    )
    .join("");
}

function embeds(m, nomes) {
  return (m.embeds ?? [])
    .filter((e) => e.titulo || e.descricao || e.campos?.length)
    .map(
      (e) => `<div class="embed" style="border-color:${/^#[0-9a-f]{6}$/i.test(e.cor ?? "") ? e.cor : "#5865f2"}">
        ${e.titulo ? `<div class="e-tit">${escapar(e.titulo)}</div>` : ""}
        ${e.descricao ? `<div class="e-desc">${markdown(e.descricao, nomes)}</div>` : ""}
        ${(e.campos ?? []).map((c) => `<div class="e-campo"><b>${escapar(c.nome)}</b><div>${markdown(c.valor, nomes)}</div></div>`).join("")}
      </div>`,
    )
    .join("");
}

/**
 * @param {object} p
 * @param {{nome: string, icone?: string}} p.servidor
 * @param {{numero: number, categoria: string, aberto_em: number, fechado_em?: number, motivo?: string}} p.ticket
 * @param {{autor: {id: string, nome: string, avatar?: string, bot?: boolean, staff?: boolean}, conteudo: string, criado_em: number, anexos?: object[], embeds?: object[]}[]} p.mensagens
 *   em ordem cronológica
 * @param {string} [p.fuso] fuso IANA para as datas (padrão São Paulo)
 */
export function renderTranscricao({ servidor, ticket, mensagens, fuso = "America/Sao_Paulo" }) {
  const nomes = Object.fromEntries(mensagens.map((m) => [m.autor.id, m.autor.nome]));
  const participantes = new Set(mensagens.filter((m) => !m.autor.bot).map((m) => m.autor.id)).size;

  let anterior = null;
  const corpo = mensagens
    .map((m) => {
      // Mensagens seguidas da mesma pessoa em até 7 min ficam agrupadas, como no Discord.
      const agrupa = anterior && anterior.autor.id === m.autor.id && m.criado_em - anterior.criado_em < 7 * 60_000;
      anterior = m;
      const selo = m.autor.bot ? '<span class="selo">BOT</span>' : m.autor.staff ? '<span class="selo staff">EQUIPE</span>' : "";
      const conteudo = `${m.conteudo ? `<div class="txt">${markdown(m.conteudo, nomes)}</div>` : ""}${embeds(m, nomes)}${anexos(m)}`;
      if (agrupa) return `<div class="msg cont"><div class="av-esp"></div><div class="corpo">${conteudo}</div></div>`;
      return `<div class="msg">${avatar(m)}<div class="corpo">
        <div class="cab"><span class="nome">${escapar(m.autor.nome)}</span>${selo}<span class="hora">${dataHora(m.criado_em, fuso)}</span></div>
        ${conteudo}</div></div>`;
    })
    .join("\n");

  const titulo = `Ticket #${String(ticket.numero).padStart(4, "0")} · ${ticket.categoria}`;
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapar(titulo)} · ${escapar(servidor.nome)}</title>
<style>
:root{--fundo:#313338;--fundo2:#2b2d31;--texto:#dbdee1;--fraco:#949ba4;--link:#00a8fc;--borda:#3f4147}
*{box-sizing:border-box}body{margin:0;background:var(--fundo);color:var(--texto);font:15px/1.4 "gg sans","Noto Sans",system-ui,sans-serif}
header{background:var(--fundo2);border-bottom:1px solid var(--borda);padding:20px 24px;display:flex;gap:16px;align-items:center}
header img,header .ico{width:56px;height:56px;border-radius:16px;object-fit:cover;background:#5865f2;display:grid;place-items:center;font-weight:700;font-size:22px;color:#fff}
header h1{font-size:18px;margin:0 0 4px}header p{margin:0;color:var(--fraco);font-size:13px}
.info{display:flex;flex-wrap:wrap;gap:8px 24px;padding:12px 24px;border-bottom:1px solid var(--borda);font-size:13px;color:var(--fraco)}
.info b{color:var(--texto);font-weight:600}
main{padding:12px 0 40px}.msg{display:flex;gap:16px;padding:4px 24px}.msg:not(.cont){margin-top:14px}.msg:hover{background:#2e3035}
.av,.av-esp{width:40px;height:40px;flex:none;border-radius:50%}.av.vazio{background:#5865f2;color:#fff;display:grid;place-items:center;font-weight:700}
.av-esp{height:0}.corpo{min-width:0;flex:1}.cab{display:flex;align-items:baseline;gap:8px}.nome{font-weight:600;color:#f2f3f5}
.hora{color:var(--fraco);font-size:12px}.selo{background:#5865f2;color:#fff;font-size:10px;font-weight:700;border-radius:4px;padding:1px 5px}
.selo.staff{background:#23a55a}.txt{white-space:normal;overflow-wrap:anywhere}a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
code{background:var(--fundo2);border-radius:4px;padding:1px 4px;font-family:ui-monospace,Consolas,monospace;font-size:13px}
pre{background:var(--fundo2);border:1px solid var(--borda);border-radius:6px;padding:10px;overflow-x:auto;margin:6px 0}pre code{background:none;padding:0}
blockquote{margin:2px 0;padding-left:10px;border-left:4px solid #4e5058}.mencao{background:rgba(88,101,242,.3);color:#c9cdfb;border-radius:3px;padding:0 2px}
.embed{background:var(--fundo2);border-left:4px solid;border-radius:4px;padding:10px 14px;margin:6px 0;max-width:520px}
.e-tit{font-weight:600;margin-bottom:4px}.e-desc{font-size:14px}.e-campo{margin-top:8px;font-size:14px}
.img{max-width:min(400px,100%);max-height:300px;border-radius:8px;margin-top:6px;display:block}
.arquivo{display:inline-block;margin-top:6px;background:var(--fundo2);border:1px solid var(--borda);border-radius:6px;padding:8px 12px}
footer{color:var(--fraco);font-size:12px;text-align:center;padding:16px;border-top:1px solid var(--borda)}
@media(max-width:600px){.msg{padding:4px 12px;gap:10px}header,.info{padding-left:12px;padding-right:12px}}
</style></head><body>
<header>${servidor.icone && URL_SEGURA.test(servidor.icone) ? `<img src="${escapar(servidor.icone)}" alt="">` : `<div class="ico">${iniciais(servidor.nome)}</div>`}
<div><h1>${escapar(titulo)}</h1><p>${escapar(servidor.nome)}</p></div></header>
<div class="info"><span>Aberto em <b>${dataHora(ticket.aberto_em, fuso)}</b></span>
${ticket.fechado_em ? `<span>Fechado em <b>${dataHora(ticket.fechado_em, fuso)}</b></span>` : ""}
<span><b>${mensagens.length}</b> mensagens</span><span><b>${participantes}</b> participantes</span>
${ticket.motivo ? `<span>Motivo: <b>${escapar(ticket.motivo)}</b></span>` : ""}</div>
<main>
${corpo || '<p style="padding:0 24px;color:var(--fraco)">Nenhuma mensagem.</p>'}
</main>
<footer>Transcrição gerada pelo bot de tickets · os anexos continuam hospedados no Discord</footer>
</body></html>`;
}
