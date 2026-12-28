// Müllkarte – eigene Lovelace-Karte für Christians Abfall-Kalender.
// Vorne: nächste Abholung in einer Zeile (56 px wie die alte Trash-Card).
// Klick: eigenes Popup mit den nächsten 7 Terminen.
const VERSION = "0.1.1";

const TYPES = [
  { match: /gelber sack|plastik|wertstoff/i, icon: "mdi:recycle-variant", bg: "#f5c518", fg: "#1a1a1a" },
  { match: /papier/i, icon: "mdi:newspaper", bg: "#2f6fb2", fg: "#ffffff" },
  { match: /graue tonne|restabfall|restmüll/i, icon: "mdi:trash-can-outline", bg: "#9e9e9e", fg: "#1a1a1a" },
  { match: /bio|grün|organic/i, icon: "mdi:flower", bg: "#3d9142", fg: "#ffffff" },
  { match: /christbaum|baum/i, icon: "mdi:pine-tree", bg: "#2e7d32", fg: "#ffffff" },
];
const FALLBACK = { icon: "mdi:dump-truck", bg: "#7e57c2", fg: "#ffffff" };

function typeOf(summary) {
  return TYPES.find((t) => t.match.test(summary || "")) || FALLBACK;
}
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function dayDiff(a, b) { return Math.round((startOfDay(a) - startOfDay(b)) / 86400000); }
function relLabel(date, now) {
  const diff = dayDiff(date, now);
  if (diff === 0) return "heute";
  if (diff === 1) return "morgen";
  return `in ${diff} Tagen`;
}
function fmtDate(date) {
  return date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}
function fmtWeekday(date) {
  return date.toLocaleDateString("de-DE", { weekday: "long" });
}
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

class MuellkarteCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._events = null;
    this._error = null;
    this._open = false;
    this._fetchedAt = 0;
  }
  setConfig(config) {
    // Nie werfen: ein Wurf hier zeigt in HA nur "Konfigurationsfehler".
    this._config = { count: 7, days: 180, drop_today_after: "11:00", ...(config || {}) };
    if (!this._config.entity) this._error = "Kalender fehlt (entity)";
    this._render();
  }
  connectedCallback() { this._render(); if (this._hass) this._fetch(); }
  set hass(hass) {
    this._hass = hass;
    if (Date.now() - this._fetchedAt > 30 * 60 * 1000) this._fetch();
  }
  getCardSize() { return 1; }
  getGridOptions() { return { columns: 6, rows: 1, min_columns: 3, min_rows: 1 }; }
  static getStubConfig() { return { entity: "calendar.apps_by_abfall_5" }; }

  async _fetch() {
    if (!this._hass || !this._config) return;
    this._fetchedAt = Date.now();
    const now = new Date();
    const end = new Date(now.getTime() + this._config.days * 86400000);
    try {
      const raw = await this._hass.callApi(
        "GET",
        `calendars/${this._config.entity}?start=${encodeURIComponent(startOfDay(now).toISOString())}&end=${encodeURIComponent(end.toISOString())}`
      );
      const [dh, dm] = String(this._config.drop_today_after).split(":").map(Number);
      this._events = (raw || [])
        .map((e) => ({ summary: e.summary || "Abholung", start: new Date(e.start), end: new Date(e.end) }))
        .filter((e) => !isNaN(e.start) && e.end > now)
        .filter((e) => !(dayDiff(e.start, now) === 0 && (now.getHours() > dh || (now.getHours() === dh && now.getMinutes() >= dm))))
        .sort((a, b) => a.start - b.start);
      this._error = null;
    } catch (err) {
      this._error = "Kalender nicht lesbar";
      this._events = [];
    }
    this._render();
  }

  _front() {
    if (this._error) return { bg: "#b3261e", fg: "#fff", icon: "mdi:alert", title: this._error, sub: "Antippen für Details" };
    if (!this._events) return { bg: "var(--ha-card-background)", fg: "var(--primary-text-color)", icon: "mdi:trash-can-outline", title: "Müllabfuhr …", sub: "lädt" };
    if (!this._events.length) return { bg: "var(--ha-card-background)", fg: "var(--primary-text-color)", icon: "mdi:trash-can-outline", title: "Keine Abholung", sub: "keine Termine gefunden" };
    const now = new Date();
    const first = this._events[0];
    const sameDay = this._events.filter((e) => dayDiff(e.start, first.start) === 0);
    const t = typeOf(first.summary);
    if (sameDay.length > 1) {
      const t2 = typeOf(sameDay[1].summary);
      return {
        bg: `linear-gradient(135deg, ${t.bg} 0%, ${t.bg} 50%, ${t2.bg} 50%, ${t2.bg} 100%)`,
        fg: t.fg, icon: t.icon, title: first.summary,
        sub: `${sameDay[1].summary.replace(" (verlegt)", "")} · ${relLabel(first.start, now)} · ${fmtDate(first.start)}`,
        diagonal: true,
      };
    }
    return {
      bg: t.bg, fg: t.fg, icon: t.icon, title: first.summary,
      sub: `${relLabel(first.start, now)} · ${fmtDate(first.start)}`,
    };
  }

  _render() {
    if (!this._config) return;
    const f = this._front();
    const now = new Date();
    const rows = (this._events || []).slice(0, this._config.count).map((e) => {
      const t = typeOf(e.summary);
      return `<div class="row">
        <span class="chip" style="background:${t.bg};color:${t.fg}"><ha-icon icon="${t.icon}"></ha-icon></span>
        <span class="grow"><span class="name">${esc(e.summary)}</span>
        <span class="date">${fmtWeekday(e.start)}, ${fmtDate(e.start)}</span></span>
        <span class="rel">${relLabel(e.start, now)}</span></div>`;
    }).join("");
    this.shadowRoot.innerHTML = `
    <style>
      :host{display:block}
      .card{height:56px;border-radius:var(--ha-card-border-radius,12px);background:${f.bg};color:${f.fg};
        display:flex;align-items:center;gap:12px;padding:0 14px;cursor:pointer;box-sizing:border-box;
        box-shadow:var(--ha-card-box-shadow);overflow:hidden;-webkit-tap-highlight-color:transparent}
      .card ha-icon{--mdc-icon-size:26px;flex:none}
      .txt{min-width:0}
      .title{font-size:16px;font-weight:600;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .sub{font-size:13px;opacity:.85;line-height:1.15;white-space:nowrap}
      .txt{flex:1}
      .diag .sub{text-align:right}
      .backdrop{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9998;display:${this._open ? "block" : "none"}}
      .popup{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9999;
        width:min(92vw,430px);max-height:86vh;overflow:auto;border-radius:18px;padding:18px;box-sizing:border-box;
        background:var(--ha-card-background,#1c1c1e);color:var(--primary-text-color,#fff);
        display:${this._open ? "block" : "none"};box-shadow:0 18px 50px rgba(0,0,0,.5)}
      .head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
      .head h2{margin:0;font-size:20px}
      .close{border:0;background:transparent;color:inherit;font-size:26px;cursor:pointer;line-height:1;padding:4px 8px}
      .row{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid rgba(127,127,127,.25)}
      .chip{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;flex:none}
      .chip ha-icon{--mdc-icon-size:24px}
      .grow{flex:1;min-width:0;display:flex;flex-direction:column}
      .name{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .date{font-size:13px;opacity:.75}
      .rel{font-size:13px;opacity:.85;flex:none}
      .empty{opacity:.75;padding:12px 0}
    </style>
    <div class="card${f.diagonal ? " diag" : ""}" role="button" aria-label="Müllabfuhr, nächste Termine anzeigen">
      <ha-icon icon="${f.icon}"></ha-icon>
      <div class="txt"><div class="title">${esc(f.title)}</div><div class="sub">${esc(f.sub)}</div></div>
    </div>
    <div class="backdrop"></div>
    <div class="popup" role="dialog" aria-label="Müllabfuhr">
      <div class="head"><h2>Müllabfuhr</h2><button class="close" aria-label="Schließen">×</button></div>
      ${rows || '<div class="empty">Keine Termine gefunden.</div>'}
    </div>`;
    this.shadowRoot.querySelector(".card").addEventListener("click", () => { this._open = true; this._fetch(); this._render(); });
    this.shadowRoot.querySelector(".backdrop").addEventListener("click", () => { this._open = false; this._render(); });
    this.shadowRoot.querySelector(".close").addEventListener("click", () => { this._open = false; this._render(); });
  }
}

if (!customElements.get("muellkarte-card")) {
  customElements.define("muellkarte-card", MuellkarteCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: "muellkarte-card", name: "Müllkarte", description: "Nächste Abholung vorne, Klick zeigt die nächsten 7 Termine.", preview: false });
}
console.info(`%c MÜLLKARTE %c ${VERSION} `, "background:#f5c518;color:#1a1a1a;font-weight:bold", "");
