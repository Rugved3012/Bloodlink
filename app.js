import {
  GROUPS, RARE, CATS, units, districtStock, severity, findBanks, audit, freshness, ageHours,
  locate, districtName, parseQuestion,
} from "./core.js";
import { LANGS, tr } from "./i18n.js";

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const TABS = ["find", "map", "rare", "audit", "request", "assistant"];
const SEVS = ["critical", "low", "moderate", "ok", "nodata"];

const S = {
  lang: localStorage.getItem("bl.lang") || (navigator.language || "").slice(0, 2).replace(/^(?!mr|hi).*/, "en"),
  tab: "find", group: null, cat: "rbc", from: null, notice: "",
  mapGroup: null, mapCat: "rbc", mapSel: null, mapNames: true,
  req: { group: "O+", units: "1", hospital: "", district: "", urgency: "now", name: "", phone: "" },
  chat: [], shown: 12,
};
let D; // { banks, map, districts, byCode, snapshot }
const now = () => Date.now();
const t = (k, v) => tr(S.lang, k, v);

// ---------- formatting ----------
function ago(h) {
  if (h < 1) return t("ago.now");
  if (h < 48) return t("ago.h", { n: Math.round(h) });
  return t("ago.d", { n: Math.round(h / 24) });
}
function freshLabel(b) {
  const f = freshness(b, now());
  if (f === "live") return t("fresh.live");
  const h = ageHours(b.updated, now());
  if (f === "stale") return t("fresh.stale", { a: t("ago.dPlain", { n: Math.round(h / 24) }) });
  return t(`fresh.${f}`, { a: ago(h) });
}
const LOCALE = { en: "en-IN", mr: "mr-IN", hi: "hi-IN" };
const fmtTime = (iso) => new Intl.DateTimeFormat(LOCALE[S.lang], {
  day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata", numberingSystem: "latn",
}).format(new Date(iso));
const fmtDate = (iso) => new Intl.DateTimeFormat(LOCALE[S.lang], {
  day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata", numberingSystem: "latn",
}).format(new Date(iso));
const dname = (code) => districtName(D.byCode[code], S.lang);
const shapeName = (s) => s.codes.map(dname).join(" + ");
// Small label shifts (map units) where neighbouring names would overlap or touch the edge.
const NUDGE = { "506": [-6, 6], "507": [8, -4], "519": [10, 0] };
const MUMBAI = { en: "Mumbai", mr: "मुंबई", hi: "मुंबई" };
// Map label: Mumbai City + Suburban share one outline; drop "(old name)" to keep labels short.
const shortName = (s) => (s.codes.length > 1 ? MUMBAI[S.lang] : dname(s.codes[0]).replace(/\s*\(.*\)/, ""));
function tipHtml(i) {
  const s = D.map.shapes[i];
  const ds = districtStock(D.banks, s.codes, S.mapCat, now());
  const sev = severity(ds, S.mapGroup);
  const u = S.mapGroup ? ` · ${S.mapGroup}: ${ds.units[S.mapGroup]} ${t("units")}` : "";
  return `<b>${esc(shapeName(s))}</b><span class="sevtag ${sev}">${esc(t(`sev.${sev}`))}</span>${esc(u)}`;
}
const catName = (c) => t(`cats.${c}`);
const typeName = (k) => (t("types") || {})[k] || k;

// ---------- shared pieces ----------
function groupChips(selected, attr, withAny = true, anyKey = "anyGroup") {
  const opts = (withAny ? [[null, t(anyKey)]] : []).concat(GROUPS.map((g) => [g, g]));
  return `<div class="chips">${opts.map(([g, label]) =>
    `<button class="chip" data-${attr}="${g ?? ""}" aria-pressed="${g === selected}">${esc(label)}</button>`).join("")}</div>`;
}
function catChips(selected, attr) {
  return `<div class="chips">${CATS.map((c) =>
    `<button class="chip small" data-${attr}="${c}" aria-pressed="${c === selected}" title="${esc(t(`catsLong.${c}`))}">${esc(catName(c))}</button>`).join("")}</div>`;
}
function districtOptions(selected, placeholderKey = "chooseDistrict") {
  const ds = [...D.districts].sort((a, b) => districtName(a, S.lang).localeCompare(districtName(b, S.lang), LOCALE[S.lang]));
  return `<option value="">${esc(t(placeholderKey))}</option>` +
    ds.map((d) => `<option value="${d.code}" ${d.code === selected ? "selected" : ""}>${esc(districtName(d, S.lang))}</option>`).join("");
}
function bankCard(r, { group, cat, compact = false } = {}) {
  const b = r.bank;
  const name = b.name && b.name !== "-" ? b.name : t("unnamed");
  const where = [t("inDistrict", { d: dname(b.district) }), r.km ? t("kmAway", { n: Math.round(r.km) }) : ""].filter(Boolean).join(" · ");
  const groups = group || compact ? "" : `<div class="groups">${GROUPS.map((g) => {
    const n = units(b, cat, g);
    return `<span class="g ${n ? "" : "zero"}">${g} ${n}</span>`;
  }).join("")}</div>`;
  const phone = b.phones[0];
  const q = encodeURIComponent(`${b.name !== "-" ? b.name + ", " : ""}${b.address}`);
  return `<article class="card">
    <div class="card-head"><div><h4>${esc(name)}</h4><p class="where">${esc(where)}</p></div>
      <div class="units"><b>${r.units}</b><small>${esc(group || t("allGroups"))} · ${esc(t("units"))}</small></div></div>
    ${groups}
    <div class="meta"><span class="badge ${r.fresh}">${esc(freshLabel(b))}</span><span class="tag">${esc(typeName(b.type))}</span></div>
    ${compact ? "" : `<p class="where">${esc(b.address.replace(/(\s*,\s*)+/g, ", "))}</p>`}
    <div class="actions">${phone
      ? `<a class="btn" href="tel:${esc(phone)}">📞 ${esc(t("call"))} ${esc(phone)}</a>`
      : `<span class="btn ghost" aria-disabled="true">${esc(t("noPhone"))}</span>`}
      <a class="btn ghost" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener">📍 ${esc(t("directions"))}</a></div>
  </article>`;
}

// ---------- Find ----------
function viewFind() {
  const rows = findBanks({ ...D, now: now() }, { group: S.group, cat: S.cat, from: S.from, limit: 500 });
  const code = S.from ? (S.from.code || S.from.codes[0]) : "";
  let list;
  if (!rows.length) list = `<p class="notice">${esc(t("none", { g: S.group || "", c: catName(S.cat) }))}</p>`;
  else list = `<p class="count">${esc(t("found", { n: rows.length }))}</p>
    ${S.from ? "" : `<p class="note">${esc(t("stateWide"))}</p>`}
    <div class="cards">${rows.slice(0, S.shown).map((r) => bankCard(r, { group: S.group, cat: S.cat })).join("")}</div>
    ${rows.length > S.shown ? `<p><button class="btn ghost" data-more>${esc(t("more"))} (${rows.length - S.shown})</button></p>` : ""}
    ${S.from ? `<p class="note">${esc(t("distanceNote"))}</p>` : ""}`;
  return `<h2>${esc(t("tabs.find"))}</h2>
    <div class="field"><span class="label">${esc(t("group"))}</span>${groupChips(S.group, "fgroup")}</div>
    <div class="field"><span class="label">${esc(t("component"))}</span>${catChips(S.cat, "fcat")}</div>
    <div class="field"><label for="fdist">${esc(t("district"))}</label>
      <div class="row"><select id="fdist">${districtOptions(code)}</select>
      <button class="btn ghost" data-locate>📍 ${esc(t("useLocation"))}</button></div></div>
    ${S.notice ? `<p class="notice">${esc(S.notice)}</p>` : ""}
    ${list}`;
}

// ---------- Map ----------
let PROJ;
function projection() {
  if (PROJ) return PROJ;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const s of D.map.shapes) for (const r of s.rings) for (const [x, y] of r) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const k = Math.cos(((y0 + y1) / 2) * Math.PI / 180), W = 600, sc = W / ((x1 - x0) * k), pad = 6;
  const P = ([x, y]) => [((x - x0) * k * sc + pad).toFixed(1), ((y1 - y) * sc + pad).toFixed(1)];
  const paths = D.map.shapes.map((s) => s.rings.map((r) => "M" + r.map((p) => P(p).join(",")).join("L") + "Z").join(""));
  const centres = D.map.shapes.map((s) => P(s.c));
  PROJ = { paths, centres, w: W + 2 * pad, h: Math.ceil((y1 - y0) * sc + 2 * pad) };
  return PROJ;
}
function viewMap() {
  const P = projection();
  const n = now();
  const shapes = D.map.shapes.map((s, i) => {
    const ds = districtStock(D.banks, s.codes, S.mapCat, n);
    const sev = severity(ds, S.mapGroup);
    return `<path d="${P.paths[i]}" class="${sev}${S.mapSel === i ? " sel" : ""}" data-shape="${i}" tabindex="0" role="button"
      aria-label="${esc(shapeName(s))}: ${esc(t(`sev.${sev}`))}"><title>${esc(shapeName(s))}: ${esc(t(`sev.${sev}`))}</title></path>`;
  });
  if (S.mapSel != null) shapes.push(shapes.splice(S.mapSel, 1)[0]); // draw the selected outline on top
  const labels = S.mapNames ? `<g class="labels" aria-hidden="true">${D.map.shapes.map((s, i) => {
    const [dx, dy] = NUDGE[s.codes[0]] || [0, 0];
    const x = +P.centres[i][0] + dx, y = +P.centres[i][1] + dy;
    const name = shortName(s), words = name.split(" ");
    // Long two-word names (Chhatrapati Sambhajinagar) go on two lines.
    const body = name.length > 14 && words.length > 1
      ? `<tspan x="${x}" dy="-0.55em">${esc(words.slice(0, -1).join(" "))}</tspan><tspan x="${x}" dy="1.1em">${esc(words.at(-1))}</tspan>`
      : esc(name);
    return `<text x="${x}" y="${y}"${S.mapSel === i ? ' class="sel"' : ""}>${body}</text>`;
  }).join("")}</g>` : "";
  let panel = `<p class="sub">${esc(t("mapSub"))}</p>`;
  if (S.mapSel != null) {
    const s = D.map.shapes[S.mapSel];
    const ds = districtStock(D.banks, s.codes, S.mapCat, n);
    const sev = severity(ds, S.mapGroup);
    const max = Math.max(1, ...GROUPS.map((g) => ds.units[g]));
    panel = `<h3>${esc(shapeName(s))}</h3><span class="sevtag ${sev}">${esc(t(`sev.${sev}`))}</span>
      <p class="note">${esc(t("byGroup"))} · ${esc(catName(S.mapCat))}</p>
      <div class="bars">${GROUPS.map((g) => {
        const u = ds.units[g];
        return `<div class="bar"><span><b>${g}</b></span><i class="${u ? "" : "zero"}" style="width:${(u / max) * 100}%"></i><span>${u}</span></div>`;
      }).join("")}</div>
      <p class="note">${esc(t("reporting", { r: ds.reporting, t: ds.total }))}</p>
      <button class="btn" data-findin="${s.codes[0]}">${esc(t("findHere"))}</button>`;
  }
  return `<h2>${esc(t("mapTitle"))}</h2>
    <div class="field">${groupChips(S.mapGroup, "mgroup", true, "allGroups")}</div>
    <div class="field">${catChips(S.mapCat, "mcat")}</div>
    <div class="field"><button class="chip small" data-mnames aria-pressed="${S.mapNames}">🏷️ ${esc(t("showNames"))}</button></div>
    <div class="map-wrap"><div class="map-box">
      <svg class="map" viewBox="0 0 ${P.w} ${P.h}" role="img" aria-label="${esc(t("mapTitle"))}">${shapes.join("")}${labels}</svg>
      <div class="tip" id="mtip" hidden></div>
      <div class="legend">${SEVS.map((k) => `<span><i class="sw ${k}"></i>${esc(t(`sev.${k}`))}</span>`).join("")}</div>
      <p class="note">${esc(S.mapGroup ? t("mapRuleGroup") : t("mapRuleAll"))} ${esc(t("mapRuleFresh"))}</p>
    </div><div class="panel" id="mpanel">${panel}</div></div>`;
}

// ---------- Rare ----------
function rareStats(g, n = now()) {
  const per = D.districts.map((d) => [d.code, districtStock(D.banks, [d.code], "rbc", n).units[g]]);
  const total = per.reduce((a, [, u]) => a + u, 0);
  const zero = per.filter(([, u]) => u === 0).length;
  const top = per.filter(([, u]) => u > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return { total, zero, top };
}
function viewRare() {
  const oplus = rareStats("O+").total;
  return `<h2>${esc(t("rareTitle"))}</h2><p class="sub">${esc(t("rareSub"))}</p>
    <div class="rare">${RARE.map((g) => {
      const r = rareStats(g);
      return `<article class="card"><span class="grp">${g}</span>
        <div><b class="big">${r.total}</b> ${esc(t("inState"))}</div>
        <p class="where">${esc(t("zeroDistricts", { n: r.zero }))}</p>
        ${r.top.length ? `<p class="where">${esc(t("mostIn"))}: ${r.top.map(([c, u]) => `${esc(dname(c))} (${u})`).join(", ")}</p>` : ""}
        <button class="btn ghost" data-findgroup="${g}">${esc(t("tabs.find"))} ${g}</button></article>`;
    }).join("")}</div>
    <p class="note">${esc(t("compare", { n: oplus }))} · ${esc(t("catsLong.rbc"))} · ${esc(t("mapRuleFresh"))}</p>`;
}

// ---------- Audit ----------
function viewAudit() {
  const n = now();
  const a = audit(D.banks, n);
  const keys = ["live", "fresh", "recent", "old", "stale"];
  const rows = D.districts.map((d) => {
    const ds = districtStock(D.banks, [d.code], "rbc", n);
    return { d, total: ds.total, rec: ds.reporting };
  }).sort((x, y) => x.rec / (x.total || 1) - y.rec / (y.total || 1) || y.total - x.total);
  return `<h2>${esc(t("auditTitle"))}</h2><p class="sub">${esc(t("auditSub"))}</p>
    <div class="stack" role="img" aria-label="${keys.map((k) => `${t(`buckets.${k}`)} ${a.buckets[k]}`).join(", ")}">
      ${keys.map((k) => `<i class="b-${k}" style="width:${(a.buckets[k] / a.total) * 100}%"></i>`).join("")}</div>
    <div class="keys">${keys.map((k) => `<span><i class="sw b-${k}"></i> ${esc(t(`buckets.${k}`))}: <b>${a.buckets[k]}</b></span>`).join("")}</div>
    <h3>${esc(t("tbl.district"))}</h3>
    <div class="scroll"><table><thead><tr><th>${esc(t("tbl.district"))}</th><th class="n">${esc(t("tbl.banks"))}</th><th class="n">${esc(t("tbl.recent"))}</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(districtName(r.d, S.lang))}</td><td class="n">${r.total}</td><td class="n">${r.rec} (${r.total ? Math.round((r.rec / r.total) * 100) : 0}%)</td></tr>`).join("")}</tbody></table></div>
    <h3>${esc(t("quietTitle"))} (${a.quiet.length})</h3><p class="note">${esc(t("quietSub"))}</p>
    <div class="scroll"><table><thead><tr><th>${esc(t("tbl.banks"))}</th><th>${esc(t("tbl.district"))}</th><th>${esc(t("lastUpdate"))}</th></tr></thead>
      <tbody>${a.quiet.map((b) => `<tr><td>${esc(b.name !== "-" ? b.name : t("unnamed"))}</td><td>${esc(dname(b.district))}</td><td>${esc(fmtDate(b.updated))}</td></tr>`).join("")}</tbody></table></div>`;
}

// ---------- Request ----------
function requestMessage() {
  const r = S.req, d = r.district ? dname(r.district) : "";
  const T = (k, v) => tr(S.lang, `msg.${k}`, v);
  return [
    T("head", { g: r.group }),
    T("units", { n: r.units || "1", c: catName(S.cat) }),
    r.hospital || d ? T("hospital", { h: [r.hospital, d].filter(Boolean).join(", ") }) : "",
    T("when", { u: t(`urg.${r.urgency}`) }),
    r.name || r.phone ? T("contact", { p: [r.name, r.phone].filter(Boolean).join(", ") }) : "",
    "", T("foot"),
  ].filter((x, i) => x !== "" || i === 5).join("\n");
}
function viewRequest() {
  const r = S.req;
  const nearest = r.district
    ? findBanks({ ...D, now: now() }, { group: r.group, cat: S.cat, from: { code: r.district }, limit: 5 }) : [];
  return `<h2>${esc(t("reqTitle"))}</h2><p class="sub">${esc(t("reqSub"))}</p>
    <div class="field"><span class="label">${esc(t("reqGroup"))}</span>${groupChips(r.group, "rgroup", false)}</div>
    <div class="field"><span class="label">${esc(t("component"))}</span>${catChips(S.cat, "fcat")}</div>
    <div class="form">
      <div class="field"><label for="r-units">${esc(t("reqUnits"))}</label><input id="r-units" data-req="units" type="number" min="1" max="20" inputmode="numeric" value="${esc(r.units)}"></div>
      <div class="field"><label for="r-urg">${esc(t("reqUrgency"))}</label><select id="r-urg" data-req="urgency">${["now", "h6", "h24", "plan"].map((u) =>
        `<option value="${u}" ${u === r.urgency ? "selected" : ""}>${esc(t(`urg.${u}`))}</option>`).join("")}</select></div>
      <div class="field"><label for="r-hosp">${esc(t("reqHospital"))}</label><input id="r-hosp" data-req="hospital" type="text" value="${esc(r.hospital)}" autocomplete="off"></div>
      <div class="field"><label for="r-dist">${esc(t("district"))}</label><select id="r-dist" data-req="district">${districtOptions(r.district)}</select></div>
      <div class="field"><label for="r-name">${esc(t("reqName"))}</label><input id="r-name" data-req="name" type="text" value="${esc(r.name)}" autocomplete="name"></div>
      <div class="field"><label for="r-phone">${esc(t("reqPhone"))}</label><input id="r-phone" data-req="phone" type="tel" value="${esc(r.phone)}" autocomplete="tel"></div>
    </div>
    <pre class="msg" id="rmsg">${esc(requestMessage())}</pre>
    <div class="row"><a class="btn wa" id="rwa" href="https://wa.me/?text=${encodeURIComponent(requestMessage())}" target="_blank" rel="noopener">${esc(t("reqShare"))}</a>
      <button class="btn ghost" data-copy>${esc(t("reqCopy"))}</button></div>
    <p class="note">🔒 ${esc(t("reqPrivacy"))}</p>
    <div id="rnear">${nearest.length ? `<h3>${esc(t("reqNearest", { g: r.group, c: catName(S.cat) }))}</h3>
      <div class="cards">${nearest.map((x) => bankCard(x, { group: r.group, cat: S.cat, compact: true })).join("")}</div>` : ""}</div>`;
}
function refreshRequest() { // update message and nearest list without redrawing the form being typed in
  const m = requestMessage();
  $("#rmsg").textContent = m;
  $("#rwa").href = "https://wa.me/?text=" + encodeURIComponent(m);
}

// ---------- Assistant ----------
function answer(q) {
  const n = now();
  const { intent, group, district } = parseQuestion(q, D.districts);
  const A = (k, v) => t(`a.${k}`, v);
  const list = (xs) => xs.join(", ");
  if (intent === "donor") return { text: A("donor") };
  if (intent === "rare") return { text: A("rare", { list: list(RARE.map((g) => `${g} ${rareStats(g, n).total}`)) }) };
  if (intent === "updated") {
    const rows = [...D.banks].sort((a, b) => new Date(b.updated) - new Date(a.updated) || b.live - a.live).slice(0, 5)
      .map((b) => ({ bank: b, units: units(b, "rbc"), km: null, fresh: freshness(b, n) }));
    return { text: A("updated"), rows };
  }
  if (intent === "shortage") {
    if (district && !group) {
      const ds = districtStock(D.banks, [district.code], "rbc", n);
      return { text: A("shortageDistrict", { d: districtName(district, S.lang),
        list: list(GROUPS.map((g) => `${g} ${ds.units[g]} (${t(`sev.${severity(ds, g)}`)})`)) }) };
    }
    if (group) {
      const zero = D.districts.filter((d) => {
        const ds = districtStock(D.banks, [d.code], "rbc", n);
        return ds.reporting && ds.units[group] === 0;
      }).map((d) => districtName(d, S.lang));
      return { text: zero.length ? A("shortageGroup", { g: group, n: zero.length, list: list(zero) }) : A("shortageGroupNone", { g: group }) };
    }
    const crit = D.districts.filter((d) => severity(districtStock(D.banks, [d.code], "rbc", n)) === "critical")
      .map((d) => districtName(d, S.lang));
    return { text: A("shortageAll", { list: crit.length ? list(crit) : "—" }) };
  }
  if (intent === "find" || group || district) {
    if (group && district) {
      const rows = findBanks({ ...D, now: n }, { group, cat: "rbc", from: { code: district.code }, limit: 5 });
      const d = districtName(district, S.lang);
      return rows.length ? { text: A("findIn", { g: group, c: catName("rbc"), d }), rows, group }
        : { text: A("findNone", { g: group, c: catName("rbc"), d }) };
    }
    if (group) {
      const rows = findBanks({ ...D, now: n }, { group, cat: "rbc", limit: 200 })
        .filter((r) => r.fresh !== "stale").sort((a, b) => b.units - a.units).slice(0, 5);
      return { text: A("needDistrict", { g: group }), rows, group };
    }
    if (district) return { text: A("needGroup", { d: districtName(district, S.lang) }) };
  }
  return { text: A("help") };
}
function viewAssistant() {
  const log = S.chat.map((m) => m.me
    ? `<div class="bubble me">${esc(m.text)}</div>`
    : `<div class="bubble">${esc(m.text)}${m.rows?.length ? `<div class="cards">${m.rows.map((r) => bankCard(r, { group: m.group, cat: "rbc", compact: true })).join("")}</div>` : ""}</div>`).join("");
  return `<h2>${esc(t("askTitle"))}</h2><p class="sub">${esc(t("askSub"))}</p>
    <div class="chips">${t("examples").map((e) => `<button class="chip small" data-example="${esc(e)}">${esc(e)}</button>`).join("")}</div>
    <div class="chat" aria-live="polite">${log}</div>
    <form class="ask" id="askf"><input type="text" id="askq" placeholder="${esc(t("askPlaceholder"))}" aria-label="${esc(t("ask"))}" autocomplete="off">
      <button class="btn">${esc(t("ask"))}</button></form>`;
}
function ask(q) {
  q = q.trim();
  if (!q) return;
  S.chat.push({ me: true, text: q }, answer(q));
  render();
  const bubbles = document.querySelectorAll(".bubble");
  bubbles[bubbles.length - 2]?.scrollIntoView({ block: "start", behavior: "smooth" });
  $("#askq")?.focus({ preventScroll: true });
}

function viewAbout() {
  return `<section class="about"><h2>${esc(t("about"))}</h2><p>${esc(t("aboutText"))}</p><p>${esc(t("disclaimer"))}</p>
    <p>${esc(t("source"))}: <a href="https://eraktkosh.mohfw.gov.in/">e-RaktKosh (MoHFW)</a> · ${esc(D.map.source)}</p></section>`;
}

// ---------- shell ----------
const VIEWS = { find: viewFind, map: viewMap, rare: viewRare, audit: viewAudit, request: viewRequest, assistant: viewAssistant, about: viewAbout };
function renderShell() {
  document.documentElement.lang = S.lang;
  document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = t(el.dataset.t); });
  $(".langs").innerHTML = Object.entries(LANGS).map(([k, v]) =>
    `<button lang="${k}" data-lang="${k}" aria-pressed="${k === S.lang}">${v}</button>`).join("");
  $(".tabs").innerHTML = TABS.map((k) =>
    `<button role="tab" data-tab="${k}" aria-selected="${k === S.tab}">${esc(t(`tabs.${k}`))}</button>`).join("");
  showTab();
  document.title = `BloodLink: ${t("tagline")}`;
  renderTicker();
  if (D) {
    const old = (now() - new Date(D.snapshot)) / 3.6e6 > 12;
    const st = $("#stamp");
    st.textContent = t("updated", { t: fmtTime(D.snapshot) }) + (old ? " · " + t("oldData") : "");
    st.classList.toggle("old", old);
  }
}
// On narrow screens the tab bar scrolls sideways: keep the chosen tab in view and fade the edge that has more tabs.
function showTab() {
  const bar = $(".tabs"), on = bar.querySelector('[aria-selected="true"]');
  if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
  tabEdges();
}
function tabEdges() {
  const bar = $(".tabs");
  bar.classList.toggle("more-left", bar.scrollLeft > 4);
  bar.classList.toggle("more-right", bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 4);
}
$(".tabs").addEventListener("scroll", tabEdges, { passive: true });
window.addEventListener("resize", tabEdges);

// Awareness ticker: facts scroll right to left; it pauses on hover, on focus or with the button.
let tickerLang = null;
function renderTicker() {
  const track = $("#ticker"), btn = $("#tickerToggle");
  btn.textContent = S.tickerPaused ? "▶" : "⏸";
  btn.setAttribute("aria-label", t(S.tickerPaused ? "play" : "pause"));
  btn.setAttribute("aria-pressed", String(!!S.tickerPaused));
  track.classList.toggle("paused", !!S.tickerPaused);
  if (tickerLang === S.lang) return; // keep the animation running across re-renders
  tickerLang = S.lang;
  const facts = t("facts");
  const run = (hidden) => `<span class="ticker-run"${hidden ? ' aria-hidden="true"' : ""}>${facts.map((f) =>
    `<span class="fact">${esc(f)}</span>`).join('<span class="sep" aria-hidden="true">❤</span>')}<span class="sep" aria-hidden="true">❤</span></span>`;
  track.innerHTML = run(false) + run(true); // two copies make a seamless loop
  requestAnimationFrame(() => {
    const w = track.firstElementChild.offsetWidth;
    track.style.setProperty("--ticker-time", `${Math.max(30, w / 70)}s`); // about 70 px per second
  });
}
// Every change redraws the page. Put focus back on the same control afterwards, so keyboard and screen reader
// users keep their place (a mouse or touch tap on the map is left alone, so no tooltip pops up after it).
function focusKey(el) {
  if (!el || el === document.body || !(el.matches(":focus-visible") || el.matches("select, input, textarea"))) return null;
  if (el.id) return "#" + CSS.escape(el.id);
  const a = el.getAttributeNames().find((n) => n.startsWith("data-"));
  return a ? `[${a}="${el.getAttribute(a).replace(/["\\]/g, "\\$&")}"]` : null;
}
function render() {
  const key = focusKey(document.activeElement);
  renderShell();
  if (D) $("#main").innerHTML = VIEWS[S.tab]();
  if (key) document.querySelector(key)?.focus({ preventScroll: true });
}
function go(tab, focus = true) {
  S.tab = VIEWS[tab] ? tab : "find";
  if (location.hash.slice(1) !== S.tab) history.replaceState(null, "", "#" + S.tab);
  render();
  if (focus) $("#main").focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

document.addEventListener("click", (e) => {
  const el = e.target.closest("button, a, path");
  if (!el) return;
  const ds = el.dataset;
  if (ds.lang) { S.lang = ds.lang; localStorage.setItem("bl.lang", S.lang); S.notice = ""; render(); }
  else if (ds.tab) go(ds.tab);
  else if ("fgroup" in ds) { S.group = ds.fgroup || null; S.shown = 12; render(); }
  else if (ds.fcat) { S.cat = ds.fcat; S.shown = 12; render(); }
  else if ("mgroup" in ds) { S.mapGroup = ds.mgroup || null; render(); }
  else if (ds.mcat) { S.mapCat = ds.mcat; render(); }
  else if ("mnames" in ds) { S.mapNames = !S.mapNames; render(); }
  else if (ds.shape) { S.mapSel = +ds.shape; render(); $("#mpanel")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
  else if (ds.findin) { S.from = { code: ds.findin }; S.group = S.mapGroup; S.cat = S.mapCat; S.notice = ""; S.shown = 12; go("find"); }
  else if (ds.findgroup) { S.group = ds.findgroup; S.cat = "rbc"; S.shown = 12; go("find"); }
  else if ("more" in ds) { S.shown += 12; render(); }
  else if (ds.rgroup) { S.req.group = ds.rgroup; render(); }
  else if ("copy" in ds) {
    navigator.clipboard?.writeText(requestMessage()).then(() => { el.textContent = t("copied"); });
  }
  else if (ds.example) ask(ds.example);
  else if ("retry" in ds) { $("#main").innerHTML = `<p class="loading">${esc(t("loading"))}</p>`; load(); }
  else if (el.id === "tickerToggle") { S.tickerPaused = !S.tickerPaused; renderTicker(); }
  else if ("exampleDonor" in ds) { if (!D) return; go("assistant"); ask(t("examples")[2]); }
  else if ("locate" in ds) {
    if (!navigator.geolocation) { S.notice = t("noLocation"); render(); return; }
    el.textContent = t("locating");
    navigator.geolocation.getCurrentPosition((p) => {
      const loc = locate(D.map, [p.coords.longitude, p.coords.latitude]);
      S.from = { codes: loc.codes, lonlat: loc.inside ? [p.coords.longitude, p.coords.latitude] : undefined };
      if (!loc.inside) S.from.lonlat = undefined;
      S.notice = loc.inside ? "" : t("outside", { d: loc.codes.map(dname).join(" + ") });
      S.shown = 12; render();
    }, () => { S.notice = t("noLocation"); render(); }, { timeout: 15000, maximumAge: 600000 });
  }
});
function showTip(path, x, y) {
  const tip = $("#mtip"), box = path.closest(".map-box");
  if (!tip || !box) return;
  tip.innerHTML = tipHtml(+path.dataset.shape);
  tip.hidden = false;
  const r = box.getBoundingClientRect();
  if (x == null) { const b = path.getBoundingClientRect(); x = b.left + b.width / 2; y = b.top + b.height / 2; }
  const left = Math.min(Math.max(x - r.left, tip.offsetWidth / 2 + 4), r.width - tip.offsetWidth / 2 - 4);
  tip.style.left = left + "px";
  tip.style.top = Math.max(y - r.top - 14, tip.offsetHeight + 4) + "px";
}
const hideTip = () => { const tip = $("#mtip"); if (tip) tip.hidden = true; };
document.addEventListener("pointermove", (e) => {
  const p = e.target.closest?.("path[data-shape]");
  if (p && e.pointerType === "mouse") showTip(p, e.clientX, e.clientY); else hideTip();
});
document.addEventListener("focusin", (e) => { if (e.target.dataset?.shape) showTip(e.target); });
document.addEventListener("focusout", hideTip);
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.dataset?.shape) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.id === "fdist") { S.from = el.value ? { code: el.value } : null; S.notice = ""; S.shown = 12; render(); }
  else if (el.dataset.req) { S.req[el.dataset.req] = el.value; if (el.tagName === "SELECT") render(); else refreshRequest(); }
});
document.addEventListener("input", (e) => {
  if (e.target.dataset?.req) { S.req[e.target.dataset.req] = e.target.value; refreshRequest(); }
});
document.addEventListener("submit", (e) => {
  if (e.target.id === "askf") { e.preventDefault(); ask($("#askq").value); }
});
window.addEventListener("hashchange", () => go(location.hash.slice(1), false));

async function load() {
  renderShell();
  try {
    const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(u); return r.json(); });
    const [latest, map, districts] = await Promise.all([get("data/latest.json"), get("map.json"), get("districts.json")]);
    D = { banks: latest.banks, snapshot: latest.snapshot, map, districts, byCode: Object.fromEntries(districts.map((d) => [d.code, d])) };
    S.tab = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : "find";
    render();
  } catch (err) {
    console.error(err);
    $("#main").innerHTML = `<p class="error" role="alert">${esc(t("loadFail"))}</p>
      <p class="center"><button class="btn" data-retry>${esc(t("retry"))}</button></p>`;
  }
}
load();
