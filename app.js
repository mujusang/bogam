/* ============================================================
   가온나래 동의보감 — 처방·약재 가감 워크벤치
   ============================================================ */
"use strict";

const JEON = 3.75;            // 1전 = 3.75g
const BUN = 0.375;            // 1푼 = 0.375g
const DEFAULT_PACKS = 20;
const LS_FAV = "bogam.favs.v1";
const LS_LAST = "bogam.last.v1";

const HERB = {};
HERBS.forEach(h => { HERB[h[0]] = { name: h[0], hanja: h[1], cat: h[2], dose: h[3] }; });

const state = {
  q: "",
  filter: "all",
  favOnly: false,
  favs: loadFavs(),
  cur: null,          // formula object
  rows: [],           // 작업 중 약재
  packs: DEFAULT_PACKS,
  combined: null      // 합방한 처방 객체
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
  // 생강·대추·총백·교이는 전/푼 대신 세는 단위로 보여 준다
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
function hanjaOf(name) { return (HERB[name] || {}).hanja || ""; }
function loadFavs() { try { return JSON.parse(localStorage.getItem(LS_FAV) || "[]"); } catch (e) { return []; } }
function saveFavs() { try { localStorage.setItem(LS_FAV, JSON.stringify(state.favs)); } catch (e) {} }
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 1900);
}

/* ---------- 목록 ---------- */
function matches(f, q) {
  if (!q) return true;
  const s = q.replace(/\s+/g, "").toLowerCase();
  const bag = [f.n, f.h, f.pos || "", f.src || "", f.ind || "", f.use || "", (f.tags || []).join("")]
    .concat(f.herbs.map(h => h[0]))
    .concat(f.herbs.map(h => hanjaOf(h[0])))
    .join("").replace(/\s+/g, "").toLowerCase();
  return bag.indexOf(s) >= 0;
}

function renderList() {
  const list = $("#list");
  const q = state.q.trim();
  let arr = FORMULAS.filter(f => matches(f, q));
  if (state.filter !== "all") {
    arr = arr.filter(f => {
      const p = f.pos || "";
      if (state.filter === "else") return !p;
      return p.indexOf(state.filter) === 0;
    });
  }
  if (state.favOnly) arr = arr.filter(f => state.favs.indexOf(f.n) >= 0);

  $("#listMeta").textContent = (q ? "검색 " : "전체 ") + arr.length + "방";
  if (!arr.length) {
    list.innerHTML = '<li class="none">해당하는 처방이 없습니다.<br><span>약재 이름으로도 찾을 수 있습니다.</span></li>';
    return;
  }
  list.innerHTML = arr.map(f => {
    const fav = state.favs.indexOf(f.n) >= 0;
    const active = state.cur && state.cur.n === f.n ? " active" : "";
    return '<li class="fitem' + active + '" data-name="' + esc(f.n) + '">' +
      '<div class="ftop"><span class="fn">' + esc(f.n) + '</span><span class="fh">' + esc(f.h) + '</span>' +
      (fav ? '<span class="fstar">★</span>' : '') + '</div>' +
      '<div class="fsub">' + (f.pos ? esc(f.pos) : (f.out ? "동의보감 외" : "동의보감 수록")) +
      ' · ' + f.herbs.length + '味</div>' +
      '<div class="find">' + esc(shorten(f.ind, 34)) + '</div>' +
      '</li>';
  }).join("");
}
function shorten(s, n) { s = s || ""; return s.length > n ? s.slice(0, n - 1) + "…" : s; }

/* ---------- 처방 선택 ---------- */
function selectFormula(name) {
  const f = FORMULAS.find(x => x.n === name);
  if (!f) return;
  state.cur = f;
  state.combined = null;
  state.rows = f.herbs.map(([n, g]) => ({
    name: n, g: g, base: g, removed: false, added: false, merged: false
  }));
  renderList();
  renderDetail();
  if (window.innerWidth < 900) {
    const d = $("#detail");
    if (d) d.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  try { localStorage.setItem(LS_LAST, name); } catch (e) {}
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

function renderDetail() {
  const f = state.cur;
  const el = $("#detail");
  if (!f) {
    el.innerHTML = '<div class="empty"><div class="emark">東醫寶鑑</div>' +
      '<h2>처방을 선택하세요</h2><p>왼쪽에서 처방명·병증·약재로 검색하면 처방이 열립니다.<br>' +
      '약재를 빼거나 더하고, 용량을 조절하면 첩수에 맞춰 조제지까지 바로 정리됩니다.</p></div>';
    return;
  }
  const t = totals();
  const fav = state.favs.indexOf(f.n) >= 0;
  const srcLine = "『동의보감』" + (f.pos ? " " + f.pos : (f.out ? "" : " 수록")) +
    (f.src ? " · 원방 " + f.src : "");

  let rowsHtml = state.rows.map((r, i) => {
    const hj = hanjaOf(r.name);
    const cls = ["hrow"];
    if (r.removed) cls.push("removed");
    if (r.added) cls.push("added");
    if (!r.added && !r.removed && Math.abs(Number(r.g) - Number(r.base)) > 0.001) cls.push("changed");
    const total = (Number(r.g) || 0) * t.packs;
    return '<tr class="' + cls.join(" ") + '" data-i="' + i + '">' +
      '<td class="c-name"><span class="hn">' + esc(r.name) + '</span>' +
      (hj ? '<span class="hj">' + esc(hj) + '</span>' : '') +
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

  el.innerHTML =
    '<div class="dhead">' +
      '<div class="dtitle"><h2>' + esc(f.n) + ' <span class="hanja">' + esc(f.h) + '</span></h2>' +
      '<div class="meta"><span class="pill">' + esc(f.pos || (f.out ? "동의보감 외" : "동의보감")) + '</span>' + esc(srcLine) + '</div></div>' +
      '<button class="fav' + (fav ? " on" : "") + '" id="favBtn" title="즐겨찾기">★</button>' +
    '</div>' +
    '<div class="indbox"><div><b>주치</b><span>' + esc(f.ind) + '</span></div>' +
      (f.use ? '<div><b>임상 활용</b><span>' + esc(f.use) + '</span></div>' : '') +
      (f.rel ? '<div><b>방의 관계</b><span>' + esc(f.rel) + '</span></div>' : '') +
    '</div>' +

    (f.originalText ?
      '<div class="origin">' +
        '<div class="ohead"><h3>원전 원문<em>原文</em></h3>' +
          (f.source ? '<span class="osrc">' + esc(f.source) + '</span>' : '') + '</div>' +
        '<div class="ogrid">' +
          '<div class="otext">' + esc(f.originalText) + '</div>' +
          (f.translation ? '<div class="otrans"><span class="olabel">해석</span>' + esc(f.translation) + '</div>' : '') +
        '</div>' +
        (f.srcNote ? '<p class="onote">' + esc(f.srcNote) + '</p>' : '') +
      '</div>'
      : '') +

    '<div class="wb">' +
      '<div class="wbhead">' +
        '<h3>약재 <span class="cnt">' + activeRows().length + '味</span></h3>' +
        '<div class="packs">' +
          '<label for="packs">첩수</label>' +
          '<button class="mini" data-act="pack-dec">－</button>' +
          '<input id="packs" type="number" min="1" max="200" value="' + t.packs + '">' +
          '<button class="mini" data-act="pack-inc">＋</button>' +
          '<div class="quick">' + [10, 20, 30, 40].map(p => '<button data-act="pack-set" data-p="' + p + '"' + (p === t.packs ? ' class="on"' : '') + '>' + p + '</button>').join("") + '</div>' +
        '</div>' +
      '</div>' +
      '<table class="htable"><thead><tr><th class="c-name">약재</th><th class="c-dose">1첩 용량</th><th class="c-total">' + t.packs + '첩 총량</th><th class="c-act">가감</th></tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody></table>' +

      '<div class="addline">' +
        '<span class="addlabel">약재 더하기</span>' +
        '<div class="acbox"><input id="addHerb" type="text" placeholder="본초 이름 (예: 황기, 천궁)" autocomplete="off">' +
        '<div class="suggest" id="addSuggest" hidden></div></div>' +
        '<button class="ghost" id="resetBtn">원방으로</button>' +
      '</div>' +

      '<div class="addline">' +
        '<span class="addlabel">합방</span>' +
        '<div class="acbox"><input id="addFormula" type="text" placeholder="더할 처방 (예: 이진탕)" autocomplete="off">' +
        '<div class="suggest" id="formulaSuggest" hidden></div></div>' +
        (state.combined ? '<span class="combined">' + esc(state.combined.n) + ' 합방됨 <button class="linkbtn" id="uncombine">해제</button></span>' : '<span class="hint">중복 약재는 많은 쪽 용량</span>') +
      '</div>' +
    '</div>' +

    '<div class="sum' + (hasChange ? " on" : "") + '">' +
      '<div class="sumhead"><b>가감 요약</b>' + (hasChange ? '<button class="linkbtn" id="copyBtn">요약 복사</button>' : '') + '</div>' +
      (hasChange ? '<p>' + summaryItems.map(s => '<span class="sitem">' + esc(s) + '</span>').join(" ") + '</p>'
        : '<p class="muted">원방 그대로입니다. 약재를 去하거나 ＋로 용량을 조절해 보세요.</p>') +
      (f.note ? '<div class="noteline">' + esc(f.note) + '</div>' : '') +
    '</div>' +

    '<div class="calc">' +
      '<div class="calcnum"><span class="big">' + fmtWeight(t.per) + '</span><em>1첩</em></div>' +
      '<div class="calcnum"><span class="big">' + fmtWeight(t.all) + '</span><em>' + t.packs + '첩 총량</em></div>' +
      '<div class="calcnum"><span class="big">' + fmtWeight(t.per) + '</span><em>1팩</em></div>' +
      '<button class="primary" id="printBtn">조제지 미리보기 · 인쇄</button>' +
    '</div>' +

    '<p class="foot">용량은 1첩 기준이며 1전=3.75g으로 환산해 표기했습니다. 원전·처방집 대조와 환자 상태에 따른 가감은 원장의 판단으로 정하십시오.</p>';

  bindDetail();
}

/* ---------- 상세 이벤트 ---------- */
function bindDetail() {
  const el = $("#detail");

  const fav = $("#favBtn");
  if (fav) fav.onclick = () => {
    const n = state.cur.n, i = state.favs.indexOf(n);
    if (i >= 0) state.favs.splice(i, 1); else state.favs.push(n);
    saveFavs(); renderList(); renderDetail(); toast(i >= 0 ? "즐겨찾기에서 뺐습니다" : "즐겨찾기에 담았습니다");
  };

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
        if (row.added) { state.rows.splice(i, 1); }   // 더했던 약재는 去하면 목록에서 뺀다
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
    state.rows = state.cur.herbs.map(([n, g]) => ({ name: n, g: g, base: g, removed: false, added: false, merged: false }));
    state.combined = null;
    renderDetail(); toast("원방으로 되돌렸습니다");
  };

  const unc = $("#uncombine");
  if (unc) unc.onclick = () => { /* 해제: 합방으로 더해진 약재 제거 */ 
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

/* ---------- 약재 추가 ---------- */
function setupAddHerb() {
  const input = $("#addHerb"), box = $("#addSuggest");
  if (!input) return;
  const show = () => {
    const q = input.value.trim();
    if (!q) { box.hidden = true; return; }
    const ql = q.toLowerCase();
    const hit = HERBS.filter(h => (h[0] + h[1] + h[2]).toLowerCase().indexOf(ql) >= 0).slice(0, 8);
    if (!hit.length) { box.innerHTML = '<div class="sitem none">없는 본초입니다</div>'; box.hidden = false; return; }
    box.innerHTML = hit.map(h => '<div class="sitem" data-herb="' + esc(h[0]) + '"><b>' + esc(h[0]) + '</b><span>' + esc(h[1]) + '</span><em>' + esc(h[2]) + ' · 기본 ' + fmtG(h[3]) + 'g</em></div>').join("");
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
  const info = HERB[name];
  const dose = info ? info.dose : 4;
  const exist = state.rows.find(r => r.name === name && !r.removed);
  if (exist) { toast("이미 들어 있는 약재입니다"); return; }
  const removedOne = state.rows.find(r => r.name === name && r.removed);
  if (removedOne) { removedOne.removed = false; removedOne.g = dose; }
  else state.rows.push({ name: name, g: dose, base: dose, added: true, removed: false, merged: false });
  renderDetail();
  toast("加 " + name + " " + fmtG(dose) + "g");
}

/* ---------- 합방 ---------- */
function setupCombine() {
  const input = $("#addFormula"), box = $("#formulaSuggest");
  if (!input) return;
  const show = () => {
    const q = input.value.trim();
    if (!q) { box.hidden = true; return; }
    const ql = q.replace(/\s+/g, "").toLowerCase();
    const hit = FORMULAS.filter(f => f.n !== state.cur.n &&
      (f.n + f.h).replace(/\s+/g, "").toLowerCase().indexOf(ql) >= 0).slice(0, 8);
    if (!hit.length) { box.innerHTML = '<div class="sitem none">없는 처방입니다</div>'; box.hidden = false; return; }
    box.innerHTML = hit.map(f => '<div class="sitem" data-formula="' + esc(f.n) + '"><b>' + esc(f.n) + '</b><span>' + esc(f.h) + '</span><em>' + f.herbs.length + '味</em></div>').join("");
    box.hidden = false;
  };
  input.oninput = show;
  input.onfocus = show;
  input.onkeydown = ev => {
    if (ev.key === "Enter") {
      const first = box.querySelector("[data-formula]");
      if (first) combine(first.dataset.formula);
    } else if (ev.key === "Escape") { box.hidden = true; }
  };
  box.onclick = ev => {
    const it = ev.target.closest("[data-formula]");
    if (it) combine(it.dataset.formula);
  };
}
function combine(name) {
  const f = FORMULAS.find(x => x.n === name);
  if (!f) return;
  let mergedCount = 0;
  f.herbs.forEach(([n, g]) => {
    const row = state.rows.find(r => r.name === n && !r.removed);
    if (row) {
      if (g > Number(row.g)) row.g = g;
      row.merged = true; mergedCount++;
    } else {
      state.rows.push({ name: n, g: g, base: g, added: true, merged: true, removed: false });
    }
  });
  state.combined = f;
  renderDetail();
  toast(f.n + " 합방 · 중복 " + mergedCount + "味");
}

/* ---------- 요약 복사 ---------- */
function copySummary() {
  const f = state.cur, t = totals(), ch = changeList();
  const lines = [];
  lines.push("[" + f.n + " " + f.h + " · " + t.packs + "첩]");
  (f.pos || "동의보감") && lines.push("출전: 동의보감 " + (f.pos || "") + (f.src ? " / 원방 " + f.src : ""));
  activeRows().forEach(r => {
    lines.push(r.name + " " + fmtG(r.g) + "g(" + jeonText(r.g, r.name) + ") ×" + t.packs + " = " + fmtG(Math.round(r.g * t.packs * 10) / 10) + "g");
  });
  lines.push("1첩 " + fmtG(t.per) + "g · 총 " + fmtG(t.all) + "g");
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
  const f = state.cur, t = totals(), ch = changeList();
  const s = [].concat(ch.add, ch.chg, ch.rem);
  const rows = activeRows();
  const today = new Date();
  const dstr = today.getFullYear() + "년 " + (today.getMonth() + 1) + "월 " + today.getDate() + "일";

  const html =
    '<div class="sheet" id="sheet">' +
      '<div class="s-head"><div class="s-clinic">한약 조제지</div>' +
      '<div class="s-brand">가온나래 동의보감</div></div>' +
      '<table class="s-info">' +
      '<tr><th>처방</th><td class="wide">' + esc(f.n) + ' <span class="hj">' + esc(f.h) + '</span></td><th>첩수</th><td>' + t.packs + '첩</td></tr>' +
      '<tr><th>출전</th><td colspan="3">' + esc(("『동의보감』" + (f.pos ? " " + f.pos : "") + (f.src ? " · 원방 " + f.src : ""))) + '</td></tr>' +
      '<tr><th>주치</th><td colspan="3" class="small">' + esc(f.ind) + '</td></tr>' +
      '<tr><th>환자</th><td></td><th>조제일</th><td>' + dstr + '</td></tr>' +
      '</table>' +
      '<table class="s-herbs"><thead><tr><th>약재</th><th>1첩</th><th>' + t.packs + '첩 총량</th></tr></thead><tbody>' +
      rows.map(r => '<tr><td>' + esc(r.name) + ' <span class="hj">' + esc(hanjaOf(r.name)) + '</span></td><td class="num">' + fmtG(r.g) + ' g</td><td class="num">' + fmtG(Math.round(r.g * t.packs * 10) / 10) + ' g</td></tr>').join("") +
      '</tbody><tfoot><tr><td>합계</td><td class="num">' + fmtG(t.per) + ' g</td><td class="num">' + fmtG(t.all) + ' g</td></tr></tfoot></table>' +
      (s.length ? '<div class="s-change"><b>가감</b> ' + esc(s.join(" · ")) + '</div>' : '') +
      (f.note ? '<div class="s-note"><b>복용·조제</b> ' + esc(f.note) + '</div>' : '') +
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
  $("#statFormulas").textContent = FORMULAS.length;
  $("#statHerbs").textContent = HERBS.length;

  const filters = [
    ["all", "전체"], ["잡병편", "잡병편"], ["내경편", "내경편"], ["외형편", "외형편"], ["else", "후세방"]
  ];
  $("#filters").innerHTML = filters.map(([k, label]) =>
    '<button class="chip' + (k === "all" ? " on" : "") + '" data-filter="' + k + '">' + label + '</button>').join("");
  $("#filters").onclick = e => {
    const b = e.target.closest("[data-filter]");
    if (!b) return;
    state.filter = b.dataset.filter;
    $$("#filters .chip").forEach(c => c.classList.toggle("on", c === b));
    renderList();
  };

  const q = $("#q");
  let timer;
  q.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = q.value; renderList(); }, 120);
  };
  q.onkeydown = e => { if (e.key === "Escape") { q.value = ""; state.q = ""; renderList(); } };
  $("#qClear").onclick = () => { q.value = ""; state.q = ""; renderList(); q.focus(); };

  $("#list").onclick = e => {
    const li = e.target.closest(".fitem");
    if (li) selectFormula(li.dataset.name);
  };

  $("#favOnly").onclick = () => {
    state.favOnly = !state.favOnly;
    $("#favOnly").classList.toggle("on", state.favOnly);
    renderList();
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

  renderList();
  let last = null;
  try { last = localStorage.getItem(LS_LAST); } catch (e) {}
  const start = (last && FORMULAS.find(f => f.n === last)) ? last : "보중익기탕";
  selectFormula(start);
  renderDetail();
}

document.addEventListener("DOMContentLoaded", init);
