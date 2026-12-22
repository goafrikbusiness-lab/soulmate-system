import React, { useEffect, useMemo, useState, useCallback } from "react";
import { api, mad, statusLabel, waLink, waBusinessLink } from "./api.ts";
import { SECTIONS, ROLES, ROLE_LABEL, ROLE_DEFAULTS } from "../shared/access.ts";
import { EXPENSE_CATEGORIES, adsTva, expenseTotal, arrivalLine } from "../shared/finance.ts";

type P = { me: any; brandId: number; brand: any; go: (p: string) => void; prefill: any; setPrefill: (x: any) => void };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca" }).format(new Date());
const Head = ({ t, s }: { t: string; s: string }) => <div className="head"><div><h1>{t}</h1><span className="sub">{s}</span></div></div>;
const Tag = ({ st }: { st: string }) => { const [l, c] = statusLabel[st] || [st, ""]; return <span className={"tag " + c}>{l}</span>; };
const Field = ({ l, children }: { l: string; children: React.ReactNode }) => <div className="f"><label>{l}</label>{children}</div>;
const items = (j: string) => (JSON.parse(j || "[]") as any[]).map((i) => `${i.code}×${i.qty}`).join(" + ");

// ---------- Nouvelle commande ----------
export function NewOrder({ me, brandId, prefill, setPrefill }: P) {
  const blank = () => ({ customer_name: "", phone: "", city: "", city_id: "", address: "", price: "", note: "", agent_id: "", is_exchange: false, open: true, price_reason: "", items: [{ code: "", qty: 1 }, { code: "", qty: 1 }], nonce: crypto.randomUUID() });
  const [f, setF] = useState<any>(blank());
  const [cities, setCities] = useState<{ id: string; name: string }[]>([]); const [showSug, setShowSug] = useState(false);
  const [check, setCheck] = useState<any>(null); const [msg, setMsg] = useState<{ ok?: string; err?: string }>({}); const [rows, setRows] = useState<any[]>([]); const [busy, setBusy] = useState(false);
  const [arts, setArts] = useState<any[]>([]); const [packs, setPacks] = useState<{ qty: number; price: number }[]>([]); const lastSug = React.useRef<string>(""); const [artSug, setArtSug] = useState<number | null>(null); const staff = me.user.role !== "agent"; const [day, setDay] = useState(today());
  const stock = useMemo(() => Object.fromEntries(arts.map((a) => [a.code, a.quantity])) as Record<string, number>, [arts]);
  const artName = (a: any) => [a.style, a.colour].filter(Boolean).join(" ");
  const artMatches = (q: string) => { const t = q.trim().toLowerCase(); return arts.filter((a) => !t || `${a.code} ${artName(a)}`.toLowerCase().includes(t)).slice(0, 10); };
  const refresh = useCallback(() => api(`/orders?brand_id=${brandId}&from=${day}&to=${day}`).then(setRows).catch(() => {}), [brandId, day]);
  useEffect(() => { api(`/cities?brand_id=${brandId}`).then(setCities).catch(() => setCities([])); }, [brandId]);
  useEffect(() => { api(`/stock?brand_id=${brandId}`).then((s) => { setArts(s.articles || []); setPacks(s.pack_prices || []); }).catch(() => setArts([])); }, [brandId]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { if (prefill) { setF({ ...blank(), ...prefill }); setPrefill(null); } }, [prefill]);
  const sug = useMemo(() => cities.filter((c) => c.name.toLowerCase().includes(f.city.toLowerCase())).slice(0, 8), [cities, f.city]);
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  // Prix conseillé selon le nombre de pièces (Paramètres → Prix par nombre de pièces). Rempli tout seul tant que l'agent n'a pas tapé un autre prix.
  const pieces = f.items.reduce((s: number, i: any) => s + (stock[i.code] !== undefined ? Number(i.qty) || 0 : 0), 0);
  const packPrice = packs.find((p) => p.qty === pieces)?.price;
  useEffect(() => { const sug = packPrice != null && !f.is_exchange ? String(packPrice) : "", prev = lastSug.current; lastSug.current = sug;
    setF((x: any) => (x.price === "" || (prev !== "" && x.price === prev)) && x.price !== sug ? { ...x, price: sug } : x); }, [packPrice, f.is_exchange]);
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setMsg({}); setBusy(true);
    try { const r = await api("/orders", { body: { ...f, brand_id: brandId, price: Number(f.price), items: f.items.filter((i: any) => i.code) } });
      setMsg({ ok: `Colis créé : ${r.tracking}${r.pending_approval ? " (prix à valider par l'owner)" : ""}` }); setF(blank()); setCheck(null); refresh(); }
    catch (x: any) { setMsg({ err: x.message }); } setBusy(false); };
  return <>
    <Head t="Nouvelle commande" s="Crée le colis chez OzoneExpress et sort les pièces du stock" />
    <div style={{ display: "flex", flexWrap: "wrap", gap: 22, alignItems: "flex-start" }}>
      <form className="card" style={{ flex: "1 1 560px", minWidth: 0 }} onSubmit={submit}>
        {msg.err && <div className="err">{msg.err}</div>}{msg.ok && <div className="okmsg">{msg.ok}</div>}
        <div className="grid2">
          <Field l="Nom du client"><input value={f.customer_name} onChange={(e) => set("customer_name", e.target.value)} required /></Field>
          <Field l="Téléphone"><div className="row" style={{ flexWrap: "nowrap" }}><input inputMode="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} required />
            <button type="button" className="btn" onClick={async () => { try { setCheck(await api(`/phone/check?phone=${encodeURIComponent(f.phone)}`)); } catch (x: any) { setCheck({ error: x.message }); } }}>Vérifier</button></div>
            {check && (check.error ? <span className="tag bad">{check.error}</span> : <span className="tag warn">{check.delivered} livrée(s), {check.returned} retournée(s) chez nous</span>)}</Field>
          <Field l="Ville (liste OzoneExpress)"><div style={{ position: "relative" }}>
            <input value={f.city} onChange={(e) => { set("city", e.target.value); set("city_id", ""); setShowSug(true); }} onFocus={() => setShowSug(true)} onBlur={() => setTimeout(() => setShowSug(false), 150)} placeholder="Tape quelques lettres…" required />
            {showSug && f.city && !f.city_id && <div className="sug">{sug.map((c) => <button type="button" key={c.id} onMouseDown={() => { set("city", c.name); set("city_id", c.id); setShowSug(false); }}>{c.name}</button>)}</div>}
          </div>{!f.city_id && f.city && <span className="sub">Choisis une ville dans la liste.</span>}</Field>
          <Field l="Adresse"><textarea rows={3} value={f.address} onChange={(e) => set("address", e.target.value)} required /></Field>
        </div>
        <div className="f"><label>Articles</label>{f.items.map((it: any, i: number) => <div key={i} className="row" style={{ flexWrap: "nowrap" }}>
          <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
            <input style={{ width: "100%" }} placeholder="Code ou nom de l'article" value={it.code} autoComplete="off"
              onChange={(e) => { set("items", f.items.map((x: any, j: number) => (j === i ? { ...x, code: e.target.value } : x))); setArtSug(i); }}
              onFocus={() => setArtSug(i)} onBlur={() => setTimeout(() => setArtSug((v) => (v === i ? null : v)), 150)} />
            {artSug === i && stock[it.code] === undefined && artMatches(it.code).length > 0 && <div className="sug" style={{ maxHeight: 320, overflowY: "auto" }}>{artMatches(it.code).map((a) =>
              <button type="button" key={a.id} onMouseDown={() => { set("items", f.items.map((x: any, j: number) => (j === i ? { ...x, code: a.code } : x))); setArtSug(null); }}>
                <b>{a.code}</b>{artName(a) && <> — {artName(a)}</>}{staff && <span className="sub"> · Stock : {a.quantity}</span>}</button>)}</div>}
            {stock[it.code] !== undefined && <span className="sub">{artName(arts.find((a) => a.code === it.code))}</span>}
          </div>
          <input style={{ width: 90 }} type="number" min={1} value={it.qty} onChange={(e) => set("items", f.items.map((x: any, j: number) => (j === i ? { ...x, qty: Number(e.target.value) } : x)))} />
          <span style={{ width: 120, fontWeight: 600, color: "var(--ok)" }}>{staff && stock[it.code] !== undefined ? `Stock : ${stock[it.code]}` : ""}</span></div>)}
          <button type="button" className="btn sm" style={{ alignSelf: "flex-start" }} onClick={() => set("items", [...f.items, { code: "", qty: 1 }])}>+ Ligne</button></div>
        <div className="grid2">
          <Field l="Prix que le client paie (MAD)"><input type="number" value={f.price} onChange={(e) => set("price", e.target.value)} required />
            {packPrice != null && <span className="sub">Offre {pieces} pièce{pieces > 1 ? "s" : ""} : {packPrice} MAD</span>}</Field>
          {staff && <Field l="Agent"><select value={f.agent_id} onChange={(e) => set("agent_id", e.target.value)}><option value="">— moi —</option>{me.agents.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
        </div>
        {msg.err?.includes("raison") && <div className="warnbox"><b>Prix sous le minimum</b><input placeholder="Raison (échange, remise validée…)" value={f.price_reason} onChange={(e) => set("price_reason", e.target.value)} /></div>}
        <div className="row"><label><input type="checkbox" style={{ width: 18, minHeight: 0 }} checked={f.is_exchange} onChange={(e) => set("is_exchange", e.target.checked)} /> Échange (0 commission)</label>
          <label><input type="checkbox" style={{ width: 18, minHeight: 0 }} checked={f.open} onChange={(e) => set("open", e.target.checked)} /> Le client peut ouvrir le colis</label></div>
        <Field l="Note pour le livreur"><input value={f.note} onChange={(e) => set("note", e.target.value)} /></Field>
        <button className="btn pri" disabled={busy || !f.city_id}>{busy ? "Envoi…" : "Envoyer le colis"}</button>
      </form>
    </div>
    <div className="card"><div className="row"><b>Mes commandes</b><input type="date" style={{ width: "auto" }} value={day} onChange={(e) => setDay(e.target.value)} />
      <span className="sub">{rows.length} saisies · {rows.filter((r) => r.status === "delivered").length} livrées · {rows.filter((r) => ["returned", "refused", "cancelled", "return_received"].includes(r.status)).length} retournées</span></div>
      <OrdersTable rows={rows} me={me} onChange={refresh} /></div>
  </>;
}

const DONE = ["delivered", "returned", "refused", "cancelled", "return_received"];
function OrdersTable({ rows, me, onChange }: { rows: any[]; me: any; onChange: () => void }) {
  const staff = me.user.role !== "agent"; const [editItems, setEditItems] = useState<any>(null);
  return <div className="scroll"><table><thead><tr><th>Tracking</th><th>Client</th><th>Ville</th><th>Articles</th><th>Prix</th><th>Statut</th><th>Agent</th><th>Commission</th><th /></tr></thead><tbody>
    {rows.map((o) => <tr key={o.id}><td>{o.tracking_code}</td><td>{o.customer_name}<br /><a href={`tel:${o.phone}`}>{o.phone}</a>{waLink(o.phone) && " · "}{waLink(o.phone) && <a href={waLink(o.phone)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}{waBusinessLink(o.phone) && <> · <a href={waBusinessLink(o.phone)}>WA Business</a></>}</td><td>{o.city}</td><td>{items(o.items_json)}</td><td>{mad(o.cod_amount)}{!o.price_approved && <span className="tag warn">À valider</span>}</td>
      <td><Tag st={o.status} />{o.ozon_status_raw && <div className="sub">{o.ozon_status_raw}</div>}</td><td>{o.agent_name}</td><td>{o.commission_amount != null ? mad(o.commission_amount) : "—"}</td>
      <td>{staff && !DONE.includes(o.status) && <button className="btn sm" onClick={() => setEditItems(o)}>Articles</button>}
        {o.status === "waiting_pickup" && !o.pickup_date && <button className="btn sm" onClick={async () => { if (confirm("Supprimer ce colis ?")) { try { await api(`/orders/${o.id}`, { method: "DELETE" }); onChange(); } catch (x: any) { alert(x.message); } } }}>Supprimer</button>}
        {staff && ["returned", "refused", "cancelled"].includes(o.status) && <button className="btn sm" onClick={async () => { await api(`/orders/${o.id}/return-received`, { method: "POST", body: {} }); onChange(); }}>Retour reçu</button>}</td></tr>)}
    {!rows.length && <tr><td colSpan={9} className="sub">Aucune commande sur cette période.</td></tr>}</tbody></table>
    {editItems && <EditItems o={editItems} close={() => setEditItems(null)} done={() => { setEditItems(null); onChange(); }} />}</div>;
}

/** Le client ne veut plus qu'une partie du colis : on retire des pièces, le stock les récupère, le prix suit l'offre. */
function EditItems({ o, close, done }: { o: any; close: () => void; done: () => void }) {
  const old = JSON.parse(o.items_json || "[]") as { code: string; qty: number }[];
  const [lines, setLines] = useState(old.map((l) => ({ ...l })));
  const [packs, setPacks] = useState<{ qty: number; price: number }[]>([]); const [price, setPrice] = useState(String(o.cod_amount ?? ""));
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [touched, setTouched] = useState(false);
  useEffect(() => { api(`/stock?brand_id=${o.brand_id}`).then((s) => setPacks(s.pack_prices || [])).catch(() => {}); }, [o.brand_id]);
  const pieces = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0), oldPieces = old.reduce((s, l) => s + l.qty, 0);
  const packPrice = packs.find((p) => p.qty === pieces)?.price;
  useEffect(() => { if (!touched && packPrice != null && pieces !== oldPieces && !o.is_exchange) setPrice(String(packPrice)); }, [packPrice, pieces]);
  const save = async (e: React.FormEvent) => { e.preventDefault(); setErr(""); setBusy(true);
    try { await api(`/orders/${o.id}/items`, { method: "PUT", body: { items: lines, price: Number(price) } }); done(); } catch (x: any) { setErr(x.message); } setBusy(false); };
  return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
    <form className="card modal" onSubmit={save}>
      <h2 style={{ margin: 0 }}>Articles du colis {o.tracking_code}</h2>
      <span className="sub">{o.customer_name} · {o.city}. Mets 0 ou « Retirer » pour enlever une pièce ; elle revient dans le stock.</span>
      {err && <div className="err">{err}</div>}
      {lines.map((l, i) => { const max = old[i].qty; return <div key={i} className="row" style={{ flexWrap: "nowrap", opacity: Number(l.qty) ? 1 : 0.5 }}>
        <b style={{ flex: 1 }}>{l.code}</b>
        <input style={{ width: 90 }} type="number" min={0} max={max} value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: Math.max(0, Math.min(max, Number(e.target.value) || 0)) } : x)))} />
        <span className="sub" style={{ width: 60 }}>/ {max}</span>
        <button type="button" className="btn sm" onClick={() => setLines(lines.map((x, j) => (j === i ? { ...x, qty: 0 } : x)))}>Retirer</button></div>; })}
      <Field l="Nouveau prix que le client paie (MAD)"><input type="number" min={0} value={price} onChange={(e) => { setTouched(true); setPrice(e.target.value); }} required />
        {packPrice != null && <span className="sub">Offre {pieces} pièce{pieces > 1 ? "s" : ""} : {packPrice} MAD</span>}</Field>
      <div className="warnbox">OzoneExpress ne permet pas de modifier un colis par l'API : appelle ou écris à Ozon pour changer le prix ({price || "?"} MAD) et le contenu de ce colis.</div>
      <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={close}>Annuler</button><button className="btn pri" disabled={busy || !pieces}>{busy ? "…" : "Enregistrer"}</button></div>
    </form></div>;
}

// ---------- Suivi ----------
export function Suivi({ me, brandId, brand }: P) {
  const [rows, setRows] = useState<any[]>([]); const [q, setQ] = useState(""); const [status, setStatus] = useState(""); const [stuck, setStuck] = useState(false);
  const load = useCallback(() => api(`/orders?brand_id=${brandId}&q=${encodeURIComponent(q)}&status=${status}${stuck ? `&stuck=${brand?.stuck_days || 5}` : ""}`).then(setRows), [brandId, q, status, stuck]);
  useEffect(() => { load(); }, [load]);
  return <><Head t="Suivi des commandes" s="Statut OzoneExpress de chaque colis" />
    <div className="card"><div className="row"><input style={{ maxWidth: 320 }} placeholder="Tracking, article, nom ou téléphone" value={q} onChange={(e) => setQ(e.target.value)} />
      <select style={{ width: "auto" }} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tous les statuts</option>{Object.entries(statusLabel).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
      <label><input type="checkbox" style={{ width: 18, minHeight: 0 }} checked={stuck} onChange={(e) => setStuck(e.target.checked)} /> Bloqués</label></div>
      <OrdersTable rows={rows} me={me} onChange={load} /></div></>;
}

// ---------- Leads ----------
const LEAD: Record<string, [string, string]> = { new: ["Nouveau", "warn"], attempt1: ["Tentative 1", ""], attempt2: ["Tentative 2", ""], attempt3: ["Tentative 3", "bad"], callback: ["À rappeler", "warn"], confirmed: ["Confirmé", "ok"], cancelled: ["Annulé", "bad"], unreachable: ["Injoignable", "bad"] };
export function Leads({ me, brandId, go, setPrefill }: P) {
  const [rows, setRows] = useState<any[]>([]); const [err, setErr] = useState("");
  const load = useCallback(() => api(`/leads?brand_id=${brandId}`).then(setRows).catch((x) => setErr(x.message)), [brandId]);
  useEffect(() => { load(); }, [load]);
  const act = async (id: number, body: any) => { try { await api(`/leads/${id}/action`, { body }); load(); } catch (x: any) { alert(x.message); } };
  const confirmLead = (l: any) => { const prods = JSON.parse(l.products_json || "[]"); if (l.needs_product) alert("Produit à choisir : le SKU YouCan ne correspond à aucun article.");
    setPrefill({ customer_name: l.customer_name, phone: l.phone, address: l.address, city: l.city, price: String(l.price || ""), lead_id: l.id, items: prods.filter((p: any) => p.code).map((p: any) => ({ code: p.code, qty: p.qty })).concat([{ code: "", qty: 1 }]) }); go("new"); };
  const n = (s: string) => rows.filter((r) => r.status === s).length;
  return <><Head t="Leads site web" s="Commandes reçues de YouCan à confirmer par téléphone" />
    {err && <div className="err">{err}</div>}
    <div className="row"><span className="tag warn">Nouveaux : {n("new")}</span><span className="tag">À rappeler : {n("callback")}</span><span className="tag ok">Confirmés : {n("confirmed")}</span>
      <span className="tag">Taux de confirmation : {rows.length ? Math.round((n("confirmed") / rows.length) * 100) : 0}%</span></div>
    <div className="card scroll"><table><thead><tr><th>Reçu</th><th>Client</th><th>Ville</th><th>Produits</th><th>Prix</th><th>Statut</th><th>Agent</th><th>Actions</th></tr></thead><tbody>
      {rows.map((l) => { const [lab, cls] = LEAD[l.status] || [l.status, ""]; return <tr key={l.id}><td>{l.created_at?.slice(5, 16)}</td><td>{l.customer_name}<br /><a href={`tel:${l.phone}`}>{l.phone}</a>{waLink(l.phone) && " · "}{waLink(l.phone) && <a href={waLink(l.phone)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}{waBusinessLink(l.phone) && <> · <a href={waBusinessLink(l.phone)}>WA Business</a></>}</td><td>{l.city}</td>
        <td>{JSON.parse(l.products_json || "[]").map((p: any) => p.code ? `${p.code}×${p.qty}` : `⚠ ${p.name}`).join(", ")}</td><td>{mad(l.price)}</td>
        <td><span className={"tag " + cls}>{lab}</span>{l.callback_at && <div className="sub">{l.callback_at}</div>}{l.ozon_status && <div><Tag st={l.ozon_status} /></div>}</td><td>{l.agent_name || <button className="btn sm" onClick={() => act(l.id, { action: "claim" })}>Prendre</button>}</td>
        <td><div className="row">{!["confirmed"].includes(l.status) && <>
          <button className="btn sm pri" onClick={() => confirmLead(l)}>Confirmer → colis</button>
          <button className="btn sm" onClick={() => act(l.id, { action: "attempt" })}>Pas de réponse</button>
          <button className="btn sm" onClick={() => { const d = prompt("Rappel (AAAA-MM-JJ HH:MM)"); if (d) act(l.id, { action: "callback", callback_at: d }); }}>Rappeler</button>
          <button className="btn sm" onClick={() => { const m = prompt("Motif d'annulation"); if (m) act(l.id, { action: "cancel", note: m }); }}>Annuler</button></>}
          {["cancelled", "unreachable"].includes(l.status) && <button className="btn sm" onClick={() => act(l.id, { action: "reopen" })}>Rouvrir</button>}</div></td></tr>; })}
      {!rows.length && <tr><td colSpan={8} className="sub">Aucun lead pour l'instant. Branche le webhook YouCan dans Paramètres.</td></tr>}</tbody></table></div></>;
}

// ---------- Stock ----------
const SC: Record<string, string> = { Healthy: "ok", Low: "warn", Critical: "bad", "Out of stock": "bad", "Slow-moving": "", "Not selling": "" };
export function Stock({ brandId }: P) {
  const [d, setD] = useState<any>({ articles: [], log: [] }); const [from, setFrom] = useState(today()); const [to, setTo] = useState(today()); const [q, setQ] = useState(""); const [style, setStyle] = useState("");
  const load = useCallback(() => api(`/stock?brand_id=${brandId}&from=${from}&to=${to}`).then(setD).catch(() => {}), [brandId, from, to]);
  useEffect(() => { load(); }, [load]);
  const styles = useMemo(() => { const m: Record<string, number> = {}; d.articles.forEach((a: any) => (m[a.style] = (m[a.style] || 0) + a.quantity)); return m; }, [d]);
  const adj = async (a: any, mode: string) => { const v = prompt(mode === "set" ? "Total réel compté" : "Quantité"); if (v == null) return; const note = prompt("Note (optionnel)") || ""; try { await api(`/articles/${a.id}/stock`, { body: { mode, qty: Number(v), note } }); load(); } catch (x: any) { alert(x.message); } };
  const [edit, setEdit] = useState<any>(null);
  const del = async (a: any) => {
    if (!confirm(`Supprimer l'article ${a.code} (${a.style || ""} ${a.colour || ""}) ?\n\nIl disparaît du stock et des commandes, mais l'historique est gardé. Pour le récupérer : « + Article » avec le même code.`)) return;
    try { await api(`/articles/${a.id}`, { method: "DELETE" }); load(); } catch (x: any) { alert(x.message); } };
  const rows = d.articles.filter((a: any) => (!style || a.style === style) && (!q || (a.code + a.style).toLowerCase().includes(q.toLowerCase())));
  return <><Head t="Vue du stock" s="Pièces par article, vitesse de vente et jours restants" />
    {edit && <EditArticle a={edit} close={() => setEdit(null)} saved={() => { setEdit(null); load(); }} />}
    <div className="row">{Object.entries(styles).map(([s, n]) => <button key={s} className={"btn sm" + (style === s ? " pri" : "")} onClick={() => setStyle(style === s ? "" : s)}>{s} : {n as number}</button>)}</div>
    <div className="row"><input type="date" style={{ width: "auto" }} value={from} onChange={(e) => setFrom(e.target.value)} /><input type="date" style={{ width: "auto" }} value={to} onChange={(e) => setTo(e.target.value)} />
      <input style={{ maxWidth: 260 }} placeholder="Style ou code" value={q} onChange={(e) => setQ(e.target.value)} />
      <button className="btn" onClick={async () => { const code = prompt("Code (ex. K4-NOIR)"); if (!code) return; const style = prompt("Style") || ""; const colour = prompt("Couleur") || ""; const quantity = Number(prompt("Quantité de départ") || 0); try { await api("/articles", { body: { brand_id: brandId, code, style, colour, quantity } }); load(); } catch (x: any) { alert(x.message); } }}>+ Article</button></div>
    <div className="card scroll"><table><thead><tr><th>Style</th><th>Couleur</th><th>Code</th><th>Qté</th><th>Entrées</th><th>Sorties</th><th>Jours restants</th><th>Statut</th><th>À commander</th><th /></tr></thead><tbody>
      {rows.map((a: any) => <tr key={a.id}><td>{a.style}</td><td>{a.colour}</td><td>{a.code}</td><td><b>{a.quantity}</b></td><td>+{a.in_range}</td><td>−{a.out_range}</td>
        <td>{a.daysLeft == null ? "—" : a.daysLeft > 365 ? "365j+" : Math.round(a.daysLeft) + " j"}</td><td><span className={"tag " + (SC[a.status] || "")}>{a.status}</span></td><td>{a.restock}</td>
        <td><div className="row"><button className="btn sm" onClick={() => adj(a, "add")}>+ Ajouter</button><button className="btn sm" onClick={() => adj(a, "remove")}>− Retirer</button><button className="btn sm" onClick={() => adj(a, "set")}>Fixer</button>
          <button className="btn sm" onClick={() => setEdit(a)}>Modifier</button><button className="btn sm danger" onClick={() => del(a)}>Supprimer</button></div></td></tr>)}</tbody></table></div>
    <div className="card scroll"><b>Journal des mouvements</b><table><thead><tr><th>Date</th><th>Article</th><th>Type</th><th>Qté</th><th>Solde</th><th>Note</th></tr></thead><tbody>
      {d.log.map((m: any) => <tr key={m.id}><td>{m.movement_date}</td><td>{m.code}</td><td>{m.type}</td><td>{m.quantity_delta > 0 ? "+" : ""}{m.quantity_delta}</td><td>{m.balance_after}</td><td>{m.note}</td></tr>)}</tbody></table></div></>;
}

/** Fenêtre « Modifier l'article » : infos + quantité. Un changement de quantité passe par « Fixer » pour garder le journal. */
function EditArticle({ a, close, saved }: { a: any; close: () => void; saved: () => void }) {
  const showCost = a.unit_cost !== undefined; // seulement owner / admin
  const [f, setF] = useState<any>({ code: a.code ?? "", style: a.style ?? "", colour: a.colour ?? "", quantity: String(a.quantity ?? 0),
    selling_price: String(a.selling_price ?? ""), min_price: String(a.min_price ?? ""), unit_cost: String(a.unit_cost ?? ""), note: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setF((x: any) => ({ ...x, [k]: v }));
  const qtyChanged = Number(f.quantity) !== Number(a.quantity);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    if (!f.code.trim()) return setErr("Le code est obligatoire");
    const qn = Number(f.quantity); if (!Number.isInteger(qn) || qn < 0) return setErr("Quantité invalide");
    setBusy(true);
    try {
      await api(`/articles/${a.id}`, { method: "PUT", body: { code: f.code.trim(), style: f.style, colour: f.colour, selling_price: f.selling_price, min_price: f.min_price, ...(showCost ? { unit_cost: f.unit_cost } : {}) } });
      if (qtyChanged) await api(`/articles/${a.id}/stock`, { body: { mode: "set", qty: qn, note: f.note || "Modification de l'article" } });
      saved();
    } catch (x: any) { setErr(x.message); setBusy(false); }
  };
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && close(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [close]);
  return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
    <form className="card modal" onSubmit={save}>
      <h2 style={{ margin: 0 }}>Modifier l'article</h2>
      {err && <div className="err">{err}</div>}
      <div className="grid2">
        <Field l="Style (nom)"><input autoFocus value={f.style} onChange={(e) => set("style", e.target.value)} /></Field>
        <Field l="Couleur"><input value={f.colour} onChange={(e) => set("colour", e.target.value)} /></Field>
        <Field l="Code"><input value={f.code} onChange={(e) => set("code", e.target.value)} /></Field>
        <Field l="Quantité en stock"><input type="number" min={0} step={1} value={f.quantity} onChange={(e) => set("quantity", e.target.value)} /></Field>
        <Field l="Prix de vente (MAD)"><input type="number" min={0} step="any" value={f.selling_price} onChange={(e) => set("selling_price", e.target.value)} /></Field>
        <Field l="Prix minimum (MAD)"><input type="number" min={0} step="any" value={f.min_price} onChange={(e) => set("min_price", e.target.value)} /></Field>
        {showCost && <Field l="Coût d'achat (MAD)"><input type="number" min={0} step="any" value={f.unit_cost} onChange={(e) => set("unit_cost", e.target.value)} /></Field>}
      </div>
      {f.code.trim() !== a.code && <div className="warnbox">Le code change : mets le même SKU sur YouCan, sinon les nouveaux leads seront « produit à choisir ».</div>}
      {qtyChanged && <Field l={`Note pour le journal (${a.quantity} → ${f.quantity || 0})`}><input placeholder="ex. Inventaire, pièce abîmée…" value={f.note} onChange={(e) => set("note", e.target.value)} /></Field>}
      <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={close}>Annuler</button><button className="btn pri" disabled={busy}>{busy ? "…" : "Enregistrer"}</button></div>
    </form></div>;
}

// ---------- Bon de livraison ----------
export function BonLivraison({ brandId }: P) {
  const [d, setD] = useState<any>({ pending: [], history: [] }); const [sel, setSel] = useState<number[]>([]); const [res, setRes] = useState<any>(null); const [err, setErr] = useState("");
  const load = () => api(`/delivery-notes?brand_id=${brandId}`).then(setD).catch(() => {}); useEffect(() => { load(); }, [brandId]);
  return <><Head t="Bon de livraison" s="Regroupe les colis à ramasser et imprime les étiquettes" />{err && <div className="err">{err}</div>}
    {res && <div className="okmsg">BL {res.ref} créé — <a href={res.pdf} target="_blank">BL PDF</a> · <a href={res.tickets} target="_blank">Étiquettes</a> · <a href={res.tickets4} target="_blank">Étiquettes 4/page</a></div>}
    <div className="card scroll"><div className="row"><button className="btn" onClick={() => setSel(sel.length === d.pending.length ? [] : d.pending.map((o: any) => o.id))}>Tout sélectionner</button>
      <button className="btn pri" disabled={!sel.length} onClick={async () => { setErr(""); try { setRes(await api("/delivery-notes", { body: { brand_id: brandId, order_ids: sel } })); setSel([]); load(); } catch (x: any) { setErr(x.message); } }}>Créer le bon de livraison ({sel.length})</button></div>
      <table><thead><tr><th /><th>Tracking</th><th>Client</th><th>Ville</th><th>Articles</th><th>Prix</th></tr></thead><tbody>
        {d.pending.map((o: any) => <tr key={o.id}><td><input type="checkbox" style={{ width: 18, minHeight: 0 }} checked={sel.includes(o.id)} onChange={(e) => setSel(e.target.checked ? [...sel, o.id] : sel.filter((x) => x !== o.id))} /></td><td>{o.tracking_code}</td><td>{o.customer_name}</td><td>{o.city}</td><td>{items(o.items_json)}</td><td>{mad(o.cod_amount)}</td></tr>)}</tbody></table></div>
    <div className="card scroll"><b>Historique</b><table><thead><tr><th>Réf</th><th>Date</th><th>Colis</th><th>Liens</th></tr></thead><tbody>{d.history.map((h: any) => <tr key={h.ref}><td>{h.ref}</td><td>{h.created_at?.slice(0, 16)}</td><td>{JSON.parse(h.tracking_codes).length}</td>
      <td><a href={`https://client.ozoneexpress.ma/pdf-delivery-note?dn-ref=${h.ref}`} target="_blank">BL</a> · <a href={`https://client.ozoneexpress.ma/pdf-delivery-note-tickets?dn-ref=${h.ref}`} target="_blank">Étiquettes</a></td></tr>)}</tbody></table></div></>;
}

// ---------- Rapport hebdo ----------
export function Weekly({ me, brandId }: P) {
  const [week, setWeek] = useState(today()); const [d, setD] = useState<any>({ rows: [] });
  useEffect(() => { api(`/weekly?brand_id=${brandId}&week_start=${week}`).then(setD).catch(() => {}); }, [brandId, week]);
  const owner = me.user.role === "owner"; const sum = (k: string) => d.rows.reduce((s: number, r: any) => s + (r[k] || 0), 0);
  return <><Head t="Rapport hebdomadaire" s="Confirmées Dim→Sam · livrées et retournées Lun→Dim suivant" />
    <div className="row"><input type="date" style={{ width: "auto" }} value={week} onChange={(e) => setWeek(e.target.value)} /><span className="sub">Semaine du {d.week_start}{d.frozen ? " · figée" : " · en cours"}</span></div>
    <div className="card scroll"><table><thead><tr><th>Agent</th><th>Confirmées</th><th>Livrées</th><th>Retournées</th><th>En route</th><th>Taux</th><th>Commission</th><th>Bonus équipe</th><th>Salaire</th><th>Total</th>{owner && <><th>Pub (TTC)</th><th>CPA</th></>}</tr></thead><tbody>
      {d.rows.map((r: any) => <tr key={r.agent_id}><td>{r.agent}</td><td>{r.confirmed}</td><td>{r.delivered}</td><td>{r.returned}</td><td>{r.on_the_way}</td><td>{r.rate}%</td><td>{mad(r.commission)}</td><td>{mad(r.team_bonus)}</td><td>{mad(r.salary)}</td><td><b>{mad(r.total)}</b></td>{owner && <><td>{mad(r.ad_spend)}</td><td>{mad(r.cpa)}</td></>}</tr>)}
      {me.user.role !== "agent" && <tr><td><b>Total</b></td><td>{sum("confirmed")}</td><td>{sum("delivered")}</td><td>{sum("returned")}</td><td>{sum("on_the_way")}</td><td /><td>{mad(sum("commission"))}</td><td>{mad(sum("team_bonus"))}</td><td>{mad(sum("salary"))}</td><td><b>{mad(sum("total"))}</b></td></tr>}</tbody></table></div></>;
}

// ---------- Finance ----------
const monthRange = (shift = 0): [string, string] => { const [y, m] = today().split("-").map(Number); const day = (d: Date) => d.toISOString().slice(0, 10);
  return [day(new Date(Date.UTC(y, m - 1 + shift, 1))), day(new Date(Date.UTC(y, m + shift, 0)))]; };
const weekRange = (shift = 0): [string, string] => { const t = new Date(today() + "T00:00:00Z"), day = (n: number) => new Date(t.getTime() + n * 864e5).toISOString().slice(0, 10), s = -t.getUTCDay() + shift * 7;
  return [day(s), day(s + 6)]; }; // Dim→Sam, comme le rapport hebdomadaire
const savedRate = () => { try { return localStorage.getItem("usd_rate") || ""; } catch { return ""; } };
const newExpense = () => ({ id: 0, category: "ads", currency: "MAD", rate: savedRate(), amount: "", article_ids: [] as number[], date: today(), note: "" });
export function Finance({ brandId }: P) {
  const [[from, to], setRange] = useState<[string, string]>(monthRange()); const [d, setD] = useState<any>(null);
  const [f, setF] = useState<any>(newExpense()); const [err, setErr] = useState(""); const [formErr, setFormErr] = useState(""); const [busy, setBusy] = useState(false);
  const req = React.useRef(0); // ignore une réponse arrivée après un changement de période ou de marque
  const load = useCallback(() => { const n = ++req.current; setErr("");
    return api(`/finance?brand_id=${brandId}&from=${from}&to=${to}`).then((x) => { if (n === req.current) setD(x); }).catch((x) => { if (n === req.current) { setD(null); setErr(x.message); } }); }, [brandId, from, to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setF(newExpense()); setFormErr(""); }, [brandId]);
  const set = (k: string, v: string) => setF((x: any) => ({ ...x, [k]: v }));
  const save = async (e: React.FormEvent) => { e.preventDefault(); setFormErr(""); setBusy(true);
    try { await api(f.id ? `/finance/expenses/${f.id}` : "/finance/expenses", { method: f.id ? "PUT" : "POST", body: { ...f, brand_id: brandId, amount: Number(f.amount), rate: Number(f.rate) } });
      if (f.currency === "USD") try { localStorage.setItem("usd_rate", String(f.rate)); } catch { /* stockage indisponible */ }
      setF({ ...newExpense(), category: f.category, currency: f.currency, date: f.date }); await load(); }
    catch (x: any) { setFormErr(x.message); } finally { setBusy(false); } };
  const del = async (x: any) => { if (!confirm(`Supprimer cette charge de ${mad(x.amount)} ?`)) return;
    try { await api(`/finance/expenses/${x.id}`, { method: "DELETE" }); if (f.id === x.id) setF(newExpense()); load(); } catch (y: any) { setErr(y.message); } };
  const inMad = Math.round(Number(f.amount) * (f.currency === "USD" ? Number(f.rate) : 1) * 100) / 100;
  const codeOf = (id: number) => d?.articles.find((a: any) => a.id === id)?.code ?? "?";
  const s = d?.summary, label = (k: string) => EXPENSE_CATEGORIES.find((c) => c.key === k)?.label ?? k;
  const presets: [string, [string, string]][] = [["Aujourd'hui", [today(), today()]], ["Cette semaine", weekRange()], ["Semaine dernière", weekRange(-1)], ["Ce mois", monthRange()], ["Mois dernier", monthRange(-1)]];
  return <><Head t="Finance" s="Bénéfice = colis livrés − charges (TVA 20 % ajoutée aux ads)" />
    <div className="row">{presets.map(([l, r]) => <button key={l} className={"btn sm" + (r[0] === from && r[1] === to ? " pri" : "")} onClick={() => setRange(r)}>{l}</button>)}
      <input type="date" aria-label="Du" style={{ width: "auto" }} value={from} max={to} onChange={(e) => e.target.value && setRange([e.target.value, to])} />
      <input type="date" aria-label="Au" style={{ width: "auto" }} value={to} min={from} onChange={(e) => e.target.value && setRange([from, e.target.value])} /></div>
    {err && <div className="err">{err}</div>}
    {s && <div className="stats">
      <div className="card stat"><span className="sub">Encaissé</span><b>{mad(s.revenue)}</b><span className="sub">{d.delivered} colis livré{d.delivered > 1 ? "s" : ""}</span></div>
      <div className="card stat"><span className="sub">Total des charges</span><b>{mad(s.charges)}</b><span className="sub">TVA ads comprise</span></div>
      <div className="card stat"><span className="sub">Bénéfice</span><b style={{ color: s.profit < 0 ? "var(--bad)" : "var(--ok)" }}>{mad(s.profit)}</b><span className="sub">{s.margin == null ? "Aucune vente livrée" : `Marge ${s.margin} %`}</span></div></div>}
    {s && <div className="card scroll"><b>Détail du calcul</b><table><tbody>
      <tr><td>Encaissé sur les colis livrés</td><td className="num">{mad(s.revenue)}</td></tr>
      {[["Production", s.production], ["Transport", s.transport], ["Emballage", s.packaging], ["Ads (HT)", s.ads_ht], ["TVA 20 % sur les ads", s.ads_tva], ["Autre", s.other]].map(([l, v]) => <tr key={l}><td>{l}</td><td className="num">− {mad(v)}</td></tr>)}
      <tr><td><b>Bénéfice</b></td><td className="num"><b>{mad(s.profit)}</b></td></tr></tbody></table></div>}
    {d && <ArticleProfits rows={d.by_article} s={s} />}
    <Arrivals key={brandId} brandId={brandId} />
    <form className="card" onSubmit={save}><b>{f.id ? "Modifier la charge" : "Ajouter une charge"}</b>{formErr && <div className="err">{formErr}</div>}
      <div className="grid2">
        <Field l="Type"><select value={f.category} onChange={(e) => set("category", e.target.value)}>{EXPENSE_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></Field>
        <Field l={f.category === "ads" ? "Montant hors TVA" : "Montant"}><div className="row" style={{ flexWrap: "nowrap" }}><input type="number" min={0.01} step="0.01" value={f.amount} onChange={(e) => set("amount", e.target.value)} required />
          <select aria-label="Devise" style={{ width: 100 }} value={f.currency} onChange={(e) => set("currency", e.target.value)}><option value="MAD">MAD</option><option value="USD">USD</option></select></div>
          {inMad > 0 && (f.category === "ads" || f.currency === "USD") && <span className="sub">{mad(inMad)}{f.category === "ads" && <> + TVA {mad(adsTva(inMad))} = {mad(expenseTotal("ads", inMad))}</>}</span>}</Field>
        {f.currency === "USD" && <Field l="Taux : 1 USD = ? MAD"><input type="number" min={0.01} step="any" value={f.rate} onChange={(e) => set("rate", e.target.value)} required /></Field>}
        <Field l="Date"><input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} required /></Field>
        <Field l="Note (optionnel)"><input value={f.note} onChange={(e) => set("note", e.target.value)} /></Field></div>
      <div className="f"><label>Articles concernés</label><div className="row">
        <button type="button" className={"btn sm" + (f.article_ids.length ? "" : " pri")} onClick={() => setF({ ...f, article_ids: [] })}>Tous</button>
        {(d?.articles || []).filter((a: any) => !a.archived || f.article_ids.includes(a.id)).map((a: any) => { const on = f.article_ids.includes(a.id); return <button type="button" key={a.id} title={a.name} aria-pressed={on} className={"btn sm" + (on ? " pri" : "")}
          onClick={() => setF({ ...f, article_ids: on ? f.article_ids.filter((x: number) => x !== a.id) : [...f.article_ids, a.id] })}>{a.code}</button>; })}</div>
        <span className="sub">La charge est partagée entre ces articles selon les pièces sorties sur la période affichée.</span></div>
      <div className="row"><button className="btn pri" disabled={busy}>{busy ? "…" : f.id ? "Enregistrer" : "Ajouter"}</button>{!!f.id && <button type="button" className="btn" onClick={() => { setF(newExpense()); setFormErr(""); }}>Annuler</button>}</div></form>
    {d && <div className="card scroll"><b>Charges de la période</b><table><thead><tr><th>Date</th><th>Type</th><th>Articles</th><th>Montant saisi</th><th>Coût total</th><th>Note</th><th /></tr></thead><tbody>
      {d.expenses.map((x: any) => <tr key={x.id}><td>{x.date}</td><td>{label(x.category)}</td><td>{x.article_ids.length ? x.article_ids.map(codeOf).join(", ") : "Tous"}</td><td>{mad(x.amount)}{x.usd != null && <div className="sub">{x.usd} USD × {x.rate}</div>}</td><td><b>{mad(expenseTotal(x.category, x.amount))}</b></td><td>{x.note}</td>
        <td><div className="row"><button className="btn sm" onClick={() => { setF({ ...x, currency: x.usd != null ? "USD" : "MAD", amount: String(x.usd ?? x.amount), rate: x.rate != null ? String(x.rate) : savedRate(), note: x.note || "" }); setFormErr(""); }}>Modifier</button><button className="btn sm danger" onClick={() => del(x)}>Supprimer</button></div></td></tr>)}
      {!d.expenses.length && <tr><td colSpan={7} className="sub">Aucune charge sur cette période.</td></tr>}</tbody></table></div>}</>;
}

/** Arrivages : ce qui est arrivé par article, et où sont les pièces aujourd'hui. Les cases sont modifiables, le reste est calculé. */
function Arrivals({ brandId }: { brandId: number }) {
  const [d, setD] = useState<any>(null); const [b, setB] = useState<any>(null); const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/finance/arrivals?brand_id=${brandId}`).then((x) => { setD(x); setB(x.book); }).catch((x) => setErr(x.message)), [brandId]);
  useEffect(() => { load(); }, [load]);
  if (!b) return err ? <div className="err">{err}</div> : null;
  const edit = (x: any) => { setMsg(""); setB({ ...b, ...x }); };
  const arr = (i: number, x: any) => edit({ arrivals: b.arrivals.map((a: any, j: number) => (j === i ? { ...a, ...x } : a)) });
  const cell = (label: string, v: any, on: (v: string) => void) => <input aria-label={label} type="number" min={0} style={{ width: 84, minHeight: 36, padding: "0 8px", textAlign: "right" }} value={v ?? ""} onChange={(e) => on(e.target.value)} />;
  const lines = d.articles.map((a: any) => ({ a, ...arrivalLine(b, a.id, a.quantity, a.delivered_after) }));
  const sum = (f: (l: any) => number) => lines.reduce((s: number, l: any) => s + f(l), 0), of = (k: string) => sum((l) => Number(b[k][l.a.id]) || 0);
  const save = async () => { setErr(""); setMsg(""); setBusy(true); try { await api("/finance/arrivals", { method: "PUT", body: { brand_id: brandId, book: b } }); await load(); setMsg("Arrivages enregistrés"); } catch (x: any) { setErr(x.message); } finally { setBusy(false); } };
  return <div className="card scroll"><b>Arrivages</b><span className="sub">En cours = arrivé − stock − atelier − gratuit − livré. « Atelier » : pièces finies pas encore ajoutées au stock.</span>
    {err && <div className="err">{err}</div>}{msg && <div className="okmsg">{msg}</div>}
    <table className="nums"><thead><tr><th>Article</th>{b.arrivals.map((a: any, i: number) => <th key={i}>{a.name}<br /><button type="button" className="btn sm" aria-label={`Retirer ${a.name}`} onClick={() => confirm(`Retirer ${a.name} ?`) && edit({ arrivals: b.arrivals.filter((_: any, j: number) => j !== i) })}>×</button></th>)}
      <th>Total arrivé</th><th>Stock (app)</th><th>Atelier</th><th>Gratuit (influs, UGC)</th><th>Livrées au {b.date.split("-").reverse().join("/")}</th><th>Livrées total</th><th>En cours</th></tr></thead><tbody>
      {lines.map(({ a, total, delivered, transit }: any) => <tr key={a.id}><td><b>{a.code}</b><div className="sub">{a.name}</div></td>
        {b.arrivals.map((x: any, i: number) => <td key={i}>{cell(`${x.name} ${a.code}`, x.qty[a.id], (v) => arr(i, { qty: { ...x.qty, [a.id]: v } }))}</td>)}
        <td><b>{total}</b></td><td>{a.quantity}</td>{["workshop", "free", "delivered"].map((k) => <td key={k}>{cell(`${k} ${a.code}`, b[k][a.id], (v) => edit({ [k]: { ...b[k], [a.id]: v } }))}</td>)}
        <td><b>{delivered}</b></td><td>{transit < 0 ? <span className="tag bad">Écart {transit}</span> : <b>{transit}</b>}</td></tr>)}
      <tr><td><b>Total</b></td>{b.arrivals.map((x: any, i: number) => <td key={i}><b>{sum((l) => Number(x.qty[l.a.id]) || 0)}</b></td>)}<td><b>{sum((l) => l.total)}</b></td><td><b>{sum((l) => l.a.quantity)}</b></td><td><b>{of("workshop")}</b></td><td><b>{of("free")}</b></td><td><b>{of("delivered")}</b></td><td><b>{sum((l) => l.delivered)}</b></td><td><b>{sum((l) => l.transit)}</b></td></tr>
      {!!b.arrivals.length && <tr><td>Coût production (MAD)<div className="sub">total de l'arrivage</div></td>{b.arrivals.map((x: any, i: number) => { const n = sum((l) => Number(x.qty[l.a.id]) || 0); return <td key={i}>{cell(`Coût ${x.name}`, x.cost, (v) => arr(i, { cost: v }))}{Number(x.cost) > 0 && n > 0 && <div className="sub">{mad(Number(x.cost) / n)} / pièce</div>}</td>; })}<td colSpan={7} /></tr>}</tbody></table>
    <div className="row"><button type="button" className="btn" onClick={() => edit({ arrivals: [...b.arrivals, { name: `Arrivage ${b.arrivals.length + 1}`, cost: null, qty: {} }] })}>+ Arrivage</button><button type="button" className="btn pri" disabled={busy} onClick={save}>{busy ? "…" : "Enregistrer"}</button></div></div>;
}

/** Une ligne par article : pièces sorties / livrées, part de chaque charge, coût et bénéfice. */
function ArticleProfits({ rows, s }: { rows: any[]; s: any }) {
  const per = (x: number, n: number) => (n ? mad(x / n) : "—"), sum = (k: string) => rows.reduce((t, r) => t + r[k], 0), sent = sum("sent"), delivered = sum("delivered");
  const cats: [string, string, number][] = [["ads", "Ads + TVA", s.ads_ttc], ["transport", "Transport", s.transport], ["packaging", "Emballage", s.packaging], ["production", "Production", s.production], ["other", "Autre", s.other]];
  const profit = (n: number) => <b style={{ color: n < 0 ? "var(--bad)" : "var(--ok)" }}>{mad(n)}</b>;
  return <div className="card scroll"><b>Bénéfice par article</b><span className="sub">Sorties = pièces commandées sur la période. Livrées = pièces livrées sur la période.</span>
    <table className="nums"><thead><tr><th>Article</th><th>Sorties</th><th>Livrées</th><th>Encaissé</th>{cats.map(([k, l]) => <th key={k}>{l}</th>)}<th>Total charges</th><th>Coût / sortie</th><th>Coût / livrée</th><th>Bénéfice</th><th>Bénéfice / livrée</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.id}><td><b>{r.code}</b>{r.name && <div className="sub">{r.name}</div>}</td><td>{r.sent}</td><td>{r.delivered}</td><td>{mad(r.revenue)}</td>{cats.map(([k]) => <td key={k}>{mad(r.costs[k] || 0)}</td>)}
        <td><b>{mad(r.charges)}</b></td><td>{per(r.charges, r.sent)}</td><td>{per(r.charges, r.delivered)}</td><td>{profit(r.profit)}</td><td>{per(r.profit, r.delivered)}</td></tr>)}
      <tr><td><b>Total</b></td><td><b>{sent}</b></td><td><b>{delivered}</b></td><td><b>{mad(s.revenue)}</b></td>{cats.map(([k, , v]) => <td key={k}><b>{mad(v)}</b></td>)}
        <td><b>{mad(s.charges)}</b></td><td><b>{per(s.charges, sent)}</b></td><td><b>{per(s.charges, delivered)}</b></td><td>{profit(s.profit)}</td><td><b>{per(s.profit, delivered)}</b></td></tr></tbody></table></div>;
}

// ---------- Paramètres ----------
export function Settings({ brandId }: P) {
  const [s, setS] = useState<any>(null); const [msg, setMsg] = useState(location.search.includes("youcan=connected") ? "YouCan connecté. Fais une commande test sur le store et regarde « Leads site web »." : ""); const [key, setKey] = useState("");
  const load = () => api(`/settings/${brandId}`).then(setS); useEffect(() => { load(); }, [brandId]);
  if (!s) return null; const set = (k: string, v: any) => setS({ ...s, [k]: v });
  const save = async (extra: any = {}) => { await api(`/settings/${brandId}`, { method: "PUT", body: { ...s, ozon_api_key: key || undefined, ...extra } }); setKey(""); setMsg("Enregistré"); load(); };
  const hook = `${location.origin}/api/leads/webhook?token=${s.webhook_token}`;
  return <><Head t="Paramètres" s="Marque, OzoneExpress et YouCan" />{msg && <div className="okmsg">{msg}</div>}
    <div className="card"><div className="grid2">
      <Field l="Nom de la marque"><input value={s.name || ""} onChange={(e) => set("name", e.target.value)} /></Field>
      <Field l="OzoneExpress — Customer ID"><input value={s.ozon_customer_id || ""} onChange={(e) => set("ozon_customer_id", e.target.value)} /></Field>
      <Field l={`OzoneExpress — Clé API ${s.has_ozon_key ? "(déjà enregistrée)" : ""}`}><input type="password" placeholder="Colle la clé ici" value={key} onChange={(e) => setKey(e.target.value)} /></Field>
      <Field l="URL API"><input value={s.ozon_api_url || ""} onChange={(e) => set("ozon_api_url", e.target.value)} /></Field>
      <Field l="Frais de livraison par défaut (MAD)"><input type="number" value={s.default_delivery_fee ?? 0} onChange={(e) => set("default_delivery_fee", Number(e.target.value))} /></Field>
      <Field l="Frais de retour par défaut (MAD)"><input type="number" value={s.default_return_fee ?? 0} onChange={(e) => set("default_return_fee", Number(e.target.value))} /></Field>
      <Field l="Commission (% du prix payé)"><input type="number" value={s.commission_pct ?? 0} onChange={(e) => set("commission_pct", Number(e.target.value))} /></Field>
      <Field l="Bonus chef d'équipe (MAD / colis)"><input type="number" value={s.tl_bonus ?? 0} onChange={(e) => set("tl_bonus", Number(e.target.value))} /></Field>
      <Field l="Seuil stock bas (jours)"><input type="number" value={s.low_stock_days ?? 7} onChange={(e) => set("low_stock_days", Number(e.target.value))} /></Field>
      <Field l="Colis bloqué après (jours)"><input type="number" value={s.stuck_days ?? 5} onChange={(e) => set("stuck_days", Number(e.target.value))} /></Field>
      </div>
      <PackPrices v={s.pack_prices || []} onChange={(v) => set("pack_prices", v)} />
      <label><input type="checkbox" style={{ width: 18, minHeight: 0 }} checked={!!s.order_moves_stock} onChange={(e) => set("order_moves_stock", e.target.checked ? 1 : 0)} /> « Nouvelle commande » sort le stock</label>
      <div className="row"><button className="btn pri" onClick={() => save()}>Enregistrer</button><button className="btn" onClick={() => confirm("Régénérer le token ? L'ancien webhook cessera de marcher (reconnecte YouCan ensuite).") && save({ regenerate_webhook: true })}>Régénérer le token webhook</button></div></div>
    <YoucanCard s={s} brandId={brandId} hook={hook} reload={load} /></>;
}

function PackPrices({ v, onChange }: { v: { qty: any; price: any }[]; onChange: (v: any[]) => void }) {
  const up = (i: number, k: string, val: string) => onChange(v.map((p, j) => (j === i ? { ...p, [k]: val } : p)));
  return <div className="f"><label>Prix par nombre de pièces (offre)</label>
    <span className="sub">Ex. 1 pièce = 199, 2 pièces = 299. Le prix se remplit tout seul dans « Nouvelle commande », et ce prix n'est pas « sous le minimum ».</span>
    {v.map((p, i) => <div key={i} className="row" style={{ flexWrap: "nowrap" }}>
      <input style={{ width: 90 }} type="number" min={1} value={p.qty} onChange={(e) => up(i, "qty", e.target.value)} /><span>pièce(s) =</span>
      <input style={{ width: 120 }} type="number" min={0} value={p.price} onChange={(e) => up(i, "price", e.target.value)} /><span>MAD</span>
      <button type="button" className="btn sm" onClick={() => onChange(v.filter((_, j) => j !== i))}>Retirer</button></div>)}
    <button type="button" className="btn sm" style={{ alignSelf: "flex-start" }} onClick={() => onChange([...v, { qty: (v.length ? Math.max(...v.map((p) => Number(p.qty) || 0)) : 0) + 1, price: "" }])}>+ Offre</button></div>;
}

function YoucanCard({ s, brandId, hook, reload }: { s: any; brandId: number; hook: string; reload: () => void }) {
  const q = s.youcan_queue || {}, d = s.youcan_diag || {};
  const exp = s.youcan_expires_at ? new Date(s.youcan_expires_at).toLocaleDateString("fr-MA") : null;
  return <div className="card"><h2 style={{ marginTop: 0 }}>YouCan</h2>
    {!s.youcan_client_ready && <div className="err">Il manque YOUCAN_CLIENT_ID / YOUCAN_CLIENT_SECRET côté Cloudflare (voir README, section YouCan).</div>}
    <p>{s.youcan_connected ? <><b style={{ color: "var(--ok)" }}>Connecté</b>{exp && <> · token valable jusqu'au {exp} (renouvelé automatiquement)</>}</> : <b>Pas encore connecté</b>}</p>
    <p className="sub">Chaque nouvelle commande YouCan arrive dans « Leads site web ». Quand tu crées le colis, puis à chaque changement Ozon (en route, livré, retour), le statut est renvoyé à YouCan.</p>
    <div className="row"><a className="btn pri" href={`/api/youcan/connect?brand_id=${brandId}`}>{s.youcan_connected ? "Reconnecter YouCan" : "Connecter YouCan"}</a><button className="btn" onClick={reload}>Actualiser</button></div>
    <p className="sub">Statuts à envoyer : {q.pending ?? 0} en attente · {q.failed ?? 0} en échec{q.last_error && <> — dernière erreur ({q.last_error.kind} {q.last_error.value}) : {q.last_error.last_error}</>}</p>
    <details><summary>Diagnostic</summary>
      <Field l="Webhook (déjà branché par « Connecter YouCan » ; à copier seulement pour un branchement manuel)"><input readOnly value={hook} onFocus={(e) => e.target.select()} /></Field>
      <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{["last_webhook", "last_webhook_error", "youcan_fetch_error", "youcan_signature_mismatch"].filter((k) => d[k]).map((k) => `${k} : ${d[k]}`).join("\n\n") || "Aucun webhook reçu pour l'instant."}</pre>
    </details></div>;
}

// ---------- Mon compte : changer son mot de passe ----------
export function Account({ me }: P) {
  const [f, setF] = useState({ current: "", next: "", again: "" }); const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(""); setErr("");
    if (f.next !== f.again) return setErr("Les deux nouveaux mots de passe ne sont pas identiques");
    setBusy(true);
    try { await api("/me/password", { body: { current: f.current, next: f.next } }); setF({ current: "", next: "", again: "" }); setMsg("Mot de passe changé. Les autres appareils ont été déconnectés."); }
    catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  return <><Head t="Mon compte" s={`${me.user.name} · ${ROLE_LABEL[me.user.role] ?? me.user.role}`} />
    <form className="card" style={{ maxWidth: 520 }} onSubmit={save}><h2 style={{ margin: 0 }}>Changer mon mot de passe</h2>
      {msg && <div className="okmsg">{msg}</div>}{err && <div className="err">{err}</div>}
      <Field l="Mot de passe actuel"><input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} required /></Field>
      <Field l="Nouveau mot de passe (6 caractères minimum)"><input type="password" autoComplete="new-password" minLength={6} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} required /></Field>
      <Field l="Répéter le nouveau mot de passe"><input type="password" autoComplete="new-password" minLength={6} value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} required /></Field>
      <div className="row"><button className="btn pri" disabled={busy}>{busy ? "…" : "Changer le mot de passe"}</button></div>
    </form></>;
}

// ---------- Utilisateurs (owner) : comptes + sections autorisées ----------
const EMPTY = { id: 0, name: "", phone: "", role: "agent", password: "", pages: ROLE_DEFAULTS.agent, brand_ids: [] as number[], weekly_salary: 0, is_active: 1 };
export function Users({ me }: P) {
  const [rows, setRows] = useState<any[]>([]); const [edit, setEdit] = useState<any>(null); const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<any[]>("/users").then(setRows).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const open = (u?: any) => { setErr(""); setMsg(""); setEdit(u ? { ...u, password: "" } : { ...EMPTY, brand_ids: me.brands.map((b: any) => b.id) }); };
  const toggle = (list: any[], v: any) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    const isOwnerRow = edit.role === "owner";
    const body: any = isOwnerRow ? { name: edit.name, phone: edit.phone } : { name: edit.name, phone: edit.phone, role: edit.role, pages: edit.pages, brand_ids: edit.brand_ids, weekly_salary: edit.weekly_salary, is_active: edit.is_active, password: edit.password || undefined };
    try { await api(edit.id ? `/users/${edit.id}` : "/users", { method: edit.id ? "PUT" : "POST", body }); setMsg(edit.id ? "Utilisateur mis à jour." : "Utilisateur créé. Donne-lui son téléphone et son mot de passe."); setEdit(null); load(); }
    catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  const label = (k: string) => SECTIONS.find((s) => s.key === k)?.label ?? k;
  return <><div className="head"><div><h1>Utilisateurs</h1><span className="sub">Qui peut se connecter, et à quelles sections</span></div><button className="btn pri" onClick={() => open()}>+ Ajouter un utilisateur</button></div>
    {msg && <div className="okmsg">{msg}</div>}{err && !edit && <div className="err">{err}</div>}
    {edit && <form className="card" onSubmit={save}>
      <h2 style={{ margin: 0 }}>{edit.id ? `Modifier ${edit.name}` : "Nouvel utilisateur"}</h2>{err && <div className="err">{err}</div>}
      <div className="grid2">
        <Field l="Nom"><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></Field>
        <Field l="Téléphone (identifiant de connexion)"><input inputMode="tel" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} required /></Field>
        {edit.role !== "owner" && <>
          <Field l="Rôle"><select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value, pages: edit.id ? edit.pages : ROLE_DEFAULTS[e.target.value] })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
          <Field l={edit.id ? "Nouveau mot de passe (laisser vide pour garder l'actuel)" : "Mot de passe (6 caractères minimum)"}><input type="text" autoComplete="off" minLength={6} value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} required={!edit.id} /></Field>
          <Field l="Salaire hebdomadaire (MAD, rôle Bureau)"><input type="number" min={0} value={edit.weekly_salary ?? 0} onChange={(e) => setEdit({ ...edit, weekly_salary: e.target.value })} /></Field>
          <Field l="Statut"><select value={edit.is_active ? 1 : 0} onChange={(e) => setEdit({ ...edit, is_active: Number(e.target.value) })}><option value={1}>Actif</option><option value={0}>Désactivé (ne peut plus se connecter)</option></select></Field>
        </>}
      </div>
      {edit.role === "owner" ? <p className="sub">Compte owner : accès à tout. Pour changer ton mot de passe, va dans « Mon compte ».</p> : <>
        <div className="f"><label>Sections autorisées</label>
          <div className="row">{SECTIONS.map((s) => <label key={s.key} className="tag" style={{ display: "inline-flex", gap: 6, alignItems: "center", cursor: "pointer", padding: "8px 12px", background: edit.pages.includes(s.key) ? "var(--accent-tint)" : undefined }}>
            <input type="checkbox" style={{ width: 16, minHeight: 16 }} checked={edit.pages.includes(s.key)} onChange={() => setEdit({ ...edit, pages: toggle(edit.pages, s.key) })} />{s.label}</label>)}</div>
          <span className="sub">« Confirmer → colis » dans les leads marche aussi sans « Nouvelle commande ». Les agents ne voient que leurs propres commandes et leads.</span></div>
        {me.brands.length > 1 && <div className="f"><label>Marques</label><div className="row">{me.brands.map((b: any) => <label key={b.id} className="tag" style={{ display: "inline-flex", gap: 6, alignItems: "center", padding: "8px 12px" }}>
          <input type="checkbox" style={{ width: 16, minHeight: 16 }} checked={edit.brand_ids.includes(b.id)} onChange={() => setEdit({ ...edit, brand_ids: toggle(edit.brand_ids, b.id) })} />{b.name}</label>)}</div></div>}
      </>}
      <div className="row"><button className="btn pri" disabled={busy}>{busy ? "…" : "Enregistrer"}</button><button type="button" className="btn" onClick={() => { setEdit(null); setErr(""); }}>Annuler</button></div>
    </form>}
    <div className="card scroll"><table><thead><tr><th>Nom</th><th>Téléphone</th><th>Rôle</th><th>Sections</th><th>Statut</th><th></th></tr></thead>
      <tbody>{rows.map((u) => <tr key={u.id}><td>{u.name}{u.id === me.user.id && <span className="sub"> (toi)</span>}</td><td>{u.phone}</td><td>{ROLE_LABEL[u.role] ?? u.role}</td>
        <td>{u.role === "owner" ? "Tout" : u.pages.map(label).join(", ") || "Aucune"}</td>
        <td>{u.is_active ? <span className="tag ok">Actif</span> : <span className="tag bad">Désactivé</span>}</td>
        <td>{(u.role !== "owner" || u.id === me.user.id) && <button className="btn sm" onClick={() => open(u)}>Modifier</button>}</td></tr>)}</tbody></table></div></>;
}
