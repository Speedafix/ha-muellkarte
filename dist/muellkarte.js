// Müllkarte – eigene Lovelace-Karte für Christians Abfall-Kalender.
// Vorne: nächste Abholung in einer Zeile (56 px wie die alte Trash-Card).
// Klick: eigenes Popup mit den nächsten 7 Terminen.
//
// Wichtig zur Kalender-API: GET calendars/<entity> liefert start/end als
// Objekte – ganztägig {date: "2026-12-28"}, mit Uhrzeit
// {dateTime: "2026-12-28T07:00:00+01:00"}. Nur calendar.get_events
// liefert Strings. Beides wird hier geparst (Bugfix 0.1.2: vorher wurde
// new Date(objekt) ungültig und jeder Termin weggefiltert).
const VERSION = "0.1.3";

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

// Kalender-Zeit in allen Formen parsen, die HA liefert:
//   {date: "2026-12-28"}            ganztägig (REST-API)
//   {dateTime: "2026-12-28T07:00…"} mit Uhrzeit (REST-API)
//   "2026-12-28" / ISO-String       (calendar.get_events)
// Datum ohne Uhrzeit immer als lokale Mitternacht lesen, nicht UTC.
function parseCalTime(value) {
  if (!value) return null;
  if (typeof value === "object") {
    if (value.dateTime) return parseCalTime(value.dateTime);
    if (value.date_time) return parseCalTime(value.date_time);
    if (value.date) return parseCalTime(value.date);
    return null;
  }
  const s = String(value).trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  const d = new Date(s);
  return isNaN(d) ? null : d;
}

function normalizeEvent(raw) {
  const start = parseCalTime(raw && (raw.start ?? raw.start_date_time ?? raw.start_date));
  if (!start) return null;
  let end = parseCalTime(raw.end ?? raw.end_date_time ?? raw.end_date);
  // Ganztägig ist das Ende exklusiv (Tag danach). Fehlt es oder liegt es
  // nicht nach dem Start, gilt der Termin bis zum nächsten Tag.
  if (!end || end <= start) end = new Date(start.getTime() + 86400000);
  return { summary: (raw && raw.summary) || "Abholung", start, end };
}

class MuellkarteCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._events = null;
    this._error = null;
    this._open = false;
    this._fetchedAt = 0;
    this._fetching = null;
    this._overlay = null;
    this._onKeydown = (ev) => { if (ev.key === "Escape") this._close(); };
  }
  setConfig(config) {
    // Nie werfen: ein Wurf hier zeigt in HA nur "Konfigurationsfehler".
    this._config = { count: 7, days: 180, drop_today_after: "11:00", ...(config || {}) };
    if (!this._config.entity) this._error = "Kalender fehlt (entity)";
    this._render();
  }
  connectedCallback() { this._render(); if (this._hass) this._fetch(); }
  disconnectedCallback() { this._close(); }
  set hass(hass) {
    this._hass = hass;
    if (Date.now() - this._fetchedAt > 30 * 60 * 1000) this._fetch();
  }
  getCardSize() { return 1; }
  getGridOptions() { return { columns: 6, rows: 1, min_columns: 3, min_rows: 1 }; }
  static getStubConfig(hass) {
    const entity = Object.keys(hass?.states || {}).find((id) => id.startsWith("calendar."));
    return { entity: entity || "calendar.abfall" };
  }

  async _fetch(force = false) {
    if (!this._hass || !this._config || !this._config.entity) return;
    if (this._fetching) return this._fetching;
    if (!force && Date.now() - this._fetchedAt < 60 * 1000) return;
    this._fetchedAt = Date.now();
    const now = new Date();
    const end = new Date(now.getTime() + this._config.days * 86400000);
    this._fetching = (async () => {
      try {
        const raw = await this._hass.callApi(
          "GET",
          `calendars/${this._config.entity}?start=${encodeURIComponent(startOfDay(now).toISOString())}&end=${encodeURIComponent(end.toISOString())}`
        );
        const [dh, dm] = String(this._config.drop_today_after).split(":").map(Number);
        const dropToday = now.getHours() > dh || (now.getHours() === dh && now.getMinutes() >= dm);
        this._events = (Array.isArray(raw) ? raw : [])
          .map(normalizeEvent)
          .filter(Boolean)
          .filter((e) => e.end > now)
          .filter((e) => !(dropToday && dayDiff(e.start, now) === 0))
          .sort((a, b) => a.start - b.start);
        this._error = null;
      } catch (err) {
        this._error = "Kalender nicht lesbar";
        this._events = [];
      } finally {
        this._fetching = null;
      }
      this._render();
    })();
    return this._fetching;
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

  _openPopup() {
    this._open = true;
    this._render();
    this._fetch(true);
  }
  _close() {
    this._open = false;
    if (this._overlay) { this._overlay.remove(); this._overlay = null; }
    document.removeEventListener("keydown", this._onKeydown);
  }

  // Popup als Portal direkt an document.body: position:fixed innerhalb der
  // Karte kann durch transform/overflow der Dashboard-Umgebung verschoben
  // oder abgeschnitten werden, dann sieht der Klick nach "nichts" aus.
  _renderOverlay() {
    const now = new Date();
    const rows = (this._events || []).slice(0, this._config.count).map((e) => {
      const t = typeOf(e.summary);
      return `<div class="mk-row">
        <span class="mk-chip" style="background:${t.bg};color:${t.fg}"><ha-icon icon="${t.icon}"></ha-icon></span>
        <span class="mk-grow"><span class="mk-name">${esc(e.summary)}</span>
        <span class="mk-date">${fmtWeekday(e.start)}, ${fmtDate(e.start)}</span></span>
        <span class="mk-rel">${relLabel(e.start, now)}</span></div>`;
    }).join("");
    if (!this._overlay) {
      this._overlay = document.createElement("div");
      document.body.appendChild(this._overlay);
      document.addEventListener("keydown", this._onKeydown);
    }
    this._overlay.innerHTML = `
    <style>
      .mk-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9998}
      .mk-popup{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9999;
        width:min(92vw,430px);max-height:86vh;overflow:auto;border-radius:18px;padding:18px;box-sizing:border-box;
        background:var(--ha-card-background,#1c1c1e);color:var(--primary-text-color,#fff);
        box-shadow:0 18px 50px rgba(0,0,0,.5);font-family:var(--paper-font-body1_-_font-family,Roboto,sans-serif)}
      .mk-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
      .mk-head h2{margin:0;font-size:20px}
      .mk-close{border:0;background:transparent;color:inherit;font-size:26px;cursor:pointer;line-height:1;padding:4px 8px}
      .mk-row{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid rgba(127,127,127,.25)}
      .mk-chip{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;flex:none}
      .mk-chip ha-icon{--mdc-icon-size:24px}
      .mk-grow{flex:1;min-width:0;display:flex;flex-direction:column}
      .mk-name{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .mk-date{font-size:13px;opacity:.75}
      .mk-rel{font-size:13px;opacity:.85;flex:none}
      .mk-empty{opacity:.75;padding:12px 0}
    </style>
    <div class="mk-backdrop"></div>
    <div class="mk-popup" role="dialog" aria-label="Müllabfuhr">
      <div class="mk-head"><h2>Müllabfuhr</h2><button class="mk-close" aria-label="Schließen">×</button></div>
      ${rows || '<div class="mk-empty">Keine Termine gefunden.</div>'}
    </div>`;
    this._overlay.querySelector(".mk-backdrop").addEventListener("click", () => this._close());
    this._overlay.querySelector(".mk-close").addEventListener("click", () => this._close());
  }

  _render() {
    if (!this._config) return;
    const f = this._front();
    this.shadowRoot.innerHTML = `
    <style>
      :host{display:block}
      .card{height:56px;border-radius:var(--ha-card-border-radius,12px);background:${f.bg};color:${f.fg};
        display:flex;align-items:center;gap:12px;padding:0 14px;cursor:pointer;box-sizing:border-box;
        box-shadow:var(--ha-card-box-shadow);overflow:hidden;-webkit-tap-highlight-color:transparent}
      .card ha-icon{--mdc-icon-size:26px;flex:none}
      .txt{flex:1;min-width:0}
      .title{font-size:16px;font-weight:600;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .sub{font-size:13px;opacity:.85;line-height:1.15;white-space:nowrap}
      .diag .sub{text-align:right}
    </style>
    <div class="card${f.diagonal ? " diag" : ""}" role="button" aria-label="Müllabfuhr, nächste Termine anzeigen">
      <ha-icon icon="${f.icon}"></ha-icon>
      <div class="txt"><div class="title">${esc(f.title)}</div><div class="sub">${esc(f.sub)}</div></div>
    </div>`;
    this.shadowRoot.querySelector(".card").addEventListener("click", () => this._openPopup());
    if (this._open) this._renderOverlay();
  }
}

if (!customElements.get("muellkarte-card")) {
  customElements.define("muellkarte-card", MuellkarteCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: "muellkarte-card", name: "Müllkarte", description: "Nächste Abholung vorne, Klick zeigt die nächsten 7 Termine.", preview: false });
}
console.info(`%c MÜLLKARTE %c ${VERSION} `, "background:#f5c518;color:#1a1a1a;font-weight:bold", "");
