(() => {
  "use strict";

  const VENUES = window.SMD_VENUES || [];
  const CATS = window.SMD_CATEGORIES || [];
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  /* ---------- helpers ---------- */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").toLowerCase().replace(/[’ʼ`´]/g, "'").replace(/ё/g, "е").replace(/\s+/g, " ").trim();
  const plural = (n, one, few, many) => {
    const a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return one;
    if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
    return many;
  };
  const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
  const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const catLabel = Object.fromEntries(CATS.map((c) => [c.id, c.label]));

  /* Kyiv time; ?time=21:15 in the URL overrides it for demos */
  const timeOverride = new URLSearchParams(location.search).get("time");
  function nowMin() {
    if (timeOverride && /^\d{1,2}:\d{2}$/.test(timeOverride)) return toMin(timeOverride);
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
    const g = (t) => +parts.find((p) => p.type === t).value;
    return g("hour") * 60 + g("minute");
  }

  function status(v, now = nowMin()) {
    const o = toMin(v.open);
    let c = toMin(v.close);
    if (c <= o) c += 1440;
    const n = now < o && c > 1440 ? now + 1440 : now;
    if (n >= o && n < c) {
      const left = c - n;
      return left <= 45
        ? { key: "soon", short: `Ще ${left} хв`, long: `Зачиняється о ${v.close}`, open: true }
        : { key: "open", short: `До ${v.close}`, long: `Відчинено до ${v.close}`, open: true };
    }
    const tomorrow = now >= c % 1440 && now >= o;
    return { key: "closed", short: `${tomorrow ? "Завтра" : "Сьогодні"} з ${v.open}`, long: `Зачинено · відчиниться ${tomorrow ? "завтра" : "сьогодні"} о ${v.open}`, open: false };
  }

  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const money = (n) => `${n.toLocaleString("uk-UA")} ₴`;
  function feeText(v) {
    if (!v.fee) return { text: "Доставка: уточнюйте", free: false };
    const [a, b] = v.fee;
    if (b === 0) return { text: "Доставка безкоштовна", free: true };
    if (v.feeFrom || a !== b && a === 0) return { text: `Доставка від ${money(a || b)}`, free: false };
    return { text: a === b ? `Доставка ${money(a)}` : `Доставка ${a}–${money(b)}`, free: false };
  }
  const freeText = (v) => (v.free && !(v.fee && v.fee[1] === 0) ? `Безкоштовно від ${money(v.free)}` : "");
  /* ---------- "nearest to me": straight-line distance to the closest branch ---------- */
  let me = null;
  const km = (a, b) => {
    const r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  };
  const distText = (d) => {
    const m = Math.max(50, Math.round(d * 20) * 50);
    return m < 1000 ? `${m} м` : `${d.toFixed(d < 10 ? 1 : 0).replace(".", ",")} км`;
  };
  function setMe(lat, lng) {
    me = [lat, lng];
    VENUES.forEach((v) => {
      v._dists = v.addrs.map((_, i) => (v.geo && v.geo[i] ? km(me, v.geo[i]) : Infinity));
      v._d = Math.min(...v._dists);
    });
  }
  const mapUrl = (a) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("Львів, " + a)}`;
  const initials = (name) => name.replace(/[^\p{L}\p{N} ]/gu, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

  // search index
  VENUES.forEach((v) => {
    v._hay = norm([v.name, v.addrs.join(" "), v.tags.join(" "), v.cats.map((c) => catLabel[c]).join(" "), v.descr].join(" "));
  });

  /* ---------- state ---------- */
  const FAV_KEY = "smd-fav";
  let favs = new Set();
  try { favs = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || "[]")); } catch (_) {}
  const saveFavs = () => { try { localStorage.setItem(FAV_KEY, JSON.stringify([...favs])); } catch (_) {} };

  const state = { q: "", cat: "all", open: false, free: false, promo: false, fav: false, sort: "rank" };

  /* ---------- chips ---------- */
  const chipsEl = $("#chips");
  chipsEl.innerHTML =
    `<button class="chip" role="tab" data-cat="all" aria-selected="true">Усі <small>${VENUES.length}</small></button>` +
    CATS.filter((c) => c.count).map((c) => `<button class="chip" role="tab" data-cat="${c.id}" aria-selected="false">${esc(c.label)} <small>${c.count}</small></button>`).join("");
  // on phones the cuisines are a native select instead of a wall of chips
  const catSel = $("#catSel");
  catSel.innerHTML =
    `<option value="all">Усі кухні · ${VENUES.length}</option>` +
    CATS.filter((c) => c.count).map((c) => `<option value="${c.id}">${esc(c.label)} · ${c.count}</option>`).join("");
  function setCat(cat) {
    state.cat = cat;
    $$(".chip[data-cat]", chipsEl).forEach((c) => c.setAttribute("aria-selected", String(c.dataset.cat === cat)));
    catSel.value = cat;
    catSel.parentElement.classList.toggle("is-set", cat !== "all");
    fitChips();
    render(true);
  }
  chipsEl.addEventListener("click", (e) => {
    const b = e.target.closest(".chip[data-cat]");
    if (b) setCat(b.dataset.cat);
  });

  // one row of cuisines, as many as fit, then "more"; the chosen one always stays in view
  let chipsOpen = false;
  const moreChip = document.createElement("button");
  moreChip.type = "button";
  moreChip.className = "chip chip--more";
  chipsEl.appendChild(moreChip);
  moreChip.addEventListener("click", () => { chipsOpen = !chipsOpen; fitChips(); });
  function fitChips() {
    const all = $$(".chip[data-cat]", chipsEl);
    all.forEach((c) => (c.hidden = false));
    moreChip.hidden = true;
    if (!chipsEl.offsetParent) return;
    const top = all[0].offsetTop;
    if (all[all.length - 1].offsetTop === top) return; // everything fits in one row
    moreChip.hidden = false;
    moreChip.setAttribute("aria-expanded", String(chipsOpen));
    if (chipsOpen) { moreChip.textContent = "Згорнути"; return; }
    const collapse = (label) => {
      all.forEach((c) => (c.hidden = false));
      moreChip.textContent = label;
      for (let i = all.length - 1; i >= 0 && moreChip.offsetTop !== top; i--) {
        if (all[i].dataset.cat !== state.cat) all[i].hidden = true;
      }
      // fill the gap a wide cuisine left with shorter ones further on
      all.forEach((c) => { if (c.hidden) { c.hidden = false; if (moreChip.offsetTop !== top) c.hidden = true; } });
      return all.filter((c) => !c.hidden).length;
    };
    // on phones the long label would leave room for only a couple of cuisines
    if (collapse("Більше категорій") < 4) collapse("Більше");
  }
  let chipsW = 0;
  new ResizeObserver(() => {
    if (chipsEl.clientWidth !== chipsW) { chipsW = chipsEl.clientWidth; fitChips(); }
  }).observe(chipsEl);
  if (document.fonts) document.fonts.ready.then(fitChips);
  catSel.addEventListener("change", () => setCat(catSel.value));

  // the sort select lives next to the cuisine select on phones, at the end of the toggles elsewhere
  // the sort select sits next to the cuisine select on narrow screens
  const sortLabel = $("#sortLabel");
  const togglesEl = $(".toggles");
  const compactMq = matchMedia("(max-width:1000px)");
  // on narrow screens the cuisine chips leave the sticky bar and wrap above the cards
  function placeFilters() {
    togglesEl.appendChild(sortLabel);
    if (compactMq.matches) $("#catalog > .wrap").prepend(chipsEl);
    else $("#filters .wrap").insertBefore(chipsEl, $("#mRow"));
    fitChips();
  }
  compactMq.addEventListener("change", placeFilters);
  placeFilters();

  /* ---------- toggles & sort ---------- */
  $$(".tgl").forEach((t) =>
    t.addEventListener("click", () => {
      const k = t.dataset.tgl;
      state[k] = !state[k];
      t.setAttribute("aria-pressed", String(state[k]));
      render(true);
    })
  );
  const sortSel = $("#sort");
  // "nearest" is the default: the location is asked for on load, and until it comes the order is the popular one
  sortSel.addEventListener("change", () => {
    if (sortSel.value !== "near" || me) { state.sort = sortSel.value; render(true); return; }
    locate(false);
  });
  function locate(quiet) {
    if (!navigator.geolocation) return nearFail(quiet);
    if (!quiet) toast("Визначаємо, де ви…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setMe(p.coords.latitude, p.coords.longitude);
        if (sortSel.value !== "near") return;
        state.sort = "near";
        render(!quiet);
        if (Math.min(...VENUES.map((v) => v._d)) > 30) toast("Схоже, ви не у Львові: відстані рахуємо від вашого місця");
        else if (!quiet) toast("Спершу заклади, найближчі до вас");
      },
      () => nearFail(quiet),
      { timeout: 10000, maximumAge: 300000 }
    );
  }
  // without a location the select falls back to what is actually shown
  function nearFail(quiet) {
    if (sortSel.value !== "near") return;
    sortSel.value = state.sort;
    if (!quiet) toast("Не вдалося визначити, де ви. Дозвольте браузеру доступ до геолокації");
  }
  locate(true);

  /* ---------- search (hero + sticky mini search stay in sync) ---------- */
  const q1 = $("#q"), q2 = $("#q2"), qClear = $("#qClear");
  let qTimer;
  function setQuery(val, from) {
    state.q = val;
    if (from !== q1) q1.value = val;
    if (from !== q2) q2.value = val;
    qClear.hidden = !val;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => render(true), 120);
  }
  [q1, q2].forEach((inp) => {
    inp.addEventListener("input", () => setQuery(inp.value, inp));
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); inp.blur(); toCatalog(); } });
  });
  qClear.addEventListener("click", () => { setQuery(""); q1.focus(); });
  $$(".hero__try button").forEach((b) => b.addEventListener("click", () => { setQuery(b.dataset.q); toCatalog(); }));

  function toCatalog() {
    const f = $("#filters");
    const y = f.getBoundingClientRect().top + scrollY - parseInt(getComputedStyle(document.documentElement).getPropertyValue("--top"));
    if (scrollY < y - 4) scrollTo({ top: y, behavior: "smooth" });
  }

  /* ---------- filtering ---------- */
  function filtered() {
    const words = norm(state.q).split(" ").filter(Boolean);
    const now = nowMin();
    let list = VENUES.filter((v) => {
      if (state.cat !== "all" && !v.cats.includes(state.cat)) return false;
      if (state.open && !status(v, now).open) return false;
      if (state.free && !(v.free || (v.fee && v.fee[1] === 0))) return false;
      if (state.promo && !v.promo) return false;
      if (state.fav && !favs.has(v.id)) return false;
      return words.every((w) => v._hay.includes(w));
    });
    const inf = Number.POSITIVE_INFINITY;
    const by = {
      rank: (a, b) => a.rank - b.rank,
      fee: (a, b) => (a.fee ? a.fee[0] : inf) - (b.fee ? b.fee[0] : inf) || a.rank - b.rank,
      free: (a, b) => freeKey(a) - freeKey(b) || a.rank - b.rank,
      az: (a, b) => a.name.localeCompare(b.name, "uk"),
      near: (a, b) => a._d - b._d || a.rank - b.rank,
    }[state.sort];
    function freeKey(v) { return v.fee && v.fee[1] === 0 ? 0 : v.free || inf; }
    list.sort(by);
    // open venues first, unless sorting by name
    if (state.sort !== "az") list.sort((a, b) => status(b, now).open - status(a, now).open);
    return list;
  }

  /* ---------- rendering ---------- */
  const grid = $("#grid");
  function tile(v) {
    const h = v.bg || "#ffffff";
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 0.86 ? "#F1ECE7" : h;
  }
  const logoHTML = (v, cls) =>
    v.img
      ? `<img class="${cls}" src="${v.img}" alt="" loading="lazy" decoding="async" width="256" height="256">`
      : `<span class="${cls} logo--ph">${esc(initials(v.name))}</span>`;

  function cardHTML(v, i) {
    const st = status(v);
    const f = feeText(v);
    const fr = freeText(v);
    const isFav = favs.has(v.id);
    const cats = v.cats.slice(0, 3).map((c) => catLabel[c]).join(" · ");
    return `<article class="card" style="animation-delay:${Math.min(i % PAGE, 12) * 25}ms">
      <div class="card__media" style="--tile:${tile(v)}">${logoHTML(v, "logo")}</div>
      <button class="fav" type="button" data-fav="${v.id}" aria-pressed="${isFav}" aria-label="${isFav ? "Прибрати з обраного" : "Додати в обране"}: ${esc(v.name)}">${icon("heart")}</button>
      <div class="card__head">
        <h3 class="card__title"><a class="card__link" href="#v${v.id}">${esc(v.name)}</a></h3>
        <p class="card__meta"><span class="st st--${st.key}">${st.short}</span></p>
      </div>
      <div class="terms">
        ${v.promo ? `<span class="term term--promo">Акція</span>` : ""}
        <span class="term${f.free ? " term--free" : ""}">${f.text}</span>
        ${fr ? `<span class="term term--free">${fr}</span>` : ""}
      </div>
      ${cats ? `<p class="card__cats">${esc(cats)}</p>` : ""}
      <div class="card__actions">
        <a class="btn btn--primary" href="#" data-demo="menu">Меню й замовлення ${icon("out")}</a>
        <button type="button" class="btn btn--ghost btn--icon" data-demo="call" aria-label="Подзвонити в заклад">${icon("phone")}</button>
      </div>
    </article>`;
  }

  const FIRST = 4, PAGE = 24;
  let limit = FIRST;
  let lastKey = "";
  let lastList = [];
  const moreBtn = $("#more");
  function updateMore(list) {
    const rest = list.length - limit;
    moreBtn.hidden = rest <= 0;
    if (rest <= 0) return;
    moreBtn.innerHTML = rest > PAGE ? `Показати ще ${PAGE} <small>з ${rest}</small>` : `Показати ще ${rest}`;
  }
  moreBtn.addEventListener("click", () => {
    const from = limit;
    limit += PAGE;
    grid.classList.remove("no-anim");
    grid.insertAdjacentHTML("beforeend", lastList.slice(from, limit).map(cardHTML).join(""));
    lastKey = keyOf(lastList);
    updateMore(lastList);
  });
  const keyOf = (list) => list.map((v) => v.id + status(v).short).join(",") + "|" + [...favs].join(",") + "|" + limit + "|" + me;

  function render(userAction) {
    if (userAction) limit = FIRST;
    const list = filtered();
    lastList = list;
    const key = keyOf(list);
    const count = list.length;
    $("#resCount").textContent = `${count} ${plural(count, "заклад", "заклади", "закладів")}`;
    const title = state.q ? `Результати для «${state.q.trim()}»` : state.cat === "all" ? "Усі заклади" : catLabel[state.cat];
    $("#resTitle").textContent = title;
    $("#favN").textContent = favs.size ? favs.size : "";
    $("#empty").hidden = count > 0;
    const allClosed = state.open && !VENUES.some((v) => status(v).open);
    $("#emptyText").textContent = state.fav && !favs.size
      ? "Натисніть ♥ на картці закладу, і він з'явиться тут."
      : allClosed
      ? `Зараз усі заклади зачинені. Перші відчиняться о ${VENUES.map((v) => v.open).sort()[0]}.`
      : "Спробуйте іншу назву або приберіть кілька фільтрів.";
    if (key === lastKey) return;
    lastKey = key;
    grid.classList.toggle("no-anim", !userAction && grid.childElementCount > 0);
    grid.innerHTML = list.slice(0, limit).map(cardHTML).join("");
    updateMore(list);
    if (userAction && document.activeElement !== q1) {
      const top = $("#catalog").getBoundingClientRect().top;
      if (top < 0) toCatalog();
    }
  }

  /* ---------- favourites ---------- */
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fav]");
    if (!b) return;
    e.preventDefault();
    const id = +b.dataset.fav;
    const name = (VENUES.find((v) => v.id === id) || {}).name;
    if (favs.has(id)) { favs.delete(id); toast(`${name}: прибрано з обраного`); }
    else { favs.add(id); toast(`${name}: додано в обране ♥`); }
    saveFavs();
    $$(`[data-fav="${id}"]`).forEach((x) => {
      x.setAttribute("aria-pressed", String(favs.has(id)));
      x.classList.remove("pop"); void x.offsetWidth; x.classList.add("pop");
    });
    if (state.fav) { lastKey = ""; render(); } else { $("#favN").textContent = favs.size || ""; lastKey = ""; }
  });

  /* ---------- details sheet ---------- */
  // once we know where the visitor is, the closest branch comes first
  const addrOrder = (v) => {
    const idx = v.addrs.map((_, i) => i);
    return me ? idx.sort((i, j) => v._dists[i] - v._dists[j]) : idx;
  };
  const sheet = $("#sheet"), sheetBody = $("#sheetBody");
  function openSheet(v) {
    const st = status(v);
    const f = feeText(v);
    const isFav = favs.has(v.id);
    sheetBody.innerHTML = `
      <div class="sheet__media" style="--tile:${tile(v)}">
        ${logoHTML(v, "logo")}
        <button class="fav sheet__fav" type="button" data-fav="${v.id}" aria-pressed="${isFav}" aria-label="${isFav ? "Прибрати з обраного" : "Додати в обране"}: ${esc(v.name)}">${icon("heart")}</button>
        <button class="sheet__close" type="button" aria-label="Закрити" data-close>${icon("x")}</button>
      </div>
      <div class="sheet__main">
        <h3 id="sheetName">${esc(v.name)}</h3>
        <p class="sheet__status st-${st.key}"><i></i>${st.long}<span>Працює ${v.open}–${v.close}</span></p>
        ${v.descr ? `<p class="sheet__descr">${esc(v.descr)}</p>` : ""}
        <div class="facts">
          <div><small>Вартість доставки</small><b>${cap(f.text.replace(/^Доставка:? ?/, "")) || "—"}</b></div>
          <div><small>Безкоштовна доставка</small><b>${v.fee && v.fee[1] === 0 ? "Завжди" : v.free ? "від " + money(v.free) : "—"}</b></div>
          <div><small>Акції</small><b>${v.promo ? "Діють зараз" : "—"}</b></div>
        </div>
        <h4>${v.addrs.length === 1 ? "Адреса" : `Адреси · ${v.addrs.length}`}</h4>
        <ul class="addr">${addrOrder(v).map((i) => `<li><a href="${mapUrl(v.addrs[i])}" target="_blank" rel="noopener">${icon("pin")}${esc(v.addrs[i])}${me && isFinite(v._dists[i]) ? `<small class="addr__d">${distText(v._dists[i])}</small>` : ""}</a></li>`).join("")}</ul>
        ${v.phones.length ? `<h4>Телефон</h4><ul class="addr">${v.phones.map((p) => `<li><a href="tel:${p.tel}">${icon("phone")}${esc(p.label)}</a></li>`).join("")}</ul>` : ""}
        ${v.tags.length ? `<h4>Що тут є</h4><div class="tags">${v.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
        ${v.ig || v.fb ? `<h4>Соцмережі</h4><div class="socials">
          ${v.ig ? `<a href="${esc(v.ig)}" target="_blank" rel="noopener" aria-label="Instagram">${icon("ig")}</a>` : ""}
          ${v.fb ? `<a href="${esc(v.fb)}" target="_blank" rel="noopener" aria-label="Facebook">${icon("fb")}</a>` : ""}
        </div>` : ""}
      </div>
      <div class="sheet__cta">
        <a class="btn btn--primary" href="#" data-demo="menu">Меню й замовлення ${icon("out")}</a>
        <button type="button" class="btn btn--dark btn--icon" data-demo="call" aria-label="Подзвонити в заклад">${icon("phone")}</button>
      </div>`;
    if (!sheet.open) sheet.showModal();
    sheetBody.scrollTop = 0;
  }
  function closeSheet() {
    if (sheet.open) sheet.close();
  }
  sheet.addEventListener("click", (e) => {
    if (e.target === sheet || e.target.closest("[data-close]")) closeSheet();
  });
  sheet.addEventListener("close", () => {
    if (/^#v\d+$/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
  });
  function fromHash() {
    const m = location.hash.match(/^#v(\d+)$/);
    if (!m) return closeSheet();
    const v = VENUES.find((x) => x.id === +m[1]);
    if (v) openSheet(v);
  }
  window.addEventListener("hashchange", fromHash);

  /* ---------- "can't decide" ---------- */
  $("#lucky").addEventListener("click", () => {
    const list = filtered();
    const pool = list.filter((v) => status(v).open);
    const from = pool.length ? pool : list.length ? list : VENUES;
    const v = from[Math.floor(Math.random() * from.length)];
    location.hash = "v" + v.id;
    toast(`Як щодо «${v.name}»?`);
  });

  /* ---------- reset ---------- */
  $("#resetAll").addEventListener("click", () => {
    Object.assign(state, { cat: "all", open: false, free: false, promo: false, fav: false });
    $$(".tgl").forEach((t) => t.setAttribute("aria-pressed", "false"));
    $$(".chip").forEach((c) => c.setAttribute("aria-selected", String(c.dataset.cat === "all")));
    catSel.value = "all";
    catSel.parentElement.classList.remove("is-set");
    setQuery("");
  });

  /* ---------- demo-only buttons ---------- */
  const DEMO = {
    menu: "Це концепт: тут відкриється меню закладу",
    call: "Це концепт: тут буде дзвінок у заклад",
    tg: "Це концепт: тут буде Telegram служби",
    mail: "Це концепт: тут буде пошта служби",
    app: "Це концепт: тут буде посилання на застосунок",
    home: "Це концепт: тут буде перехід на головний сайт служби",
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-demo]");
    if (!b) return;
    e.preventDefault();
    toast(DEMO[b.dataset.demo]);
  });

  /* ---------- toast ---------- */
  let tTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    t.style.animation = "none"; void t.offsetWidth; t.style.animation = "";
    clearTimeout(tTimer);
    tTimer = setTimeout(() => (t.hidden = true), 2200);
  }

  /* ---------- hero live counter ---------- */
  function heroCount() {
    const now = nowMin();
    const open = VENUES.filter((v) => status(v, now).open).length;
    const el = $("#openNowHero");
    if (open) {
      el.textContent = `Зараз ${plural(open, "працює", "працюють", "працюють")} ${open} з ${VENUES.length} ${plural(VENUES.length, "закладу", "закладів", "закладів")}`;
    } else {
      const first = VENUES.map((v) => v.open).sort()[0];
      el.textContent = `Перші заклади відчиняються о ${first}`;
      el.previousElementSibling.style.background = "#8e98a1";
      el.previousElementSibling.style.boxShadow = "none";
    }
  }

  /* ---------- sticky filter bar state ---------- */
  const filtersEl = $("#filters");
  const heroSearch = $(".search");
  const io = new IntersectionObserver(([en]) => document.body.classList.toggle("past-hero", !en.isIntersecting && en.boundingClientRect.top < 0), { threshold: 0 });
  io.observe(heroSearch);
  addEventListener("scroll", () => {
    const top = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--top"));
    filtersEl.classList.toggle("is-stuck", filtersEl.getBoundingClientRect().top <= top + 1);
  }, { passive: true });

  const phone = matchMedia("(max-width:720px)");
  let lastY = scrollY;
  addEventListener("scroll", () => {
    const y = scrollY;
    document.body.classList.toggle("past-hero", heroSearch.getBoundingClientRect().bottom < 0);
    const hide = phone.matches && y > lastY + 4 && document.body.classList.contains("past-hero");
    const show = y < lastY - 4 || y < 200 || !phone.matches;
    if (hide) document.body.classList.add("hide-top");
    else if (show) document.body.classList.remove("hide-top");
    if (Math.abs(y - lastY) > 4) lastY = y;
  }, { passive: true });

  $("#year").textContent = new Date().getFullYear();

  heroCount();
  const startQ = new URLSearchParams(location.search).get("q");
  if (startQ) setQuery(startQ);
  render();
  fromHash();
  // refresh open/closed badges every minute
  setInterval(() => { heroCount(); render(); }, 60000);
})();
