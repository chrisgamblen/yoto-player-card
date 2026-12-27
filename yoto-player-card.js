/*
 * Yoto Player Card: a Home Assistant card for one Yoto player.
 *
 * <yoto-player-card>    cover, what's playing, play/pause, stop, library and sleep timer
 * <yoto-library-panel>  the card library (cover grid, search, chapters); the player opens it
 *                       in place, or a host card can show it somewhere else (see README, "Embedding")
 */
const YP_VERSION = "0.6.2";
const YP_LIB_TTL = 600000;    // reuse a fetched library for 10 minutes
const YP_START_WAIT = 20000;  // how long "Starting…" stays up if the player never answers
const YP_GLIDE = { duration: 200, easing: "cubic-bezier(.2,.7,.3,1)" }; // every change of size
const YP_PICK_WAIT = 2500; // how long a sleep timer choice shows before it counts
const YP_LIB = new Map();     // library per player, shared by every card on the page
const YP_PENDING = new Map(); // player -> the card just chosen, until the player reports it

const ypIcon = (d, box = 24) => `<svg viewBox="0 0 ${box} ${box}" aria-hidden="true">${d}</svg>`;
const YP_LINE = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
const YP_IC = {
  play: ypIcon('<path d="M3.5 2l8 5-8 5z" fill="currentColor"/>', 14),
  pause: ypIcon('<rect x="3" y="2" width="3" height="10" rx="1" fill="currentColor"/><rect x="8" y="2" width="3" height="10" rx="1" fill="currentColor"/>', 14),
  stop: ypIcon('<rect x="2.5" y="2.5" width="9" height="9" rx="2" fill="currentColor"/>', 14),
  library: ypIcon(`<g ${YP_LINE}><rect x="4" y="4" width="5" height="16" rx="1.2"/><rect x="9" y="4" width="5" height="16" rx="1.2"/><path d="M16.6 5.2l3.4 14.4"/></g>`),
  history: ypIcon(`<g ${YP_LINE.replace("1.8", "1.5")}><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4v4h4"/><path d="M12 7.5V12l3 2"/></g>`),
  back: ypIcon(`<path d="M15 5l-7 7 7 7" ${YP_LINE}/>`),
  search: ypIcon(`<g ${YP_LINE}><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></g>`),
  timer: ypIcon('<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="8" cy="9" r="5.5"/><path d="M6.5 1.8h3"/><path class="hand" d="M8 9V6.2"/></g>', 16),
};

const ypClock = (s) => `${Math.floor(s / 60)}`.padStart(2, "0") + ":" + `${s % 60}`.padStart(2, "0");
const ypDur = (ms) => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`; };
const ypCap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const ypText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const ypSame = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const ypFire = (el, type, detail, cancelable = false) => el.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true, cancelable }));
const ypEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// a cover, or the library glyph when there is none or it won't load
function ypCover(box, url) {
  if (box._url === (url || "")) return;
  box._url = url || "";
  const glyph = () => { box.innerHTML = YP_IC.library; box.classList.add("none"); };
  if (!url) return glyph();
  const img = ypEl("img");
  img.alt = ""; img.loading = "lazy"; img.decoding = "async";
  img.addEventListener("error", () => { if (img.parentNode === box) glyph(); });
  // artwork that isn't card-shaped (a square podcast cover) is shown whole
  img.addEventListener("load", () => box.classList.toggle("odd", img.naturalWidth / img.naturalHeight > 0.8));
  img.src = url;
  box.classList.remove("none", "odd");
  box.replaceChildren(img);
}

const YP_BASE_CSS = `
  :host{display:block;color:var(--primary-text-color);font-size:14px;line-height:1.4;-webkit-tap-highlight-color:transparent;
    --yp-line:var(--divider-color,#ffffff22);--yp-muted:var(--secondary-text-color);
    --yp-fill:color-mix(in srgb,var(--primary-text-color) 5%,transparent)}
  [hidden]{display:none!important}
  button{font:inherit;color:inherit;margin:0;cursor:pointer;touch-action:manipulation}
  button:focus-visible,input:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
  button:disabled{opacity:.4;cursor:default}
  svg{display:block}
  .btn{display:flex;align-items:center;justify-content:center;gap:8px;position:relative;box-sizing:border-box;height:34px;min-width:34px;padding:0;flex:none;border-radius:10px;border:1px solid var(--yp-line);background:var(--yp-fill);font-size:12px}
  /* easier to hit than it looks: 44px tall, and up to the middle of the gap at each side */
  .btn::after{content:"";position:absolute;inset:-6px -5px}
  .btn svg{width:15px;height:15px;flex:none}
  .btn.wide{padding:0 12px}
  .btn.on{border-color:color-mix(in srgb,var(--primary-color) 55%,transparent);background:color-mix(in srgb,var(--primary-color) 12%,transparent)}
  /* lights up when Home Assistant takes a command, red when it refuses */
  .btn::before{content:"";position:absolute;inset:-1px;box-sizing:border-box;border-radius:inherit;border:1px solid color-mix(in srgb,var(--c) 55%,transparent);background:color-mix(in srgb,var(--c) 12%,transparent);opacity:0;pointer-events:none;transition:opacity .4s;--c:var(--primary-color)}
  .btn.lit::before,.btn.no::before{opacity:1;transition-duration:.08s}.btn.no::before{--c:var(--error-color,#db4437)}
  .cover{aspect-ratio:54/85.6; /* a Yoto card, in mm */
    overflow:hidden;background:color-mix(in srgb,var(--primary-text-color) 6%,transparent);color:var(--yp-muted)}
  .cover img{display:block;width:100%;height:100%;object-fit:cover}
  .cover.none{display:grid;place-items:center}.cover.none svg{width:42%;max-width:32px}
`;

function ypCur(el, on) {
  el.classList.toggle("cur", on);
  if (on) el.setAttribute("aria-current", "true"); else el.removeAttribute("aria-current");
}

/* ---------- library ---------- */

class YotoLibraryPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).innerHTML = `<style>${YP_BASE_CSS}
      .hd{display:flex;align-items:center;gap:10px;margin-bottom:12px}
      .hd b{flex:1;min-width:0;font-size:17px;font-weight:600;line-height:1.25;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
      .bk{border-radius:50%}.bk svg{width:20px;height:20px}
      .find{display:flex;align-items:center;gap:8px;box-sizing:border-box;height:42px;padding:0 12px;margin-bottom:12px;border-radius:10px;border:1px solid var(--yp-line);background:var(--yp-fill);color:var(--yp-muted)}
      .find:focus-within{border-color:var(--primary-color)}
      .find svg{width:18px;height:18px;flex:none}
      .find input{flex:1;min-width:0;height:100%;padding:0;border:0;outline:0;background:none;color:var(--primary-text-color);font:inherit;font-size:16px;-webkit-appearance:none;appearance:none}
      .find input::placeholder{color:var(--yp-muted);opacity:1}
      :host([scroll]) .body{max-height:min(64vh,520px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;margin-right:-6px;padding-right:6px}
      .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:14px 10px}
      .tile{display:flex;flex-direction:column;justify-content:flex-start;align-items:stretch;min-width:0;padding:0;border:0;background:none;text-align:left}
      .cover.odd img{object-fit:contain}
      .tile .cover{box-sizing:border-box;width:100%;border-radius:8px;border:1px solid var(--yp-line)}
      .tile span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;margin-top:6px;font-size:12px;line-height:1.3}
      .tile small{display:block;font-size:11px;color:var(--yp-muted)}
      .tile.cur .cover{border:2px solid color-mix(in srgb,var(--primary-color) 55%,transparent)}
      .hero{display:flex;align-items:center;gap:14px;margin-bottom:12px}
      .hero .cover{width:96px;flex:none;border-radius:8px}
      .hero div:last-child{min-width:0}
      .hero small{display:block;margin-bottom:8px;font-size:13px;color:var(--yp-muted)}
      .ch{display:flex;align-items:center;gap:12px;box-sizing:border-box;width:100%;min-height:44px;padding:8px;border:0;border-top:1px solid var(--yp-line);background:none;text-align:left}
      .ch i{flex:none;min-width:20px;font-style:normal;text-align:right;color:var(--yp-muted);font-variant-numeric:tabular-nums}
      .ch span{min-width:0;overflow-wrap:anywhere}
      .ch.cur{background:color-mix(in srgb,var(--primary-color) 12%,transparent)}.ch.cur i{color:inherit}
      .msg{padding:20px 4px;text-align:center;color:var(--yp-muted)}.msg .btn{margin:12px auto 0;color:var(--primary-text-color)}
    </style>
    <div class="hd"><button class="btn bk" aria-label="Back">${YP_IC.back}</button><b></b></div>
    <label class="find">${YP_IC.search}<input type="text" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="Search cards" aria-label="Search cards"></label>
    <div class="body"></div>`;
    const $ = (s) => this.shadowRoot.querySelector(s);
    this._el = { title: $(".hd b"), find: $(".find"), input: $("input"), body: $(".body") };
    $(".bk").addEventListener("click", () => { if (!this.back()) ypFire(this, "yoto-library-close", { entity: this._entity }); });
    this._el.input.addEventListener("input", () => this._filter());
    this._el.input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") e.target.blur(); });
    this._path = [];  // open levels below the library: a group, a card
  }
  set entity(v) { if (v === this._entity) return; this._entity = v; this._path = []; this._start(); }
  get entity() { return this._entity; }
  set hass(h) {
    const first = !this._hass, was = this._hass?.states[this._entity];
    this._hass = h;
    if (first) this._start(); else if (was !== h.states[this._entity]) this._mark();
  }
  get hass() { return this._hass; }

  // one level up; false when already at the top, so the host should close the panel
  back() {
    if (!this._path.length) return false;
    this._path.pop();
    this._show();
    return true;
  }

  _start() { if (this._hass && this._entity) this._show(); }

  _browse(node) {
    return this._hass.callWS({ type: "media_player/browse_media", entity_id: this._entity,
      ...(node ? { media_content_id: node.media_content_id, media_content_type: node.media_content_type } : {}) });
  }

  async _show() {
    const node = this._path[this._path.length - 1], run = (this._run = (this._run || 0) + 1), entity = this._entity;
    const isCard = !!node && /^yoto:\/\/card\//.test(node.media_content_id);
    ypText(this._el.title, node ? node.title : "Yoto library");
    this._el.find.hidden = !!node;
    this._tiles = null;
    this._chapters = null;
    const cached = node ? null : YP_LIB.get(entity);
    clearTimeout(this._slow);
    if (cached) this._grid(cached.items);
    else {
      // what's already known goes up at once; "Loading…" only if the rest is slow
      if (isCard) this._card(node); else this._el.body.replaceChildren();
      this._slow = setTimeout(() => { if (run === this._run) this._el.body.append(ypEl("div", "msg", "Loading…")); }, 500);
    }
    if (cached && Date.now() - cached.at < YP_LIB_TTL) return;
    let res;
    try { res = await this._browse(node); } catch (e) {
      if (run === this._run) clearTimeout(this._slow);
      if (run === this._run && !cached) this._message(e?.message || "The library didn't load.", () => this._show());
      return;
    }
    const items = res.children || [];
    if (!node) {
      items.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true }));
      YP_LIB.set(entity, { at: Date.now(), items });
    }
    if (run !== this._run) return;
    clearTimeout(this._slow);
    // a refresh that brings the same cards leaves the grid (and the scroll position) alone
    if (cached && JSON.stringify(cached.items) === JSON.stringify(items)) return;
    if (isCard) this._card(node, items); else this._grid(items);
  }

  _message(text, retry) {
    const m = ypEl("div", "msg", text);
    if (retry) { const b = ypEl("button", "btn wide", "Try again"); b.addEventListener("click", retry); m.append(b); }
    this._el.body.replaceChildren(m);
  }

  _grid(items) {
    if (!items.length) return this._message("No cards here yet.");
    const grid = ypEl("div", "grid");
    this._tiles = items.map((it) => {
      const group = !it.can_play, b = ypEl("button", "tile"), c = ypEl("div", "cover");
      ypCover(c, it.thumbnail);
      b.append(c, ypEl("span", "", it.title));
      if (group) b.append(ypEl("small", "", "Group"));
      b.addEventListener("click", () => { if (!this._path.length) this._scrollY = this._el.body.scrollTop; this._path.push(it); this._show(); });
      grid.append(b);
      return { it, el: b };
    });
    this._none = ypEl("div", "msg", "No cards match."); this._none.hidden = true;
    this._el.body.replaceChildren(grid, this._none);
    this._filter();
    this._mark();
    this._el.body.scrollTop = this._path.length ? 0 : this._scrollY || 0;
  }

  _filter() {
    if (!this._tiles) return;
    const q = this._path.length ? "" : this._el.input.value.trim().toLowerCase();
    let n = 0;
    for (const { it, el } of this._tiles) { const hit = !q || it.title.toLowerCase().includes(q); el.hidden = !hit; n += hit; }
    this._none.hidden = n > 0;
  }

  // without `items`, the card's cover and buttons while its chapters load
  _card(card, items) {
    const waiting = !items;
    items = items || [];
    // a card with one chapter lists its tracks instead (yoto://card/<id>/<chapter>/<track>)
    const tracks = items[0] && items[0].media_content_id.split("/").length > 5, n = items.length;
    const hero = ypEl("div", "hero"), cover = ypEl("div", "cover"), side = ypEl("div");
    ypCover(cover, card.thumbnail);
    if (n || waiting) side.append(ypEl("small", "", waiting ? "\u00a0" : `${n} ${tracks ? "track" : "chapter"}${n === 1 ? "" : "s"}`));
    const play = ypEl("button", "btn wide on");
    play.innerHTML = `${YP_IC.play}<span>Play from the start</span>`;
    // the card's own id picks up where the player left off, so starting over means asking for the first chapter
    if (!waiting) play.addEventListener("click", () => this._play(card, items[0] || card));
    side.append(play);
    hero.append(cover, side);
    this._chapters = items.map((it, i) => {
      const b = ypEl("button", "ch");
      b.append(ypEl("i", "", String(i + 1)), ypEl("span", "", it.title));
      b.addEventListener("click", () => this._play(card, it));
      return { it, el: b };
    });
    this._el.body.replaceChildren(hero, ...this._chapters.map((c) => c.el));
    this._el.body.scrollTop = 0;
    this._mark();
  }

  // highlight what's on: the player only reports titles, so match on those
  _mark() {
    const st = this._hass?.states[this._entity], a = /^(playing|paused)$/.test(st?.state) ? st.attributes : {};
    const card = this._path[this._path.length - 1];
    this._tiles?.forEach(({ it, el }) => ypCur(el, ypSame(it.title, a.media_album_name)));
    let found = false;
    this._chapters?.forEach(({ it, el }) => {
      const on = !found && ypSame(card?.title, a.media_album_name) && ypSame(it.title, a.media_title);
      found = found || on;
      ypCur(el, on);
    });
  }

  _play(card, item) {
    const entity = this._entity, p = { title: card.title, thumb: card.thumbnail, at: Date.now(), was: this._hass.states[entity] };
    const tell = (refused) => window.dispatchEvent(new CustomEvent("yoto-pending", { detail: { entity, refused } }));
    YP_PENDING.set(entity, p);
    tell();
    // Home Assistant shows its own message when the call fails
    this._hass.callService("media_player", "play_media", { entity_id: entity, media_content_id: item.media_content_id, media_content_type: item.media_content_type })
      .catch(() => { if (YP_PENDING.get(entity) === p) { YP_PENDING.delete(entity); tell(true); } });
    this._path = [];
    ypFire(this, "yoto-library-close", { entity });
  }
}

/* ---------- player ---------- */

class YotoPlayerCard extends HTMLElement {
  static getStubConfig(hass) {
    const id = Object.keys(hass.states).find((e) => e.startsWith("media_player.") && /yoto/i.test(e));
    return { entity: id || "media_player.yoto" };
  }
  static getConfigForm() {
    return { schema: [
      { name: "entity", required: true, selector: { entity: { domain: "media_player" } } },
      { name: "name", selector: { text: {} } },
      { name: "sleep_timer", selector: { entity: { domain: "timer" } } },
    ] };
  }
  getCardSize() { return this._loaded === false ? 1 : 3; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }

  setConfig(c) {
    if (!c || !/^media_player\./.test(c.entity || "")) throw new Error("Set `entity` to your Yoto's media_player");
    const m = c.sleep_minutes;
    if (m != null && !(Array.isArray(m) && m.length && m.every((x) => Number.isInteger(x) && x > 0))) throw new Error("`sleep_minutes` must be a list of whole minutes, such as [10, 20, 30]");
    this._cfg = c;
    if (!this.shadowRoot) this._build();
    this._closeLibrary();
    this._toggleToday(false);
    this._seen = this._hist = null;
    this._update();
  }

  set hass(h) {
    this._hass = h;
    if (this._panel) this._panel.hass = h;
    this._update();
  }

  connectedCallback() {
    this._onPending = (e) => {
      if (e.detail.entity !== this._cfg?.entity) return;
      this._update(true);
      if (e.detail.refused) this._flash(this._el.lib.hidden ? this._el.choose : this._el.lib, "no", 1600);
    };
    this._onVisible = () => { if (document.hidden) this._leaveSleep(); this._tick(); };
    window.addEventListener("yoto-pending", this._onPending);
    document.addEventListener("visibilitychange", this._onVisible);
    this._ro = new ResizeObserver(() => this._marquees());
    if (this.shadowRoot) this._ro.observe(this._el.text);
    if (this.shadowRoot && !this._el.today.hidden) this._toggleToday(true);
    this._update(true);
  }
  disconnectedCallback() {
    window.removeEventListener("yoto-pending", this._onPending);
    document.removeEventListener("visibilitychange", this._onVisible);
    this._ro.disconnect();
    clearTimeout(this._timer);
    clearTimeout(this._giveUp);
    clearInterval(this._dayTimer);
    this._hist = null; // changes are missed while off the page
    setTimeout(() => { if (!this.isConnected) this._leaveSleep(); }); // a host may only be moving the card
  }

  _build() {
    this.attachShadow({ mode: "open" }).innerHTML = `<style>${YP_BASE_CSS}
      ha-card{display:block;box-sizing:border-box;padding:12px 14px;overflow:hidden}
      :host([embedded]) ha-card{border:1px solid var(--yp-line);border-radius:12px;box-shadow:none;background:color-mix(in srgb,var(--primary-text-color) 4%,transparent)}
      .player{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
      .top{display:flex;align-items:center;gap:12px;min-height:76px}
      .top .cover{width:48px;flex:none;border-radius:6px}.top .cover.odd{width:60px;aspect-ratio:1}
      .text{flex:1;min-width:0}
      .text b{display:block;font-size:var(--card-primary-font-size,14px);line-height:var(--card-primary-line-height,20px);font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .l1{font-size:var(--card-primary-font-size,14px);line-height:var(--card-primary-line-height,20px)}
      .l2{font-size:var(--card-secondary-font-size,12px);line-height:var(--card-secondary-line-height,18px);color:var(--yp-muted)}.l2 em{font-style:normal;color:var(--warning-color,#ffa600)}
      .mq{min-width:0;overflow:hidden;white-space:nowrap}.mq>span{display:inline-block}
      .mq.scroll{-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 16px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 16px),transparent)}.mq.scroll>span{animation:yp-mq var(--t) ease-in-out infinite}
      @keyframes yp-mq{0%,20%{transform:none}50%,70%{transform:translateX(var(--d))}100%{transform:none}}
      .player .hist{align-self:flex-start;width:40px;height:40px;border:0;background:none;color:var(--yp-muted);margin:-5px -6px 0 0}.player .hist svg{width:20px;height:20px}.player .hist.on{color:var(--primary-color);background:none}
      .bar{height:2px;border-radius:1px;overflow:hidden;background:color-mix(in srgb,var(--primary-text-color) 10%,transparent)}
      .bar i{display:block;height:100%;border-radius:1px;background:var(--primary-color);transform-origin:0 50%;transform:scaleX(0)}
      .today{margin:12px -14px -12px;padding:10px 14px 12px;border-top:1px solid var(--yp-line);font-size:12px;color:var(--yp-muted)}
      .sum{display:flex;gap:12px}.sum b{flex:1;font-weight:400}
      .sum span::before{content:"";display:inline-block;width:6px;height:6px;margin-right:6px;border-radius:50%;vertical-align:middle;background:var(--c)}
      .playing{--c:var(--primary-color)}.paused{--c:color-mix(in srgb,var(--warning-color,#ffa600) 75%,transparent)}
      .day{position:relative;height:6px;margin:8px 0 5px;border-radius:3px;overflow:hidden;background:color-mix(in srgb,var(--primary-text-color) 10%,transparent)}
      .day i{position:absolute;top:0;bottom:0;min-width:1px;background:var(--c)}
      .hrs{position:relative;height:14px;font-size:10px;line-height:14px;font-variant-numeric:tabular-nums}
      .hrs span{position:absolute;transform:translateX(-50%)}.hrs span:first-child{transform:none}.hrs span:last-child{left:auto;right:0;transform:none}
      .ctl{display:flex;gap:8px}.gap{flex:1}
      /* nothing on: one row, name, button, history. The history button sits where it does in the full player */
      ha-card.slim:not(.browsing){padding:8px 10px}
      .slim .player{display:flex;align-items:center;gap:8px}.slim .top{display:contents}.slim .top .cover{display:none}
      .slim .text{flex:1 1 0}.slim .ctl{order:1}
      .slim .player .hist{order:2;align-self:center;margin:-1px -2px -1px -4px}
      .slim .today{margin:8px -10px -8px;padding-left:10px;padding-right:10px}
      .browsing .today{display:none}
      .choose.short span{display:none}.choose.short{padding:0;width:34px}.gliding{overflow:hidden;white-space:nowrap}
      .ctl .sleep{min-width:102px}.sleep span{font-variant-numeric:tabular-nums}
      .sleep.run{color:var(--warning-color,#ffa600);border-color:color-mix(in srgb,var(--warning-color,#ffa600) 55%,transparent);background:color-mix(in srgb,var(--warning-color,#ffa600) 12%,transparent)}
      .hand{transform-origin:8px 9px;transform-box:view-box}
      /* fills while a choice waits to start, drains while "Cancel?" is on offer */
      .line{position:absolute;inset:0;overflow:hidden;border-radius:9px}
      .wait{position:absolute;left:0;right:0;bottom:0;height:2px;background:var(--warning-color,#ffa600);transform-origin:0 50%;transform:scaleX(0)}
      @media (prefers-reduced-motion:reduce){.mq.scroll>span{animation:none}.mq>span{display:block;overflow:hidden;text-overflow:ellipsis}}
    </style>
    <ha-card>
      <div class="player">
        <div class="top">
          <div class="cover"></div>
          <div class="text"><b></b><div class="l1 mq"><span></span></div><div class="l2 mq"><span><em hidden>Paused</em><span></span></span></div></div>
          <button class="btn hist" aria-label="Today's listening" aria-expanded="false">${YP_IC.history}</button>
        </div>
        <div class="bar"><i></i></div>
        <div class="ctl">
          <button class="btn pp"></button>
          <button class="btn stop" aria-label="Stop">${YP_IC.stop}</button>
          <span class="gap"></span>
          <button class="btn lib" aria-label="Library">${YP_IC.library}</button>
          <button class="btn wide choose">${YP_IC.library}<span>Choose a card</span></button>
          <button class="btn wide sleep" aria-label="Sleep timer">${YP_IC.timer}<span></span><i class="line"><i class="wait"></i></i></button>
        </div>
      </div>
      <div class="today" hidden></div>
    </ha-card>`;
    const $ = (s) => this.shadowRoot.querySelector(s);
    this._el = { card: $("ha-card"), player: $(".player"), cover: $(".cover"), text: $(".text"), name: $(".text b"), l1: $(".l1"), l2: $(".l2"), pz: $(".l2 em"), l2t: $(".l2 span span"),
      hist: $(".hist"), today: $(".today"), bar: $(".bar"), fill: $(".bar i"), pp: $(".pp"), stop: $(".stop"), gap: $(".gap"), lib: $(".lib"), choose: $(".choose"), sleep: $(".sleep"), sleepText: $(".sleep span"), wait: $(".wait"), hand: $(".hand") };
    const E = this._el;
    // play and pause stay lit until the player reports the change
    const call = (btn, service, ms) => this._hass.callService("media_player", service, { entity_id: this._cfg.entity }).then(() => { this._flash(btn, "lit", ms); return true; }, () => this._flash(btn, "no", 1600));
    E.pp.addEventListener("click", () => { const st = this._state(); call(E.pp, st?.state === "playing" ? "media_pause" : "media_play", () => (this._state() === st ? 5000 : 0)); });
    E.stop.addEventListener("click", async () => {
      // stopping by hand is the end of it, so a sleep timer has nothing left to do
      this._setPick(null);
      const id = this._sleepId();
      if (await call(E.stop, "media_stop", 1500) && id && /^(active|paused)$/.test(this._hass.states[id]?.state)) this._hass.callService("timer", "cancel", { entity_id: id }).catch(() => {});
    });
    E.lib.addEventListener("click", () => this._openLibrary());
    E.choose.addEventListener("click", () => this._openLibrary());
    E.sleep.addEventListener("click", () => this._tapSleep());
    E.hist.addEventListener("click", () => this._resize(() => this._toggleToday(E.today.hidden)));
  }

  _flash(btn, cls, ms) {
    if (typeof ms === "function") ms = ms();
    clearTimeout(btn._flash);
    btn.classList.remove("lit", "no");
    if (!ms) return;
    btn.classList.add(cls);
    btn._flash = setTimeout(() => btn.classList.remove(cls), ms);
  }

  _state() { return this._hass?.states[this._cfg.entity]; }

  // timer.<player>_sleep, where media_player.sam_s_yoto may also be timer.sam_yoto_sleep
  _sleepId() {
    const c = this._cfg;
    if (c.sleep_timer != null) return c.sleep_timer || null;
    const id = c.entity.split(".")[1];
    return [`timer.${id}_sleep`, `timer.${id.replace(/_s_yoto/, "_yoto")}_sleep`].find((t) => this._hass.states[t]) || null;
  }

  _update(force) {
    if (!this._hass || !this._cfg || !this.isConnected) return;
    const st = this._state(), tid = this._sleepId(), tm = tid ? this._hass.states[tid] : null;
    // hass changes many times a second: only a change to the player or its timer matters
    if (!force && this._seen && this._seen[0] === st && this._seen[1] === tm) return;
    this._seen = [st, tm];
    this._today();
    const E = this._el, a = st?.attributes || {};

    let pend = YP_PENDING.get(this._cfg.entity);
    if (pend) {
      const wait = pend.at + YP_START_WAIT - Date.now();
      if (wait <= 0 || (st !== pend.was && st?.state === "playing" && (!a.media_album_name || ypSame(a.media_album_name, pend.title)))) { YP_PENDING.delete(this._cfg.entity); pend = null; }
      clearTimeout(this._giveUp);
      if (pend) this._giveUp = setTimeout(() => this._update(true), wait + 50);
    }
    const offline = !st || /^(unavailable|unknown)$/.test(st.state);
    const live = !pend && /^(playing|paused|buffering|on)$/.test(st?.state), playing = live && st.state !== "paused";

    // the album is the card's name and the title its chapter; Yoto Daily and some others only have a title
    const album = live ? a.media_album_name : pend?.title, title = live ? a.media_title : null;
    const l1 = album || title || "", chapter = title && !ypSame(title, l1) ? title : "";
    const l2 = pend ? "Starting…" : live ? chapter : offline ? "Offline" : ypCap(st.state);
    ypText(E.name, this._cfg.name || a.friendly_name || this._cfg.entity);
    ypText(E.l1.firstChild, l1); E.l1.hidden = !l1;
    const paused = live && st.state === "paused";
    E.pz.hidden = !paused;
    ypText(E.l2t, paused && l2 ? ` · ${l2}` : l2); E.l2.hidden = !paused && !l2;
    ypCover(E.cover, pend ? pend.thumb : live ? a.entity_picture : null);

    const dur = +a.media_duration, pos = +a.media_position, upd = Date.parse(a.media_position_updated_at);
    this._prog = live && dur > 0 && a.media_position != null && isFinite(pos) ? { dur, pos, upd, playing: st.state === "playing" } : null;
    this._progress();

    const loaded = live || !!pend, was = this._loaded, h = was != null && was !== loaded ? E.card.offsetHeight : 0;
    this._loaded = loaded;
    E.card.classList.toggle("slim", !loaded);
    E.pp.hidden = E.stop.hidden = E.gap.hidden = E.lib.hidden = !loaded;
    E.choose.hidden = loaded;
    E.pp.disabled = E.stop.disabled = !live;
    E.choose.disabled = offline;
    if (E.pp._on !== playing) { E.pp._on = playing; if (E.pp.classList.contains("lit")) this._flash(E.pp); E.pp.innerHTML = playing ? YP_IC.pause : YP_IC.play; E.pp.classList.toggle("on", playing); E.pp.setAttribute("aria-label", playing ? "Pause" : "Play"); }

    const run = !!tm && /^(active|paused)$/.test(tm.state);
    this._end = tm?.state === "active" ? Date.parse(tm.attributes.finishes_at) : null;
    this._full = this._end ? this._secs(tm.attributes.duration) : 0;
    // nothing to fade out while idle, so the timer only shows then if it's still running
    E.sleep.hidden = !tm || tm.state === "unavailable" || !(loaded || run);
    E.sleep.classList.toggle("run", run);
    // a timer still running takes the room of the button's words
    const short = () => E.choose.classList.toggle("short", run);
    if (was === false && !loaded) this._glide(E.choose, short); else short(); // it only just appeared
    E.choose.setAttribute("aria-label", "Choose a card");
    // the timer changed, here or elsewhere, or there is nothing left to time
    if (this._pick && (this._pick.was !== tm?.state || E.sleep.hidden)) this._setPick(null);
    this._sleepRun = run;
    this._idleText = run ? this._hms(tm.attributes.remaining) : "Set timer";

    this._tick();
    this._marquees();
    // grow into the player, and back, instead of jumping
    if (h && !this._panel) this._growFrom(h);
  }

  _glide(btn, change) {
    const from = btn.offsetWidth;
    change();
    const to = btn.offsetWidth;
    if (!from || !to || from === to || matchMedia("(prefers-reduced-motion:reduce)").matches) return;
    btn.classList.add("gliding");
    btn.animate([{ width: `${from}px` }, { width: `${to}px` }], YP_GLIDE).finished.catch(() => {}).then(() => btn.classList.remove("gliding"));
  }
  _growFrom(h) {
    const c = this._el.card;
    this._grow?.cancel();
    const to = this._growTo = c.offsetHeight;
    if (h !== to && !matchMedia("(prefers-reduced-motion:reduce)").matches) this._grow = c.animate([{ height: `${h}px` }, { height: `${to}px` }], YP_GLIDE);
  }
  _resize(change) {
    const h = this._el.card.offsetHeight;
    change();
    this._growFrom(h);
  }

  _secs(s) { return String(s || "0:00:00").split(":").reduce((x, y) => x * 60 + Math.floor(+y), 0); }
  _hms(s) { return ypClock(this._secs(s)); }

  _now(p) { return Math.min(p.dur, Math.max(0, p.pos + (p.playing && isFinite(p.upd) ? (Date.now() - p.upd) / 1000 : 0))); }

  _progress() {
    const p = this._prog, f = this._el.fill;
    this._el.bar.hidden = !p;
    f.getAnimations().forEach((x) => x.cancel());
    if (!p) return;
    const at = this._now(p), from = `scaleX(${at / p.dur})`;
    f.style.transform = from;
    // a transform animation runs on the compositor, so the bar costs nothing between updates
    if (p.playing && at < p.dur) f.animate([{ transform: from }, { transform: "scaleX(1)" }], { duration: (p.dur - at) * 1000, easing: "linear", fill: "forwards" });
  }

  // the sleep timer's countdown
  _tick() {
    if (!this._cfg || !this.shadowRoot) return;
    clearTimeout(this._timer);
    const ms = this._end ? Math.max(0, this._end - Date.now()) : 0, whole = Math.ceil(ms / 1000);
    // a clock slightly behind Home Assistant's must not start at 10:01
    const left = this._full ? Math.min(whole, this._full) : whole;
    const k = this._pick;
    const pick = k && (k.min ? `${k.min} min${k.min === 1 ? "" : "s"}` : "Cancel?"), label = `Sleep timer, ${pick || (this._sleepRun ? "running" : "off")}`;
    if (this._el.sleep.getAttribute("aria-label") !== label) this._el.sleep.setAttribute("aria-label", label);
    ypText(this._el.sleepText, pick || (this._end ? ypClock(left) : this._idleText || ""));
    // the hand steps with the digits, and each tick lands where the second changes
    this._el.hand.style.transform = this._end && !matchMedia("(prefers-reduced-motion:reduce)").matches ? `rotate(${-(left % 12) * 30}deg)` : "";
    if (ms && !document.hidden && this.isConnected) this._timer = setTimeout(() => this._tick(), ms - (whole - 1) * 1000);
  }

  // lines too long for the card drift to their end and back
  _marquees() {
    cancelAnimationFrame(this._mqf);
    this._mqf = requestAnimationFrame(() => [this._el.l1, this._el.l2].forEach((el) => {
      const d = el.firstChild.offsetWidth - el.clientWidth, on = !el.hidden && el.clientWidth > 0 && d > 2;
      if (on) { el.style.setProperty("--d", `-${d}px`); el.style.setProperty("--t", `${Math.max(8, 6 + d / 18)}s`); }
      el.classList.toggle("scroll", on);
    }));
  }

  // ---- today: playing and paused time from midnight to now ----
  _toggleToday(open) {
    const E = this._el;
    clearInterval(this._dayTimer);
    E.today.hidden = !open;
    E.hist.classList.toggle("on", open);
    E.hist.setAttribute("aria-expanded", String(open));
    if (!open) return;
    this._dayTimer = setInterval(() => this._today(), 30000);
    this._today();
  }

  async _loadToday(from) {
    const id = this._cfg.entity, h = (this._hist = { from, pts: null });
    try {
      const r = await this._hass.callWS({ type: "history/history_during_period", start_time: new Date(from).toISOString(), entity_ids: [id], minimal_response: true, no_attributes: true, significant_changes_only: false });
      h.pts = (r[id] || []).map((p) => [(p.lc || p.lu) * 1000, p.s]);
    } catch (e) {
      h.failed = true;
      if (h === this._hist) this._el.today.textContent = "Today's history didn't load.";
      return;
    }
    if (h === this._hist) this._today();
  }

  _today() {
    const box = this._el.today, st = this._state(), now = Date.now(), from = new Date(now).setHours(0, 0, 0, 0);
    // changes since the fetch come straight from the live state, also while closed, so opening it again needs no fetch
    const seen = this._hist?.pts;
    if (seen && st && seen[seen.length - 1]?.[1] !== st.state) seen.push([Math.min(now, Date.parse(st.last_changed) || now), st.state]);
    if (box.hidden || !this._hass) return;
    if (this._hist?.from !== from || this._hist.failed) this._loadToday(from); // first open, past midnight, or a retry
    // until the history arrives, the empty bar and its times hold the place
    const pts = this._hist.pts || [], ready = !!this._hist.pts;
    const span = Math.max(1, now - from), pc = (t) => `${(((t - from) / span) * 100).toFixed(2)}%`, total = { playing: 0, paused: 0 };
    let bars = "", hrs = "<span>00:00</span>";
    pts.forEach(([t, s], k) => {
      const a = Math.max(t, from), b = Math.min(now, pts[k + 1]?.[0] ?? now);
      if (!(s in total) || b <= a) return;
      total[s] += b - a;
      bars += `<i class="${s}" style="left:${pc(a)};width:${(((b - a) / span) * 100).toFixed(2)}%"></i>`;
    });
    const step = span > 9 * 3600e3 ? 6 : span > 4 * 3600e3 ? 3 : 1;
    for (let h = step; h < 24; h += step) {
      const t = new Date(from).setHours(h);
      if ((t - from) / span > 0.14 && (t - from) / span < 0.86) hrs += `<span style="left:${pc(t)}">${String(h).padStart(2, "0")}:00</span>`;
    }
    box.innerHTML = `<div class="sum"><b>Today</b>${total.playing ? `<span class="playing">${ypDur(total.playing)} played</span>` : ready ? "Nothing played yet" : ""}${total.paused >= 60000 ? `<span class="paused">${ypDur(total.paused)} paused</span>` : ""}</div><div class="day">${bars}</div><div class="hrs">${hrs}<span>now</span></div>`;
  }

  // Each tap picks the next length, and the one still showing when the line fills is started.
  // With a timer running, a tap offers to cancel: a second tap does, waiting goes back to the countdown.
  _tapSleep() {
    const k = this._pick, tm = this._hass.states[this._sleepId()];
    if (!tm || k?.sent) return;
    if (tm.state !== "idle") return k ? this._sendSleep() : this._setPick({ was: tm.state });
    const opts = this._cfg.sleep_minutes || [10, 20, 30], min = opts[k ? opts.indexOf(k.min) + 1 : 0];
    this._setPick(min ? { was: tm.state, min } : null);
  }
  _setPick(k) {
    const line = this._el.wait;
    clearTimeout(this._pickTimer);
    line.getAnimations().forEach((x) => x.cancel());
    this._pick = k;
    if (k) {
      this._pickTimer = setTimeout(() => (k.min ? this._sendSleep() : this._setPick(null)), YP_PICK_WAIT);
      line.animate([{ transform: `scaleX(${k.min ? 0 : 1})` }, { transform: `scaleX(${k.min ? 1 : 0})` }], { duration: YP_PICK_WAIT, easing: "linear", fill: "forwards" });
    }
    this._tick();
  }
  _sendSleep() {
    const k = this._pick, id = this._sleepId();
    clearTimeout(this._pickTimer);
    k.sent = true;
    // the timer's own change clears the choice; if none comes, the button goes back by itself
    this._pickTimer = setTimeout(() => this._setPick(null), 3000);
    this._hass.callService("timer", k.min ? "start" : "cancel", { entity_id: id, ...(k.min ? { duration: k.min * 60 } : {}) }).catch(() => {
      if (this._pick === k) this._setPick(null);
      this._flash(this._el.sleep, "no", 1600);
    });
  }
  // the card is closed or the screen goes off: a length already picked still counts
  _leaveSleep() {
    if (!this._pick || this._pick.sent) return;
    if (this._pick.min) this._sendSleep(); else this._setPick(null);
  }

  _openLibrary() {
    // a host card can show the library itself (a popup's sheet) by cancelling the event
    if (!ypFire(this, "yoto-library-open", { entity: this._cfg.entity }, true)) return;
    const p = document.createElement("yoto-library-panel");
    p.setAttribute("scroll", "");
    p.entity = this._cfg.entity; p.hass = this._hass;
    p.addEventListener("yoto-library-close", (e) => { e.stopPropagation(); this._closeLibrary(); });
    this._panel = p;
    // never smaller than the player, so the card doesn't shrink while the library loads
    p.style.minHeight = `${this._el.player.offsetHeight}px`;
    let h = this._el.card.offsetHeight;
    this._el.player.hidden = true;
    this._el.card.classList.add("browsing");
    this._el.card.append(p);
    // the library arrives after the panel does, and searching changes its size
    this._panelRo = new ResizeObserver(() => {
      if (this._grow?.playState === "running") h = this._el.card.offsetHeight;
      this._growFrom(h);
      h = this._growTo;
    });
    this._panelRo.observe(p);
  }
  _closeLibrary() {
    if (!this._panel) return;
    this._panelRo.disconnect();
    this._resize(() => {
      this._panel.remove(); this._panel = null;
      this._el.card.classList.remove("browsing");
      this._el.player.hidden = false;
      this._update(true);
    });
  }
}

if (!customElements.get("yoto-library-panel")) customElements.define("yoto-library-panel", YotoLibraryPanel);
if (!customElements.get("yoto-player-card")) {
  customElements.define("yoto-player-card", YotoPlayerCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: "yoto-player-card", name: "Yoto Player Card", description: "What's playing on a Yoto, with its card library and a sleep timer", preview: true });
  console.info(`%c YOTO-PLAYER-CARD %c ${YP_VERSION} `, "background:#5ec8e5;color:#0b1122;font-weight:600", "");
}
