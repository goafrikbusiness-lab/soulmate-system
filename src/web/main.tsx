import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { api } from "./api.ts";
import { NewOrder, Suivi, Leads, Stock, Weekly, BonLivraison, Settings } from "./pages.tsx";

type Me = { user: { id: number; name: string; role: string }; brands: any[]; agents: any[] };
const NAV: [string, string, string[]][] = [
  ["new", "Nouvelle commande", ["owner", "admin", "office", "agent"]], ["leads", "Leads site web", ["owner", "admin", "office", "agent"]],
  ["suivi", "Suivi des commandes", ["owner", "admin", "office", "agent"]], ["bl", "Bon de livraison", ["owner", "admin", "office"]],
  ["weekly", "Rapport hebdomadaire", ["owner", "admin", "office", "agent"]], ["stock", "Stock", ["owner", "admin", "office"]], ["settings", "Paramètres", ["owner"]],
];

function Login({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ phone: "", password: "", name: "", setup: false }); const [err, setErr] = useState("");
  const go = async (e: React.FormEvent) => { e.preventDefault(); setErr("");
    try { if (f.setup) await api("/setup", { body: { name: f.name, phone: f.phone, password: f.password, brand: "Soulmate" } }); await api("/login", { body: f }); onDone(); } catch (x: any) { setErr(x.message); } };
  return <div style={{ display: "grid", placeItems: "center", minHeight: "100vh" }}><form className="card" style={{ width: 380 }} onSubmit={go}>
    <img src="/logo-dark.png" alt="Soulmate" style={{ width: 220, alignSelf: "center" }} /><h1 style={{ textAlign: "center", fontSize: 22 }}>Gestion COD</h1>{err && <div className="err">{err}</div>}
    {f.setup && <div className="f"><label>Ton nom</label><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>}
    <div className="f"><label>Téléphone</label><input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
    <div className="f"><label>Mot de passe</label><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
    <button className="btn pri">{f.setup ? "Créer le compte owner" : "Se connecter"}</button>
    <a href="#" onClick={(e) => { e.preventDefault(); setF({ ...f, setup: !f.setup }); }}>{f.setup ? "J'ai déjà un compte" : "Première installation ?"}</a>
  </form></div>;
}

function App() {
  const [me, setMe] = useState<Me | null | false>(null);
  const [page, setPage] = useState(location.hash.slice(1) || "new");
  const [brandId, setBrandId] = useState<number>(0);
  const [prefill, setPrefill] = useState<any>(null);
  const load = () => api<Me>("/me").then((m) => { setMe(m); setBrandId((b) => b || m.brands[0]?.id || 0); }).catch(() => setMe(false));
  useEffect(() => { load(); const h = () => setPage(location.hash.slice(1) || "new"); addEventListener("hashchange", h); return () => removeEventListener("hashchange", h); }, []);
  if (me === null) return null;
  if (me === false) return <Login onDone={load} />;
  const go = (p: string) => (location.hash = p);
  const ctx = { me, brandId, brand: me.brands.find((b) => b.id === brandId), go, prefill, setPrefill };
  return <div className="shell">
    <aside className="side"><div className="logo"><img src="/logo-light.png" alt="Soulmate" /><small>COD · Maroc · OzoneExpress</small></div>
      <nav className="nav">{NAV.filter((n) => n[2].includes(me.user.role)).map(([k, l]) => <a key={k} href={"#" + k} className={page === k ? "on" : ""} aria-current={page === k ? "page" : undefined}>{l}</a>)}</nav>
      <div className="me"><span>{me.user.name}<br /><small>{me.user.role}</small></span><button className="btn sm" onClick={async () => { await api("/logout", { method: "POST", body: {} }); setMe(false); }}>Sortir</button></div></aside>
    <main className="main">
      <div className="head"><div /><select style={{ width: "auto" }} value={brandId} onChange={(e) => setBrandId(Number(e.target.value))}>{me.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
      {page === "new" && <NewOrder {...ctx} />}{page === "leads" && <Leads {...ctx} />}{page === "suivi" && <Suivi {...ctx} />}
      {page === "bl" && <BonLivraison {...ctx} />}{page === "weekly" && <Weekly {...ctx} />}{page === "stock" && <Stock {...ctx} />}{page === "settings" && <Settings {...ctx} />}
    </main></div>;
}
createRoot(document.getElementById("root")!).render(<App />);
