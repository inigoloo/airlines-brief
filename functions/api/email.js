// GET /api/email -> the next edition, ready for Outlook: { issue, sendDate, subject, html, images: [absolute urls], items: [...] }
// Same selection rules as the "Próxima edición" view of the web (index.html: selection / emailHTML) and tools/brief.py.
// Used by the weekly script on the editor's computer, which builds an Outlook draft with the images embedded.
import { json, editions, saveEdition, config, asset, assetExists, readVotes, madridToday, addDays } from "../../cf/lib.js";

const CATS = { FIN: "Finanzas", STR: "Estrategia", CUS: "Cliente", NET: "Red", FLT: "Flota", MRO: "MRO", APT: "Red", REG: "Estrategia", TUR: "Cliente" };
const MONTHS = ["ENE","FEB","MAR","ABR","MAY","JUN","JUL","AGO","SEP","OCT","NOV","DIC"];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDate = iso => { if(!iso) return "—"; const [y, m, d] = iso.slice(0, 10).split("-"); return `${d} ${MONTHS[+m - 1]} ${y}`; };
const isValid = n => n && n.title && n.source && /^https:\/\/\S+$/.test(n.url || "") && /^\d{4}-\d{2}-\d{2}$/.test(n.publishedAt || "");
const tier = n => (n.aiScore || 0) < 60 ? 0 : (n.aiScore || 0) >= 80 ? 3 : n.iagImpact === "directo" ? 3 : n.iagImpact === "indirecto" ? 2 : n.europe ? 1 : 0;   // 80+ compite con IAG (igual que index.html)

// Igual que index.html. Una historia, un hueco: noticias que siguen la misma historia (campo "story" o titulares casi iguales) cuentan como una (criterios.md, 21-dic)
const STORY_COLL = [["british airways","ba"],["aer lingus","aerlingus"],["air europa","aireuropa"],["air france","airfrance"],["plus ultra","plusultra"],["lufthansa technik","lht"],["charles de gaulle","cdg"],["transavia france","transavia"],["iberia express","iberiaexpress"],["air canada","aircanada"]];
const STORY_STOP = new Set("para entre desde hasta sobre tras ante pese contra como cada todo toda todos todas este esta estos estas otra otro otros otras mismo misma millones millon euros dolares libras ciento anos semana semanas meses dias vuelos vuelo rutas ruta aerolinea aerolineas aeropuerto aeropuertos pasajeros plazas verano invierno navidad enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre 2025 2026 2027 2028 nueva nuevo nuevas nuevos primer primera primero segunda segundo hace preve suma sube baja cae crece eleva recorta anuncia lanza estrena busca deja dejara quiere hacia segun tambien menos sera estara frente grupo logra record ingresos prevision resultado resultados beneficio aviones avion boeing airbus pedido mayor parte firma firman acuerdo".split(" "));
const storyNorm = t => { let s = String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); STORY_COLL.forEach(([a, b]) => { s = s.split(a).join(b); }); return s; };
const storyToks = t => new Set((storyNorm(t).match(/[a-z0-9]+/g) || []).filter(w => w === "ba" || (w.length >= 4 && !STORY_STOP.has(w))).map(w => w.slice(0, 6)));
const storyProper = t => { const s = new Set(); (String(t || "").match(/[A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñü]+/g) || []).slice(1).forEach(w => storyToks(w).forEach(x => s.add(x))); const n = storyNorm(t); STORY_COLL.forEach(([, b]) => { if(new RegExp(`\\b${b}\\b`).test(n)) s.add(b.slice(0, 6)); }); return s; };
function sameStory(a, b){
  const ka = a.story || a.id, kb = b.story || b.id;
  if(ka === kb) return true;
  const ta = storyToks(a.title), tb = storyToks(b.title), pr = new Set([...storyProper(a.title), ...storyProper(b.title)]);
  const common = [...ta].filter(x => tb.has(x));
  return common.length >= 4 && common.some(x => pr.has(x));
}
// Deja una noticia por historia: la que elija el editor, si no la más votada (con votos suficientes), si no la más reciente
function onePerStory(list, keep){
  const groups = [];
  list.forEach(n => { const g = groups.find(g => g.some(m => sameStory(m, n))); g ? g.push(n) : groups.push([n]); });
  const out = new Set(groups.map(g => g.slice().sort(keep)[0].id));
  return list.filter(n => out.has(n.id));
}

export async function onRequestGet({ request, env }){
  try{
    const base = new URL(request.url).origin;
    const [news, cfg, eds, votes] = await Promise.all([asset(env, request, "/data/news.json"), config(env, request), editions(env, request), readVotes(env).catch(() => ({}))]);
    const today = madridToday();
    const recency = n => { const age = Math.round((Date.parse(today) - Date.parse(n.publishedAt)) / 864e5); return Math.max(0, 6 - Math.max(0, age - 1)); };
    const near = n => n.iagImpact === "directo" ? 15 : n.iagImpact === "indirecto" ? 10 : n.europe ? 6 : -12;   // igual que index.html
    const prio = n => tier(n) * 101 + (n.aiScore || 0) + near(n) + recency(n);

    // Likes per news item
    const t = {};
    Object.values(votes || {}).forEach(({ v }) => Object.entries(v || {}).forEach(([nid, val]) => { if(val === 1) t[nid] = (t[nid] || 0) + 1; }));
    const net = n => t[n.id] || 0;

    const we = cfg.nextSend || today;
    // Editions already sent (the one auto-recorded for this same send date doesn't count: regenerating the draft gives the same thing)
    const past = (eds || []).filter(e => e.forSend !== we), mine = (eds || []).find(e => e.forSend === we);
    // Window: from the day the last edition was sent (so nothing overlaps, even if a send moves because of a holiday) to the day before this send
    const lastSend = past.map(e => e.forSend || String(e.sentAt || "").slice(0, 10)).filter(d => d && d < we).sort().pop();
    const ws = lastSend || addDays(we, -(+cfg.windowDays || 7));
    const sent = new Set(); past.forEach(e => (e.newsIds || []).forEach(id => sent.add(id)));
    // Same defaults as the web (index.html state.cfg)
    const X = +cfg.threshold || 2, min = +cfg.minItems || 6, max = +cfg.maxItems || 6;
    // Editor's manual changes for this edition (ignored once the send date changes)
    const okOv = cfg.overridesFor && cfg.overridesFor === (cfg.nextSend || "");
    const exc = new Set(okOv && Array.isArray(cfg.exclude) ? cfg.exclude : []), inc = okOv && Array.isArray(cfg.include) ? cfg.include : [];
    const keepStory = (a, b) => (inc.includes(b.id) - inc.includes(a.id)) || ((net(b) >= X ? net(b) : -1) - (net(a) >= X ? net(a) : -1)) || b.publishedAt.localeCompare(a.publishedAt) || prio(b) - prio(a);
    const elig = onePerStory((news || []).filter(n => isValid(n) && !sent.has(n.id) && !exc.has(n.id) && n.publishedAt >= ws && n.publishedAt < we), keepStory);
    const forced = inc.map(id => elig.find(n => n.id === id)).filter(Boolean).slice(0, max).map(n => ({ n, origin: "editor", net: net(n) }));
    const fid = new Set(forced.map(x => x.n.id));
    const byVotes = elig.filter(n => !fid.has(n.id) && net(n) >= X).sort((a, b) => net(b) - net(a) || prio(b) - prio(a)).slice(0, max - forced.length).map(n => ({ n, origin: "votes", net: net(n) }));
    let fill = [];
    if(byVotes.length + forced.length < min){
      const taken = new Set([...byVotes.map(x => x.n.id), ...fid]);
      fill = elig.filter(n => !taken.has(n.id) && n.kind !== "brief").sort((a, b) => prio(b) - prio(a) || b.publishedAt.localeCompare(a.publishedAt))
        .slice(0, min - byVotes.length - forced.length).map(n => ({ n, origin: "ai", net: net(n) }));
    }
    const items = [...byVotes, ...[...forced, ...fill].sort((a, b) => prio(b.n) - prio(a.n))];

    // Images: the 16:9 email crop when it exists, else the story photo
    await Promise.all(items.map(async it => {
      const n = it.n;
      if(!n.imageId) return;
      it.img = (await assetExists(env, request, `/img/email/${n.id}.jpg`)) ? `${base}/img/email/${n.id}.jpg` : `${base}/img/${n.imageId}.jpg`;
    }));

    const num = mine ? +mine.issue : past.length + 1, issue = String(num).padStart(2, "0");
    const portal = cfg.portalUrl || base;
    const html = emailHTML({ items, issue, date: fmtDate(we), portal, base });
    const images = [`${base}/img/ntt-data.png`, ...items.map(x => x.img).filter(Boolean)];
    // Generating the Outlook draft = sending it: record the edition automatically (same id if the draft is regenerated).
    // ?preview=1 only shows it, without recording.
    if(!new URL(request.url).searchParams.has("preview") && items.length){
      await saveEdition(env, { id: mine ? mine.id : "issue-" + String(num).padStart(3, "0"), issue: num, sentAt: new Date().toISOString(), forSend: we, auto: true,
        newsIds: items.map(x => x.n.id), items: items.map(x => ({ id: x.n.id, title: x.n.title, source: x.n.source, origin: x.origin, net: x.net })) });
    }
    return json({
      issue, sendDate: we, window: { from: ws, to: addDays(we, -1) },
      subject: `The Airlines Brief · Nº ${issue} · ${fmtDate(we)}`,
      html, images,
      items: items.map(x => ({ id: x.n.id, title: x.n.title, origin: x.origin, likes: x.net }))
    });
  }catch(e){ return json({ error: e.message }, 500); }
}

function emailHTML({ items, issue, date, portal, base }){
  const badge = net => `<span style="display:inline-block;padding:2px 8px;border-radius:3px;background:#E3F3EA;color:#1B7A4B;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">&#9829; ${net} ${net === 1 ? "voto" : "votos"}</span>`;
  const home = `${portal.replace(/\/$/, "")}/?from=email&ed=${issue}`;  // marks clicks from the email in the usage stats
  const link = n => `${home}#noticia-${n.id}`;
  const photo = it => it.img
    ? `<a href="${esc(link(it.n))}" style="text-decoration:none;"><img src="${esc(it.img)}" width="260" alt="${esc(it.n.title)}" style="display:block;width:260px;max-width:100%;height:auto;border:0;margin:0 0 10px 0;"></a>`
    : `<a href="${esc(link(it.n))}" style="text-decoration:none;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 10px 0;"><tr><td height="146" style="height:146px;background:#101B2C;text-align:center;vertical-align:middle;font-family:Georgia,serif;font-size:18px;color:#F2B544;">The Airlines Brief</td></tr></table></a>`;
  const card = (i, it) => { const { n, origin, net } = it; return `${photo(it)}
    <p style="margin:0 0 5px 0;font-family:Arial,Helvetica,sans-serif;font-size:10.5px;letter-spacing:2px;text-transform:uppercase;color:#1F4BC6;font-weight:bold;">${String(i + 1).padStart(2, "0")} · ${esc(CATS[n.category] || n.category)}${origin === "votes" ? "&nbsp;&nbsp;" + badge(net) : ""}</p>
    <h3 style="margin:0 0 6px 0;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:22px;color:#0F1A2A;font-weight:bold;"><a href="${esc(link(n))}" style="color:#0F1A2A;text-decoration:none;">${esc(n.title)}</a></h3>
    <p style="margin:0 0 8px 0;font-family:Arial,Helvetica,sans-serif;font-size:13.5px;line-height:20px;color:#333D4B;">${esc(n.summary)}</p>
    ${n.why ? `<p style="margin:0 0 10px 0;padding-left:8px;border-left:3px solid #F2B544;font-family:Arial,Helvetica,sans-serif;font-size:12.5px;line-height:18px;color:#0F1A2A;"><b>Por qué importa:</b> ${esc(n.why)}</p>` : ""}
    <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#566275;">${esc(n.source)} · ${fmtDate(n.publishedAt)}<br><a href="${esc(link(n))}" style="color:#1F4BC6;font-weight:bold;text-decoration:none;">Leer el artículo &rarr;</a></p>`; };
  let rows = "";
  for(let r = 0; r < items.length; r += 2){
    rows += `<tr><td style="padding:10px 32px 0 32px;"><div style="border-top:1px solid #D8DEE6;font-size:0;line-height:0;">&nbsp;</div></td></tr>
<tr><td style="padding:0 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;"><tr>
  <td width="268" valign="top" style="width:268px;padding:16px 8px 4px 0;vertical-align:top;">${card(r, items[r])}</td>
  <td width="268" valign="top" style="width:268px;padding:16px 0 4px 8px;vertical-align:top;">${items[r + 1] ? card(r + 1, items[r + 1]) : "&nbsp;"}</td>
</tr></table>
</td></tr>`;
  }
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>The Airlines Brief · Nº ${issue}</title></head>
<body style="margin:0;padding:0;background:#F2F4F7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F2F4F7;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;background:#FFFFFF;">
<tr><td style="padding:26px 32px 14px 32px;text-align:center;border-bottom:3px double #111A27;">
  <p style="margin:0 0 6px 0;font-family:Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#5A6576;">Airlines Practice</p>
  <h1 style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:38px;line-height:42px;color:#111A27;font-weight:bold;"><a href="${esc(home)}" style="color:#111A27;text-decoration:none;">The Airlines Brief</a></h1>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 0 0;"><tr><td align="right" style="padding-right:78px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="font-family:Georgia,'Times New Roman',serif;font-weight:bold;font-size:18px;line-height:18px;color:#111A27;padding-right:6px;vertical-align:middle;">by</td><td style="vertical-align:middle;"><img src="${esc(base)}/img/ntt-data.png" alt="NTT DATA" width="73" height="15" style="display:block;width:73px;height:15px;border:0;"></td></tr></table></td></tr></table>
  <p style="margin:6px 0 0 0;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:14px;color:#5A6576;">Actualidad, tendencias y análisis estratégico para entender qué mueve la industria aérea</p>
</td></tr>
<tr><td style="background:#101B2C;padding:10px 32px;font-family:'Courier New',Courier,monospace;font-size:13px;color:#F2B544;">EDICIÓN Nº ${issue} · ${date}</td></tr>
<tr><td style="padding:22px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:23px;color:#333D4B;">Este es el top ${items.length} de noticias de la última semana.</td></tr>
${rows}
<tr><td style="padding:26px 32px 0 32px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:#111A27;border-radius:4px;"><a href="${esc(home)}" style="display:inline-block;padding:12px 20px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:#FFFFFF;text-decoration:none;letter-spacing:1px;text-transform:uppercase;">Ver más noticias</a></td></tr></table></td></tr>
<tr><td style="padding:28px 32px 26px 32px;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:17px;color:#8E9BB0;">Pulsa en cualquier noticia para leer el artículo completo en el portal, con sus fuentes, y votarla.</td></tr>
</table></td></tr></table></body></html>`;
}
