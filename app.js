/* ============================================================
   가온나래 동의보감 — 처방·약재 가감 워크벤치
   · 원문·해석 완비 43방(FORMULAS) + 동의보감 출전 전수 4,679방(BOGAM)
   ============================================================ */
"use strict";

const JEON = 3.75;            // 1전 = 3.75g
const BUN = 0.375;            // 1푼 = 0.375g
const DEFAULT_PACKS = 20;
const PAGE = 60;              // 목록 한 번에 그리는 건수
const LS_FAV = "bogam.favs.v1";
const LS_LAST = "bogam.last.v1";

const HERB = {};
HERBS.forEach(h => { HERB[h[0]] = { name: h[0], hanja: h[1], cat: h[2], dose: h[3] }; });

/* ---------- 전수 데이터 → 처방군(이름 단위) ---------- */
const BD = window.BOGAM || { h: [], d: [], f: [], count: 0 };
const HERBD = BD.h.map(s => { const p = s.split("|"); return { n: p[0], h: p[1] || "" }; });
const DIS = BD.d || [];

/* 약재 한자 사전 (기존 191종 + 전수 데이터 1,100여 종) */
const HANJA = {};
HERBS.forEach(h => { HANJA[h[0]] = h[1]; });
HERBD.forEach(x => { if (!HANJA[x.n]) HANJA[x.n] = x.h; });

function formOf(name) {
  const c = (name || "").slice(-1);
  if (c === "탕") return "탕";
  if (c === "산") return "산";
  if (c === "환" || c === "원") return "환";
  if (c === "고") return "고";
  if (c === "단") return "단";
  if (c === "음") return "음";
  if (c === "전") return "전";
  if (c === "주") return "주";
  return "기타";
}

const GROUPS = [];
const BY = Object.create(null);

function groupFor(n, h) {
  let g = BY[n];
  if (!g) {
    g = BY[n] = { n: n, h: h || "", recs: [], core: null, form: formOf(n), blob: "", hcount: 0, dcount: 0 };
    GROUPS.push(g);
  }
  if (!g.h && h) g.h = h;
  return g;
}

(BD.f || []).forEach(r => {
  const g = groupFor(r[1], r[2]);
  g.recs.push({
    id: r[0], v: r[3] || "", books: r[4] || "",
    herbs: r[5].map(p => ({ n: HERBD[p[0]].n, h: HERBD[p[0]].h, g: p[1] })),
    dis: r[6].map(i => DIS[i])
  });
});
FORMULAS.forEach(f => { const g = groupFor(f.n, f.h); g.core = f; });

/* 검색용 색인 */
GROUPS.forEach(g => {
  const bag = [];
  bag.push(g.n, g.h);
  const seenH = Object.create(null);
  let hc = 0, dc = 0;
  g.recs.forEach(r => {
    r.herbs.forEach(x => {
      if (!seenH[x.n]) { seenH[x.n] = 1; hc++; bag.push(x.n, x.h); }
    });
    r.dis.forEach(d => { bag.push(d); dc++; });
    if (r.books) bag.push(r.books);
  });
  if (g.core) {
    bag.push(g.core.pos || "", g.core.src || "", g.core.ind || "", g.core.use || "",
      (g.core.tags || []).join(""), g.core.originalText || "", g.core.translation || "");
    hc = Math.max(hc, g.core.herbs.length);
  }
  g.hcount = hc;
  g.dcount = g.recs.length ? dc / g.recs.length : 0;
  g.blob = bag.join(" ").replace(/\s+/g, "").toLowerCase();
});
GROUPS.sort((a, b) => a.n.localeCompare(b.n, "ko"));

const TOTAL_RECORDS = (BD.f || []).length;
const CORE_COUNT = GROUPS.filter(g => g.core).length;
const FORM_COUNT = GROUPS.reduce((m, g) => { m[g.form] = (m[g.form] || 0) + 1; return m; }, {});

/* ---------- 상태 ---------- */
const state = {
  q: "",
  filter: "all",
  favOnly: false,
  favs: loadFavs(),
  group: null,        // 현재 처방군
  vi: -1,             // -1 = 원문 정본(core), 0.. = KTKP 변형
  rows: [],
  packs: DEFAULT_PACKS,
  combined: null,
  shown: PAGE,
  matches: []
};

/* ---------- helpers ---------- */
function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function fmtG(g) {
  if (!isFinite(g)) return "0";
  const v = Math.round(g * 100) / 100;
  return (v % 1 === 0) ? String(v) : String(v).replace(/0+$/, "").replace(/\.$/, "");
}
function fmtWeight(g) {
  if (g >= 1000) return fmtG(g / 1000) + " kg";
  return fmtG(Math.round(g * 10) / 10) + " g";
}
function jeonText(g, name) {
  if (!g) return "";
  if (name === "생강") return (Math.round((g / 3) * 10) / 10) + "쪽";
  if (name === "대추") return (Math.round((g / 3) * 10) / 10) + "매";
  if (name === "총백") return (Math.round((g / 3) * 10) / 10) + "개";
  if (name === "교이") return "1첩 " + fmtG(g) + "g";
  const bunTotal = Math.round(g / BUN);
  const jeon = Math.floor(bunTotal / 10);
  const bun = bunTotal % 10;
  if (jeon > 0 && bun > 0) return jeon + "전 " + bun + "푼";
  if (jeon > 0) return jeon + "전";
  if (bun > 0) return bun + "푼";
  return "0";
}
function hanjaOf(name) { return HANJA[name] || ""; }
function loadFavs() { try { return JSON.parse(localStorage.getItem(LS_FAV) || "[]"); } catch (e) { return []; } }
function saveFavs() { try { localStorage.setItem(LS_FAV, JSON.stringify(state.favs)); } catch (e) {} }
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 1900);
}
function shorten(s, n) { s = s || ""; return s.length > n ? s.slice(0, n - 1) + "…" : s; }

/* ---------- 현재 보기 ---------- */
function currentRec() {
  const g = state.group;
  if (!g) return null;
  if (state.vi < 0) return null;
  return g.recs[state.vi] || null;
}
function variLabel(r) { return r.v ? r.v : "기본"; }
function variantList() {
  const g = state.group;
  if (!g) return [];
  const out = [];
  if (g.core) out.push(-1);
  g.recs.forEach((r, i) => out.push(i));
  return out;
}
function ktkpUrl(id) { return "https://koreantk.com/ktkp2014/prescription/prescription-view.view?preCd=" + encodeURIComponent(id) + "&tempLang=ko"; }

/* ---------- 목록 ---------- */
function matches(g, q) {
  if (!q) return true;
  return g.blob.indexOf(q.replace(/\s+/g, "").toLowerCase()) >= 0;
}

function computeMatches() {
  const q = state.q.trim();
  let arr = GROUPS.filter(g => matches(g, q));
  if (state.filter === "core") arr = arr.filter(g => !!g.core);
  else if (state.filter === "고단") arr = arr.filter(g => g.form === "고" || g.form === "단");
  else if (state.filter !== "all") arr = arr.filter(g => g.form === state.filter);
  if (state.favOnly) arr = arr.filter(g => state.favs.indexOf(g.n) >= 0);
  return arr;
}

function itemHtml(g) {
  const fav = state.favs.indexOf(g.n) >= 0;
  const active = state.group && state.group.n === g.n ? " active" : "";
  const varBadge = g.recs.length > 1 ? '<span class="fvar">' + g.recs.length + "종</span>" : "";
  const badge = g.core ? '<span class="fcore">주요</span>' : "";
  let sub = g.core ? (g.core.pos || "동의보감") : "동의보감 " + g.form;
  if (!g.core && g.recs[0] && g.recs[0].books) sub += " · " + g.recs[0].books.split(",")[0];
  const ind = g.core ? g.core.ind : (g.recs[0] && g.recs[0].dis.length ? g.recs[0].dis.slice(0, 3).join(" · ") : "구성 정보 없음");
  return '<li class="fitem' + active + '" data-name="' + esc(g.n) + '">' +
    '<div class="ftop"><span class="fn">' + esc(g.n) + '</span><span class="fh">' + esc(g.h) + '</span>' +
    (fav ? '<span class="fstar">★</span>' : '') + '</div>' +
    '<div class="fsub">' + badge + esc(sub) + ' · ' + (g.hcount ? g.hcount + '味' : '구성 미등록') + varBadge + '</div>' +
    '<div class="find">' + esc(shorten(ind, 34)) + '</div>' +
    '</li>';
}

function renderList(resetPage) {
  if (resetPage) state.shown = PAGE;
  state.matches = computeMatches();
  const list = $("#list");
  const arr = state.matches;
  const metaEl = $("#listMeta");
  metaEl.textContent = (state.q.trim() ? "검색 " : "전체 ") + arr.length.toLocaleString() + "방";
  metaEl.title = "이름 단위 처방 수입니다(A·B·C 변형은 한 건으로 묶음). 변형 포함 " + TOTAL_RECORDS.toLocaleString() + "건";
  if (!arr.length) {
    list.innerHTML = '<li class="none">해당하는 처방이 없습니다.<br><span>처방명·병증·약재 이름으로도 찾습니다.</span></li>';
    return;
  }
  const slice = arr.slice(0, state.shown);
  let html = slice.map(itemHtml).join("");
  if (arr.length > slice.length) {
    html += '<li class="moreli"><button id="moreBtn" class="morebtn">' +
      (arr.length - slice.length).toLocaleString() + '방 더 보기</button></li>';
  }
  list.innerHTML = html;
  const mb = $("#moreBtn");
  if (mb) mb.onclick = () => { state.shown += PAGE * 2; renderList(false); };
}

/* ---------- 처방 선택 ---------- */
function selectGroup(name, vi) {
  const g = BY[name];
  if (!g) return;
  state.group = g;
  state.combined = null;
  // 기본 보기: 원문 정본이 있으면 정본, 없으면 첫 변형
  state.vi = (typeof vi === "number") ? vi : (g.core ? -1 : 0);
  loadRows();
  renderList(false);
  renderDetail();
  if (window.innerWidth < 860) {
    const d = $("#detail");
    if (d) d.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  try { localStorage.setItem(LS_LAST, name); } catch (e) {}
}

function loadRows() {
  const g = state.group;
  if (!g) { state.rows = []; return; }
  if (state.vi < 0 && g.core) {
    state.rows = g.core.herbs.map(([n, gm]) => ({ name: n, hj: hanjaOf(n), g: gm, base: gm, removed: false, added: false, merged: false }));
  } else {
    const r = g.recs[state.vi];
    state.rows = (r ? r.herbs : []).map(x => ({ name: x.n, hj: x.h || hanjaOf(x.n), g: x.g, base: x.g, removed: false, added: false, merged: false }));
  }
}

/* ---------- 상세 ---------- */
function activeRows() { return state.rows.filter(r => !r.removed); }
function totals() {
  const per = activeRows().reduce((s, r) => s + (Number(r.g) || 0), 0);
  const packs = Math.max(1, Number(state.packs) || 1);
  return { per: per, packs: packs, all: per * packs };
}

function changeList() {
  const add = [], rem = [], chg = [];
  state.rows.forEach(r => {
    if (r.added && !r.removed) add.push("加 " + r.name + " " + fmtG(r.g) + "g");
    else if (r.removed && !r.added) rem.push("去 " + r.name);
    else if (!r.removed && Math.abs(Number(r.g) - Number(r.base)) > 0.001) {
      chg.push(r.name + " " + fmtG(r.base) + "g→" + fmtG(r.g) + "g");
    }
  });
  return { add: add, rem: rem, chg: chg };
}

function disChips(rec, limit) {
  if (!rec || !rec.dis.length) return "";
  const shown = rec.dis.slice(0, limit || 10);
  let html = '<div class="dchips">' + shown.map(d => {
    const kr = d.split("(")[0];
    return '<button class="dchip" data-dis="' + esc(kr) + '">' + esc(d) + '</button>';
  }).join("") + (rec.dis.length > shown.length ? '<span class="dmore">외 ' + (rec.dis.length - shown.length) + '개</span>' : "") + '</div>';
  return html;
}

function renderDetail() {
  const g = state.group;
  const el = $("#detail");
  if (!g) {
    el.innerHTML = '<div class="empty"><div class="emark">東醫寶鑑</div>' +
      '<h2>처방을 선택하세요</h2><p>왼쪽에서 처방명·병증·약재로 검색하면 처방이 열립니다.<br>' +
      '동의보감 출전 ' + TOTAL_RECORDS.toLocaleString() + '방을 모두 담았고, 그중 ' + CORE_COUNT + '방은 원문·해석과 정밀 용량이 함께 있습니다.</p></div>';
    return;
  }
  const rec = currentRec();
  const core = g.core;
  const isCore = state.vi < 0 && !!core;
  const t = totals();
  const fav = state.favs.indexOf(g.n) >= 0;
  const variants = variantList();
  const est = !isCore;

  /* 변형 탭 */
  let tabs = "";
  if (variants.length > 1) {
    tabs = '<div class="vtabs"><span class="vlabel">보기</span>' + variants.map(vi => {
      const label = vi < 0 ? "원문 정본" : ("KTKP " + (g.recs[vi].v || "기본"));
      const on = vi === state.vi ? " on" : "";
      return '<button class="vtab' + on + '" data-vi="' + vi + '">' + esc(label) + '</button>';
    }).join("") + '</div>';
  }

  const srcLine = isCore
    ? (core.src ? "원방 " + core.src : "")
    : (rec && rec.books ? "원방 " + rec.books.replace(/,/g, " · ") : "");
  const posLine = isCore ? (core.pos || "") : "";

  /* 약재 표 */
  let rowsHtml = state.rows.map((r, i) => {
    const cls = ["hrow"];
    if (r.removed) cls.push("removed");
    if (r.added) cls.push("added");
    if (!r.added && !r.removed && Math.abs(Number(r.g) - Number(r.base)) > 0.001) cls.push("changed");
    const total = (Number(r.g) || 0) * t.packs;
    return '<tr class="' + cls.join(" ") + '" data-i="' + i + '">' +
      '<td class="c-name"><span class="hn">' + esc(r.name) + '</span>' +
      (r.hj ? '<span class="hj">' + esc(r.hj) + '</span>' : '') +
      (r.added ? '<span class="tag add">加</span>' : '') +
      (r.merged ? '<span class="tag merge">合</span>' : '') +
      '</td>' +
      '<td class="c-dose">' +
      '<div class="stepper">' +
      '<button class="mini" data-act="dec" data-i="' + i + '" aria-label="줄이기">－</button>' +
      '<input class="dinput" type="number" step="0.25" min="0" value="' + fmtG(r.g) + '" data-i="' + i + '" ' + (r.removed ? "disabled" : "") + '>' +
      '<span class="u">g</span>' +
      '<button class="mini" data-act="inc" data-i="' + i + '" aria-label="늘리기">＋</button>' +
      '</div>' +
      '<div class="jeon">' + jeonText(r.g, r.name) + '</div>' +
      '</td>' +
      '<td class="c-total">' + (r.removed ? "—" : fmtG(Math.round(total * 10) / 10) + " g") + '</td>' +
      '<td class="c-act"><button class="act ' + (r.removed ? "undo" : "") + '" data-act="toggle" data-i="' + i + '">' +
      (r.removed ? "복구" : "去") + '</button></td>' +
      '</tr>';
  }).join("");

  const ch = changeList();
  const summaryItems = [].concat(ch.add, ch.chg, ch.rem, state.combined ? ["합방 " + state.combined.n] : []);
  const hasChange = summaryItems.length > 0;

  const indBox = isCore
    ? '<div class="indbox"><div><b>주치</b><span>' + esc(core.ind) + '</span></div>' +
      (core.use ? '<div><b>임상 활용</b><span>' + esc(core.use) + '</span></div>' : '') +
      (core.rel ? '<div><b>방의 관계</b><span>' + esc(core.rel) + '</span></div>' : '') +
      (rec ? '<div><b>병증</b><span>' + disChips(rec, 10) + '</span></div>' : '') +
      '</div>'
    : '<div class="indbox">' +
      (rec && rec.dis.length
        ? '<div><b>주치병증</b><span>' + disChips(rec, 12) + '</span></div>'
        : '<div><b>주치</b><span class="muted">병증 정보가 등록되지 않은 처방입니다.</span></div>') +
      '<div><b>출전</b><span>『동의보감』(1613)' + (srcLine ? " · " + esc(srcLine) : "") + '</span></div>' +
      (rec ? '<div><b>처방코드</b><span>KTKP ' + esc(rec.id) + ' · <a class="ktkp" href="' + ktkpUrl(rec.id) + '" target="_blank" rel="noopener">원문·용량 보기 ↗</a></span></div>' : '') +
      '</div>';

  el.innerHTML =
    '<div class="dhead">' +
      '<div class="dtitle"><h2>' + esc(g.n) + ' <span class="hanja">' + esc(g.h) + '</span></h2>' +
      '<div class="meta">' + (isCore ? '<span class="pill core">주요 상용방 · 원문 완비</span>' : '<span class="pill">동의보감 ' + esc(g.form) + '</span>') +
      (posLine ? '<span class="pill lite">' + esc(posLine) + '</span>' : '') + esc(srcLine) + '</div></div>' +
      '<button class="fav' + (fav ? " on" : "") + '" id="favBtn" title="즐겨찾기">★</button>' +
    '</div>' +
    tabs +
    indBox +

    (isCore && core.originalText ?
      '<div class="origin">' +
        '<div class="ohead"><h3>원전 원문<em>原文</em></h3>' +
          (core.source ? '<span class="osrc">' + esc(core.source) + '</span>' : '') + '</div>' +
        '<div class="ogrid">' +
          '<div class="otext">' + esc(core.originalText) + '</div>' +
          (core.translation ? '<div class="otrans"><span class="olabel">해석</span>' + esc(core.translation) + '</div>' : '') +
        '</div>' +
        (core.srcNote ? '<p class="onote">' + esc(core.srcNote) + '</p>' : '') +
      '</div>'
      : '') +

    (est && state.rows.length ? '<p class="estnote">이 처방의 구성 약재와 분량은 공공데이터에 용량이 없어 <b>본초별 상용 1첩량으로 채운 참고값</b>입니다. 조제 전 KTKP 원문에서 분량과 조제법을 확인하세요.</p>' : '') +

    '<div class="wb">' +
      '<div class="wbhead">' +
        '<h3>약재 <span class="cnt">' + (state.rows.length ? activeRows().length + '味' : '미등록') + '</span>' + (est && state.rows.length ? '<span class="esttag">분량 참고값</span>' : '') + '</h3>' +
        '<div class="packs">' +
          '<label for="packs">첩수</label>' +
          '<button class="mini" data-act="pack-dec">－</button>' +
          '<input id="packs" type="number" min="1" max="200" value="' + t.packs + '">' +
          '<button class="mini" data-act="pack-inc">＋</button>' +
          '<div class="quick">' + [10, 20, 30, 40].map(p => '<button data-act="pack-set" data-p="' + p + '"' + (p === t.packs ? ' class="on"' : '') + '>' + p + '</button>').join("") + '</div>' +
        '</div>' +
      '</div>' +
      (state.rows.length
        ? '<table class="htable"><thead><tr><th class="c-name">약재</th><th class="c-dose">1첩 용량</th><th class="c-total">' + t.packs + '첩 총량</th><th class="c-act">가감</th></tr></thead>' +
          '<tbody>' + rowsHtml + '</tbody></table>'
        : '<p class="noherb">이 처방은 공공데이터에 구성 약재가 등록되어 있지 않습니다. 아래 <b>약재 더하기</b>로 직접 구성하거나 KTKP 원문을 확인하세요.</p>') +

      '<div class="addline">' +
        '<span class="addlabel">약재 더하기</span>' +
        '<div class="acbox"><input id="addHerb" type="text" placeholder="본초 이름 (예: 황기, 천궁)" autocomplete="off">' +
        '<div class="suggest" id="addSuggest" hidden></div></div>' +
        '<button class="ghost" id="resetBtn">원방으로</button>' +
      '</div>' +

      '<div class="addline">' +
        '<span class="addlabel">합방</span>' +
        '<div class="acbox"><input id="addFormula" type="text" placeholder="더할 처방 (예: 이진탕, 사물탕)" autocomplete="off">' +
        '<div class="suggest" id="formulaSuggest" hidden></div></div>' +
        (state.combined ? '<span class="combined">' + esc(state.combined.n) + ' 합방됨 <button class="linkbtn" id="uncombine">해제</button></span>' : '<span class="hint">중복 약재는 많은 쪽 용량</span>') +
      '</div>' +
    '</div>' +

    '<div class="sum' + (hasChange ? " on" : "") + '">' +
      '<div class="sumhead"><b>가감 요약</b>' + (hasChange ? '<button class="linkbtn" id="copyBtn">요약 복사</button>' : '') + '</div>' +
      (hasChange ? '<p>' + summaryItems.map(s => '<span class="sitem">' + esc(s) + '</span>').join(" ") + '</p>'
        : '<p class="muted">원방 그대로입니다. 약재를 去하거나 ＋로 용량을 조절해 보세요.</p>') +
      ((isCore && core.note) ? '<div class="noteline">' + esc(core.note) + '</div>' : '') +
    '</div>' +

    '<div class="calc">' +
      '<div class="calcnum"><span class="big">' + fmtWeight(t.per) + '</span><em>1첩</em></div>' +
      '<div class="calcnum"><span class="big">' + fmtWeight(t.all) + '</span><em>' + t.packs + '첩 총량</em></div>' +
      '<div class="calcnum"><span class="big">' + fmtWeight(t.per) + '</span><em>1팩</em></div>' +
      '<button class="primary" id="printBtn">조제지 미리보기 · 인쇄</button>' +
    '</div>' +

    '<p class="foot">용량은 1첩 기준이며 1전=3.75g으로 환산해 표기했습니다.' + ((est && state.rows.length) ? ' 이 처방의 분량은 본초 상용량으로 채운 참고값입니다.' : '') +
    ' 원전·KTKP 대조와 환자 상태에 따른 가감은 원장의 판단으로 정하십시오.</p>';

  bindDetail();
}

/* ---------- 상세 이벤트 ---------- */
function bindDetail() {
  const el = $("#detail");

  const fav = $("#favBtn");
  if (fav) fav.onclick = () => {
    const n = state.group.n, i = state.favs.indexOf(n);
    if (i >= 0) state.favs.splice(i, 1); else state.favs.push(n);
    saveFavs(); renderList(false); renderDetail(); toast(i >= 0 ? "즐겨찾기에서 뺐습니다" : "즐겨찾기에 담았습니다");
  };

  $$(".vtab", el).forEach(b => {
    b.onclick = () => {
      state.vi = Number(b.dataset.vi);
      state.combined = null;
      loadRows();
      renderDetail();
      if (window.innerWidth < 860) el.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  });

  $$(".dchip", el).forEach(b => {
    b.onclick = () => {
      const q = b.dataset.dis;
      $("#q").value = q;
      state.q = q;
      renderList(true);
      const side = $(".side");
      if (side && window.innerWidth < 860) side.scrollIntoView({ behavior: "smooth", block: "start" });
      toast("「" + q + "」 병증 처방을 찾았습니다");
    };
  });

  $$("[data-act]", el).forEach(b => {
    b.onclick = () => {
      const act = b.dataset.act;
      const i = Number(b.dataset.i);
      if (act === "dec" || act === "inc") {
        const r = state.rows[i];
        const step = 0.5;
        r.g = Math.max(0, Math.round(((Number(r.g) || 0) + (act === "inc" ? step : -step)) * 100) / 100);
        renderDetail();
      } else if (act === "toggle") {
        const row = state.rows[i];
        if (row.added) { state.rows.splice(i, 1); }
        else row.removed = !row.removed;
        renderDetail();
      } else if (act === "pack-dec" || act === "pack-inc") {
        state.packs = Math.min(200, Math.max(1, (Number(state.packs) || 1) + (act === "pack-inc" ? 1 : -1)));
        renderDetail();
      } else if (act === "pack-set") {
        state.packs = Number(b.dataset.p);
        renderDetail();
      }
    };
  });

  $$(".dinput", el).forEach(inp => {
    inp.onchange = () => {
      const r = state.rows[Number(inp.dataset.i)];
      let v = Number(inp.value);
      if (!isFinite(v) || v < 0) v = 0;
      r.g = Math.round(v * 100) / 100;
      renderDetail();
    };
    inp.onkeydown = ev => { if (ev.key === "Enter") inp.blur(); };
    inp.onfocus = () => inp.select();
  });

  const packs = $("#packs", el);
  if (packs) {
    packs.onchange = () => {
      state.packs = Math.min(200, Math.max(1, Number(packs.value) || 1));
      renderDetail();
    };
  }

  const reset = $("#resetBtn");
  if (reset) reset.onclick = () => {
    loadRows();
    state.combined = null;
    renderDetail(); toast("원방으로 되돌렸습니다");
  };

  const unc = $("#uncombine");
  if (unc) unc.onclick = () => {
    state.rows = state.rows.filter(r => !(r.added && r.merged));
    state.rows.forEach(r => r.merged = false);
    state.combined = null;
    renderDetail(); toast("합방을 풀었습니다");
  };

  setupAddHerb();
  setupCombine();

  const copy = $("#copyBtn");
  if (copy) copy.onclick = () => copySummary();

  const pb = $("#printBtn");
  if (pb) pb.onclick = openPrint;
}

/* ---------- 약재 추가 (기존 191종 + 전수 약재) ---------- */
function herbPool() {
  const pool = HERBS.map(h => ({ n: h[0], h: h[1], cat: h[2], dose: h[3] }));
  const known = {};
  pool.forEach(p => { known[p.n] = 1; });
  HERBD.forEach(x => { if (!known[x.n]) { known[x.n] = 1; pool.push({ n: x.n, h: x.h, cat: "수록 본초", dose: 3.75 }); } });
  return pool;
}
let POOL = null;

function setupAddHerb() {
  const input = $("#addHerb"), box = $("#addSuggest");
  if (!input) return;
  if (!POOL) POOL = herbPool();
  const show = () => {
    const q = input.value.trim();
    if (!q) { box.hidden = true; return; }
    const ql = q.toLowerCase();
    const hit = POOL.filter(h => (h.n + h.h + h.cat).toLowerCase().indexOf(ql) >= 0).slice(0, 8);
    if (!hit.length) { box.innerHTML = '<div class="sitem none">없는 본초입니다</div>'; box.hidden = false; return; }
    box.innerHTML = hit.map(h => '<div class="sitem" data-herb="' + esc(h.n) + '"><b>' + esc(h.n) + '</b><span>' + esc(h.h) + '</span><em>' + esc(h.cat) + ' · 기본 ' + fmtG(h.dose) + 'g</em></div>').join("");
    box.hidden = false;
  };
  input.oninput = show;
  input.onfocus = show;
  input.onkeydown = ev => {
    if (ev.key === "Enter") {
      const first = box.querySelector("[data-herb]");
      if (first) { addHerb(first.dataset.herb); }
    } else if (ev.key === "Escape") { box.hidden = true; }
  };
  box.onclick = ev => {
    const it = ev.target.closest("[data-herb]");
    if (it) addHerb(it.dataset.herb);
  };
}
function addHerb(name) {
  let dose = 4;
  let hj = hanjaOf(name);
  if (HERB[name]) dose = HERB[name].dose;
  else {
    const p = (POOL || []).find(x => x.n === name);
    if (p) dose = p.dose;
  }
  const exist = state.rows.find(r => r.name === name && !r.removed);
  if (exist) { toast("이미 들어 있는 약재입니다"); return; }
  const removedOne = state.rows.find(r => r.name === name && r.removed);
  if (removedOne) { removedOne.removed = false; removedOne.g = dose; }
  else state.rows.push({ name: name, hj: hj, g: dose, base: dose, added: true, removed: false, merged: false });
  renderDetail();
  toast("加 " + name + " " + fmtG(dose) + "g");
}

/* ---------- 합방 (처방군 기준) ---------- */
function setupCombine() {
  const input = $("#addFormula"), box = $("#formulaSuggest");
  if (!input) return;
  const cur = state.group ? state.group.n : "";
  const show = () => {
    const q = input.value.trim();
    if (!q) { box.hidden = true; return; }
    const ql = q.replace(/\s+/g, "").toLowerCase();
    const hit = [];
    for (let i = 0; i < GROUPS.length && hit.length < 8; i++) {
      const g = GROUPS[i];
      if (g.n === cur) continue;
      if ((g.n + g.h).replace(/\s+/g, "").toLowerCase().indexOf(ql) >= 0 && g.recs.length + (g.core ? 1 : 0)) hit.push(g);
    }
    if (!hit.length) { box.innerHTML = '<div class="sitem none">없는 처방입니다</div>'; box.hidden = false; return; }
    box.innerHTML = hit.map(g => '<div class="sitem" data-formula="' + esc(g.n) + '"><b>' + esc(g.n) + '</b><span>' + esc(g.h) + '</span><em>' + g.hcount + '味' + (g.core ? ' · 주요' : '') + '</em></div>').join("");
    box.hidden = false;
  };
  input.oninput = show;
  input.onfocus = show;
  input.onkeydown = ev => {
    if (ev.key === "Enter") {
      const first = box.querySelector("[data-formula]");
      if (first) { combine(first.dataset.formula); }
    } else if (ev.key === "Escape") { box.hidden = true; }
  };
  box.onclick = ev => {
    const it = ev.target.closest("[data-formula]");
    if (it) combine(it.dataset.formula);
  };
}
function combine(name) {
  const g = BY[name];
  if (!g) return;
  const ref = g.core ? g.core.herbs : (g.recs[0] ? g.recs[0].herbs.map(x => [x.n, x.g]) : []);
  if (!ref.length) { toast(g.n + "은 구성 약재가 없어 합방할 수 없습니다"); return; }
  let mergedCount = 0;
  ref.forEach(([n, gm]) => {
    const row = state.rows.find(r => r.name === n && !r.removed);
    if (row) {
      if (gm > Number(row.g)) row.g = gm;
      row.merged = true; mergedCount++;
    } else {
      state.rows.push({ name: n, hj: hanjaOf(n), g: gm, base: gm, added: true, merged: true, removed: false });
    }
  });
  state.combined = { n: g.n };
  renderDetail();
  toast(g.n + " 합방 · 중복 " + mergedCount + "味");
}

/* ---------- 요약 복사 ---------- */
function copySummary() {
  const g = state.group, t = totals(), ch = changeList();
  const isCore = state.vi < 0 && g.core;
  const lines = [];
  lines.push("[" + g.n + " " + g.h + ((state.vi >= 0 && g.recs.length > 1) ? " " + variLabel(g.recs[state.vi]) : "") + " · " + t.packs + "첩]");
  lines.push("출전: 동의보감" + (isCore ? " " + (g.core.pos || "") + (g.core.src ? " / 원방 " + g.core.src : "") : ""));
  activeRows().forEach(r => {
    lines.push(r.name + " " + fmtG(r.g) + "g(" + jeonText(r.g, r.name) + ") ×" + t.packs + " = " + fmtG(Math.round(r.g * t.packs * 10) / 10) + "g");
  });
  lines.push("1첩 " + fmtG(t.per) + "g · 총 " + fmtG(t.all) + "g");
  if (!isCore) lines.push("※ 분량은 본초 상용량 기준 참고값 — 원문 확인");
  const s = [].concat(ch.add, ch.chg, ch.rem, state.combined ? ["합방 " + state.combined.n] : []);
  if (s.length) lines.push("가감: " + s.join(" / "));
  const text = lines.join("\n");
  const done = () => toast("가감 요약을 복사했습니다");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
  } else fallbackCopy(text, done);
}
function fallbackCopy(text, done) {
  const ta = document.createElement("textarea");
  ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta); ta.select();
  try { document.execCommand("copy"); done(); } catch (e) { toast("복사할 수 없습니다"); }
  document.body.removeChild(ta);
}

/* ---------- 조제지 ---------- */
function openPrint() {
  const g = state.group, t = totals(), ch = changeList();
  const isCore = state.vi < 0 && g.core;
  const rec = currentRec();
  const s = [].concat(ch.add, ch.chg, ch.rem);
  const rows = activeRows();
  const today = new Date();
  const dstr = today.getFullYear() + "년 " + (today.getMonth() + 1) + "월 " + today.getDate() + "일";
  const vtag = (state.vi >= 0 && g.recs.length > 1) ? " " + variLabel(g.recs[state.vi]) : "";
  const srcText = isCore
    ? ("『동의보감』" + (g.core.pos ? " " + g.core.pos : "") + (g.core.src ? " · 원방 " + g.core.src : ""))
    : ("『동의보감』(1613)" + (rec && rec.books ? " · 원방 " + rec.books.replace(/,/g, " · ") : "") + (rec ? " · KTKP " + rec.id : ""));
  const indText = isCore ? g.core.ind : (rec && rec.dis.length ? rec.dis.slice(0, 4).join(" · ") : "");

  const html =
    '<div class="sheet" id="sheet">' +
      '<div class="s-head"><div class="s-clinic">한약 조제지</div>' +
      '<div class="s-brand">가온나래 동의보감</div></div>' +
      '<table class="s-info">' +
      '<tr><th>처방</th><td class="wide">' + esc(g.n + vtag) + ' <span class="hj">' + esc(g.h) + '</span></td><th>첩수</th><td>' + t.packs + '첩</td></tr>' +
      '<tr><th>출전</th><td colspan="3">' + esc(srcText) + '</td></tr>' +
      (indText ? '<tr><th>주치</th><td colspan="3" class="small">' + esc(indText) + '</td></tr>' : '') +
      '<tr><th>환자</th><td></td><th>조제일</th><td>' + dstr + '</td></tr>' +
      '</table>' +
      '<table class="s-herbs"><thead><tr><th>약재</th><th>1첩</th><th>' + t.packs + '첩 총량</th></tr></thead><tbody>' +
      (rows.length ? rows.map(r => '<tr><td>' + esc(r.name) + ' <span class="hj">' + esc(r.hj || hanjaOf(r.name)) + '</span></td><td class="num">' + fmtG(r.g) + ' g</td><td class="num">' + fmtG(Math.round(r.g * t.packs * 10) / 10) + ' g</td></tr>').join("")
        : '<tr><td colspan="3" class="s-none">구성 약재가 공공데이터에 등록되지 않은 처방입니다. KTKP 원문을 확인해 직접 적으십시오.</td></tr>') +
      '</tbody><tfoot><tr><td>합계</td><td class="num">' + fmtG(t.per) + ' g</td><td class="num">' + fmtG(t.all) + ' g</td></tr></tfoot></table>' +
      (s.length ? '<div class="s-change"><b>가감</b> ' + esc(s.join(" · ")) + '</div>' : '') +
      ((isCore && g.core.note) ? '<div class="s-note"><b>복용·조제</b> ' + esc(g.core.note) + '</div>' : '') +
      (!isCore && rows.length ? '<div class="s-note"><b>분량</b> 본초별 상용 1첩량으로 채운 참고값입니다. 조제 전 KTKP 원문의 분량·조제법을 확인하십시오.</div>' : '') +
      '<div class="s-sign">조제자 ______________　　확인 ______________</div>' +
    '</div>';

  $("#overlay").hidden = false;
  $("#sheetWrap").innerHTML = html +
    '<div class="overlay-actions"><button class="primary" id="doPrint">인쇄하기</button><button class="ghost" id="closeOverlay">닫기</button></div>';
  document.body.classList.add("lock");

  $("#doPrint").onclick = () => { window.print(); };
  $("#closeOverlay").onclick = closeOverlay;
}
function closeOverlay() {
  $("#overlay").hidden = true;
  document.body.classList.remove("lock");
}

/* ---------- 초기화 ---------- */
function init() {
  $("#statFormulas").textContent = TOTAL_RECORDS.toLocaleString();
  $("#statHerbs").textContent = HERBS.length;
  const coreStat = $("#statCore");
  if (coreStat) coreStat.textContent = CORE_COUNT;

  const filters = [
    ["all", "전체"],
    ["core", "주요 상용방"],
    ["탕", "탕"],
    ["산", "산"],
    ["환", "환"],
    ["고단", "고·단"],
    ["기타", "기타"]
  ].filter(([k]) => k === "all" || k === "core" || k === "고단" || FORM_COUNT[k]);
  $("#filters").innerHTML = filters.map(([k, label]) =>
    '<button class="chip' + (k === "all" ? " on" : "") + '" data-filter="' + k + '">' + label + '</button>').join("");
  $("#filters").onclick = e => {
    const b = e.target.closest("[data-filter]");
    if (!b) return;
    state.filter = b.dataset.filter;
    $$("#filters .chip").forEach(c => c.classList.toggle("on", c === b));
    renderList(true);
  };

  const q = $("#q");
  let timer;
  q.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = q.value; renderList(true); }, 120);
  };
  q.onkeydown = e => { if (e.key === "Escape") { q.value = ""; state.q = ""; renderList(true); } };
  $("#qClear").onclick = () => { q.value = ""; state.q = ""; renderList(true); q.focus(); };

  $("#list").onclick = e => {
    const li = e.target.closest(".fitem");
    if (li) selectGroup(li.dataset.name);
  };

  $("#favOnly").onclick = () => {
    state.favOnly = !state.favOnly;
    $("#favOnly").classList.toggle("on", state.favOnly);
    renderList(true);
  };

  $("#overlay").onclick = e => { if (e.target.id === "overlay") closeOverlay(); };
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !$("#overlay").hidden) closeOverlay();
  });
  document.addEventListener("click", e => {
    if (!e.target.closest(".acbox")) {
      const a = $("#addSuggest"), f = $("#formulaSuggest");
      if (a) a.hidden = true;
      if (f) f.hidden = true;
    }
  });

  renderList(true);
  let last = null;
  try { last = localStorage.getItem(LS_LAST); } catch (e) {}
  const start = (last && BY[last]) ? last : "보중익기탕";
  if (BY[start]) selectGroup(start);
  else renderDetail();
}

document.addEventListener("DOMContentLoaded", init);
