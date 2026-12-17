/**
 * INSTAOrder — MODO MESERO (teléfono)
 * ===================================
 * Rutas:
 *   #/mesero                 Mesas (o selección de mesero si no hay uno)
 *   #/mesero/identificar     Seleccionar / cambiar mesero
 *   #/mesero/mesa/7          Tomar pedido de la mesa 7
 *   #/mesero/mesa/7/resumen  Revisar y enviar a cocina
 *   #/mesero/enviado/ID      Resultado del envío
 *   #/mesero/pedidos         Mis pedidos activos (+ correcciones)
 *
 * Alertas "LISTO PARA SERVIR": capa global (startWaiterAlerts) visible en
 * cualquier pantalla del modo mesero, sólo para el mesero de cada orden.
 *
 * Recordatorio: los precios son REFERENCIALES. Aquí no se suma nada.
 */

import { dataService } from "../firebase-service.js";
import { state, subscribe, activeWaiters, categoryById, can } from "./state.js";
import { go, currentRoute } from "./router.js";
import { appHeader, demoNotice } from "./components.js";
import { submitOrder, outboxEntries, processOutbox } from "./outbox.js";
import {
  getWaiter, setWaiter, getDraft, saveDraft, clearDraft, getDrafts, deviceId, getPrefs, getLastMode,
  getDrinks, addDrinks, removeDrinks,
} from "./store.js";
import { playAlert, vibrate } from "./sound.js";
import { productStatus, checkItems, blockedDialog, optionalNote, productById } from "./availability.js";
import { PROMOS, promoFor, priceFor, basePrice, todayPromoId, restaurantDayKey, syncDraftPromo, promoChipsHtml, confirmPromoChoice,
  REQUEST_TTL_MS, effectiveStatus, promoLabel } from "./promos.js";
import { randomId } from "../firebase-service.js";
import {
  $, $$, esc, toast, dialog, confirmDialog, tableLabel, fmtRefPrice, fmtTime, orderLabel,
  isExternal, orderTitle, PLATFORM_LABELS,
} from "./ui.js";

const QUICK_NOTES = ["Sin cebolla", "Salsa aparte", "Extra picante", "Sin guacamole", "Bien cocido", "Separar en dos platos", "Sin queso", "Para llevar"];
const QUICK_GENERAL = ["⚠️ Alergia: ", "Servir todo junto", "Niño en la mesa", "Urgente"];

export const TABLE_STATES = {
  available: { label: "Disponible", cls: "st-available" },
  pending: { label: "Pendiente de enviar", cls: "st-pending" },
  sent: { label: "Enviada a cocina", cls: "st-sent" },
  preparing: { label: "En preparación", cls: "st-preparing" },
  ready: { label: "Lista para servir", cls: "st-ready" },
};

const ORDER_STATUS = {
  NEW: { label: "Enviada a cocina", cls: "st-sent" },
  ACCEPTED: { label: "En preparación", cls: "st-preparing" },
  COMPLETED: { label: "Lista para servir", cls: "st-ready" },
};

/* ------------------------------------------------------------------ */
/* Bebidas: se quedan con el mesero (no van a cocina)                  */
/* ------------------------------------------------------------------ */

/**
 * true si el producto pertenece a una categoría marcada para el mesero
 * (station = "waiter": Bebidas, Cantaritos, Micheladas, Cócteles).
 * Se configura en Configuración › Catálogo.
 */
export function isDrink(item) {
  const prod = state.catalog.products.find((p) => p.id === item.productId);
  const cat = prod ? categoryById(prod.categoryId) : state.catalog.categories.find((c) => c.name === item.category);
  return cat?.station === "waiter";
}

function itemsText(items) {
  return items.map((i) => `${i.quantity}× ${esc(i.productName)}${i.notes ? ` <em>(${esc(i.notes)})</em>` : ""}`).join(" · ");
}

/* ------------------------------------------------------------------ */
/* Estado de las mesas                                                 */
/* ------------------------------------------------------------------ */

/** El estado depende de las órdenes activas, nunca bloquea una mesa. */
export function tableStatus(n) {
  const orders = state.activeOrders.filter((o) => !isExternal(o) && o.tableNumber === n);
  if (orders.some((o) => o.status === "COMPLETED")) return { key: "ready", orders };
  if (orders.some((o) => o.status === "ACCEPTED")) return { key: "preparing", orders };
  if (orders.some((o) => o.status === "NEW")) return { key: "sent", orders };
  const draft = getDraft(n);
  const queued = outboxEntries().some((e) => e.order.tableNumber === n);
  if (queued || (draft && (draft.items?.length || draft.correctionOf))) return { key: "pending", orders };
  return { key: "available", orders };
}

/* ------------------------------------------------------------------ */
/* Pantalla principal del modo mesero                                  */
/* ------------------------------------------------------------------ */

let root = null;
let view = null;
let ui = { category: null, search: "", openNote: null };
let sending = false;

export const WaiterScreen = {
  mount(el, params) {
    if (!can("waiter")) { toast("Tu usuario no tiene el rol de Mesero", "error"); go("inicio", { replace: true }); return; }
    root = el;
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    window.addEventListener("instaorder:promoday", onPromoDay);
    document.addEventListener("visibilitychange", onPromoVisible);
    route(params);
  },
  update(params) {
    if (!root) return;
    if (view === "tables") renderTables();
    else if (view === "orders") renderMyOrders();
    else if (view === "builder") {
      renderTableInfo();
      if (ui.catalogRef !== state.catalog || ui.ingRef !== state.ingredients) { ui.catalogRef = state.catalog; ui.ingRef = state.ingredients; renderCats(); renderProducts(); }
    }
    else if (view === "summary" && ui.ingRef !== state.ingredients) {
      ui.ingRef = state.ingredients;
      const a = document.activeElement;
      if (!(a && root.contains(a) && a.matches("input,textarea"))) renderLines();
    }
    else if (view === "select" ) renderSelect();
  },
  unmount() {
    root?.removeEventListener("click", onClick);
    root?.removeEventListener("input", onInput);
    window.removeEventListener("instaorder:promoday", onPromoDay);
    document.removeEventListener("visibilitychange", onPromoVisible);
    root = null;
    view = null;
  },
};

/* ---------- Promoción del día (reglas en js/promos.js, compartidas con WhatsApp) ---------- */

const money2 = (n) => "$" + (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

/** Precio referencial que corresponde a una línea con la promo del borrador. */
const linePrice = (pid, promoDay) => priceFor(pid, promoDay);

/**
 * Pone el borrador de la mesa en la promo de HOY (Ecuador) y actualiza los precios
 * referenciales de sus líneas. Devuelve la lista de cambios de precio.
 */
function ensurePromo(table) {
  const saved = getDraft(table);
  const d = saved || draftFor(table);
  if (!d.draftId) d.draftId = "DRF-" + randomId(10);
  // Cambio de fecha operativa: la solicitud/autorización de ayer deja de valer.
  if (d.promoDate && d.promoDate !== restaurantDayKey()) {
    for (const id of [d.promoReq?.id, d.promoAuth?.requestId]) if (id) dataService.cancelPromoRequest(id, getWaiter()).catch(() => {});
    d.promoReq = null; d.promoAuth = null;
  }
  let switched = syncDraftPromo(d);
  // Una promo de otro día sin autorización válida para ESTE pedido no se mantiene.
  if (d.promoDay && d.promoDay !== todayPromoId() && !(d.promoAuth && d.promoAuth.day === d.promoDay)) {
    d.promoDay = todayPromoId(); d.promoManual = false; switched = true;
  }
  const changes = [];
  for (const it of d.items || []) {
    if (isDrink(it)) continue;
    const np = linePrice(it.productId, d.promoDay);
    if (typeof np === "number" && np !== it.referencePrice) {
      changes.push({ name: it.productName, from: it.referencePrice, to: np });
      it.referencePrice = np;
    }
    it.promo = !!promoFor(it.productId, d.promoDay);
  }
  if (saved && (switched || changes.length)) saveDraft(table, d);
  return { d, switched, changes };
}

function promoChangeText(r) {
  const p = PROMOS[r.d.promoDay];
  return `Promoción de hoy: ${p ? `${p.icon} ${p.label}` : "Sin promo"}`
    + (r.changes.length ? "\n" + r.changes.map((c) => `• ${c.name}: ${c.from == null ? "—" : money2(c.from)} → ${money2(c.to)}`).join("\n") : "");
}

function onPromoDay() {
  if (!root || ui.table == null || (view !== "builder" && view !== "summary")) return;
  const r = ensurePromo(ui.table);
  if (!r.switched && !r.changes.length) return;
  toast(promoChangeText(r).replace(/\n/g, " · "), "info", 6000);
  if (view === "builder") { renderPromos(); renderProducts(); }
  else renderLines();
}
function onPromoVisible() { if (!document.hidden) onPromoDay(); }

function renderPromos() {
  const el = $("#promo-chips", root);
  if (!el) return;
  const d = draftFor(ui.table);
  // Igual que WhatsApp: cualquier opción; las de otros días piden confirmación (confirmPromoChoice).
  el.innerHTML = promoChipsHtml(d.promoDay || "", { action: "promo", lockOthers: false, money: money2 });
}

/**
 * Selección de promoción del pedido de ESTA mesa.
 *  - Promo de hoy o "Sin promo": se aplica directo (no requiere autorización).
 *  - Promo de otro día:
 *      · Mesero → SOLICITAR APROBACIÓN a un Admin (no cambia precios hasta que aprueben).
 *      · Admin/propietario → ventana de confirmación y queda registrada (aplicación directa).
 * Lo que se elige vale sólo para este pedido; el siguiente vuelve a la promo del día.
 */
async function selectPromo(day) {
  const table = ui.table;
  const today = todayPromoId();
  let d = draftFor(table);
  if (day === (d.promoDay || "")) return;
  if (d.promoReq) { toast("Hay una solicitud pendiente. Espera la respuesta o cancélala.", "error", 4000); return; }
  const stillHere = () => ui.table === table && view === "builder";

  if (!day || day === today) {
    if (d.promoAuth) {
      if (!(await confirmDialog("¿Dejar la promoción autorizada?", `La autorización de ${promoLabel(d.promoAuth.day)} se anulará para este pedido.`, "Sí, cambiar", "danger"))) return;
      try { await dataService.cancelPromoRequest(d.promoAuth.requestId, getWaiter()); }
      catch { toast("Sin conexión: no se pudo anular la autorización. Intenta de nuevo.", "error", 4000); return; }
      d = draftFor(table); d.promoAuth = null;
    }
    applyPromoToDraft(table, d, day);
    return;
  }

  // Promo de otro día
  if (!dataService.adapter.isConnected()) { toast("Sin conexión: no se puede solicitar ni aplicar una promoción de otro día.", "error", 5000); return; }
  const me = getWaiter();
  const base = { draftId: d.draftId, tableNumber: table, by: me, businessDate: restaurantDayKey(), currentPromotionId: d.promoDay || "",
    requestedPromotionId: day, items: eligibleItems(d, day) };
  if (can("admin")) {
    if (!(await confirmPromoChoice(day))) return;
    try {
      const id = await dataService.createPromoRequest(base, { direct: true });
      d = draftFor(table);
      if (d.promoAuth) dataService.cancelPromoRequest(d.promoAuth.requestId, me).catch(() => {});
      d.promoAuth = { requestId: id, day, byName: me.name, direct: true };
      applyPromoToDraft(table, d, day);
    } catch { toast("No se pudo registrar la promoción (sin conexión o sin permiso).", "error", 5000); }
    return;
  }
  const p = PROMOS[day];
  const reason = await dialog({
    title: "AUTORIZACIÓN REQUERIDA", html: true, confirmText: "SOLICITAR APROBACIÓN", cancelText: "CANCELAR", tone: "primary",
    body: `La promoción de <b>${esc(p.short.toLowerCase())}</b> no corresponde al día de hoy.<br>Hoy corresponde: <b>${esc(promoLabel(today))}</b>.<br><br>Para aplicar esta promoción necesitas la aprobación de un administrador o propietario.`,
    input: { placeholder: "Motivo de la solicitud (opcional)" },
  });
  if (reason === null) return; // CANCELAR: nada cambia
  if (ui.requesting) return;   // anti doble toque
  ui.requesting = true;
  try {
    const id = await dataService.createPromoRequest({ ...base, reason });
    d = draftFor(table);
    d.promoReq = { id, day, requestedAt: Date.now() };
    saveDraft(table, d);
    syncRequestWatchers();
    if (stillHere()) { renderPromos(); renderPromoRequest(); }
    toast("Solicitud enviada. Puedes seguir tomando el pedido.", "info", 4000);
  } catch {
    toast("Sin conexión o sin permiso: la solicitud NO se envió.", "error", 5000);
  } finally { ui.requesting = false; }
}

/** Aplica una promoción al borrador (precios referenciales) y refresca la pantalla. */
function applyPromoToDraft(table, d, day) {
  const today = todayPromoId();
  d.promoDay = day; d.promoDate = restaurantDayKey(); d.promoManual = day !== today;
  ui.pendingPromo = { table, day, date: d.promoDate, manual: d.promoManual };
  saveDraft(table, d);
  ensurePromo(table);
  if (ui.table === table && view === "builder") { renderPromos(); renderProducts(); renderPromoRequest(); }
  if (ui.table === table && view === "summary") renderLines();
  const p = PROMOS[day];
  toast(p ? `${p.icon} ${p.label}: ${money2(p.price)}` : "Sin promo: precios normales", "info");
}

/** Productos elegibles (y cantidades) para mostrar al Admin en la solicitud. */
function eligibleItems(d, day) {
  return (d.items || []).filter((i) => promoFor(i.productId, day)).map((i) => ({ productId: i.productId, productName: i.productName, quantity: i.quantity }));
}

/** Tarjeta "SOLICITUD ENVIADA" / estado de la autorización (constructor y resumen). */
function renderPromoRequest() {
  const el = $("#promo-req", root);
  if (!el) return;
  const d = draftFor(ui.table);
  if (d.promoReq) {
    el.innerHTML = `<div class="promo-req pending">
      <b>⏳ SOLICITUD ENVIADA</b><span>Esperando aprobación del administrador o propietario.</span>
      <small>Mesa ${esc(tableLabel(ui.table))} · ${esc(PROMOS[d.promoReq.day]?.icon || "")} ${esc(promoLabel(d.promoReq.day))} · ${esc(fmtTime(d.promoReq.requestedAt))} · Estado: PENDIENTE</small>
      <button class="btn btn-sm btn-ghost" data-action="promo-req-cancel">Cancelar solicitud</button></div>`;
  } else if (d.promoAuth && d.promoAuth.day === d.promoDay) {
    el.innerHTML = `<div class="promo-req ok"><b>✅ PROMOCIÓN AUTORIZADA</b><small>${esc(promoLabel(d.promoAuth.day))} · Autorizado por: ${esc(d.promoAuth.byName || "")}</small></div>`;
  } else el.innerHTML = "";
}

async function cancelPromoReq() {
  const d = draftFor(ui.table);
  if (!d.promoReq) return;
  if (!(await confirmDialog("¿Cancelar la solicitud?", "Se continúa con la promoción actual.", "Sí, cancelar", "danger"))) return;
  try {
    await dataService.cancelPromoRequest(d.promoReq.id, getWaiter());
  } catch {
    // Si ya fue resuelta, el servidor no deja cancelarla: el resultado llegará por el vigilante.
    const fresh = await dataService.getPromoRequest(d.promoReq.id).catch(() => null);
    if (!fresh) { toast("Sin conexión: la solicitud sigue pendiente.", "error", 4000); return; }
  }
  const d2 = draftFor(ui.table); d2.promoReq = null; saveDraft(ui.table, d2);
  renderPromos(); renderPromoRequest();
  toast("Solicitud cancelada", "info");
}

/* ---------- Resultado de solicitudes en tiempo real (todas las mesas de este teléfono) ---------- */

const reqWatch = new Map();
export function syncRequestWatchers() {
  const want = new Map();
  for (const [t, d] of Object.entries(getDrafts())) if (d?.promoReq?.id) want.set(d.promoReq.id, Number(t));
  for (const [id, off] of reqWatch) if (!want.has(id)) { off(); reqWatch.delete(id); }
  for (const [id, table] of want) {
    if (reqWatch.has(id)) continue;
    reqWatch.set(id, dataService.watchPromoRequest(id, (r) => { lastReq.set(id, r); onRequestUpdate(table, id, r); }, () => {}));
  }
}
const lastReq = new Map();
/** Re-evalúa las pendientes (vencimiento a los 15 min) aunque el servidor no haya enviado cambios. */
function tickRequests() {
  for (const [t, d] of Object.entries(getDrafts())) {
    const id = d?.promoReq?.id;
    if (id && lastReq.has(id)) onRequestUpdate(Number(t), id, lastReq.get(id));
  }
}

function onRequestUpdate(table, id, r) {
  const d = getDraft(table);
  if (!d || d.promoReq?.id !== id || !r) return;
  const st = effectiveStatus(r, dataService.now());
  const here = ui.table === table && (view === "builder" || view === "summary");
  if (st === "PENDING") return;
  d.promoReq = null;
  if (st === "APPROVED" && d.promoAuth && d.promoAuth.requestId !== id) dataService.cancelPromoRequest(d.promoAuth.requestId, getWaiter()).catch(() => {});
  if (st === "APPROVED" && r.requestedPromotionId && r.draftId === d.draftId && r.tableNumber === table) {
    d.promoAuth = { requestId: id, day: r.requestedPromotionId, byName: r.resolvedByName || "" };
    applyPromoToDraft(table, d, r.requestedPromotionId);
    dialog({ title: "PROMOCIÓN AUTORIZADA", body: `Mesa ${tableLabel(table)}
${promoLabel(r.requestedPromotionId)}.
Autorizado por: ${r.resolvedByName || ""}`, cancelText: "", confirmText: "Entendido" });
  } else {
    saveDraft(table, d);
    if (st === "REJECTED") dialog({ title: "PROMOCIÓN NO AUTORIZADA", body: `Mesa ${tableLabel(table)}
La solicitud fue rechazada${r.resolvedByName ? ` por ${r.resolvedByName}` : ""}.${r.rejectionReason ? `
Motivo: ${r.rejectionReason}` : ""}
Se mantiene la promoción actual.`, cancelText: "", confirmText: "Entendido", tone: "danger" });
    else if (st === "EXPIRED") { dataService.expirePromoRequest(id).catch(() => {}); toast(`Mesa ${tableLabel(table)}: la solicitud de promoción expiró (15 min).`, "info", 6000); }
    else toast(`Mesa ${tableLabel(table)}: la solicitud de promoción fue cancelada.`, "info", 4000);
    if (here) { if (view === "builder") { renderPromos(); renderPromoRequest(); } else renderLines(); }
  }
  syncRequestWatchers();
}

function route(params) {
  const waiter = getWaiter();
  const [a, b, c] = params;
  if (state.usersMode && a === "identificar") return mountTables(); // el mesero es el usuario con sesión
  if (!waiter || a === "identificar") return mountSelect();
  if (a === "mesa" && b) return c === "resumen" ? mountSummary(Number(b)) : mountBuilder(Number(b));
  if (a === "pedidos") return mountMyOrders();
  if (a === "enviado" && b) return mountSent(b);
  return mountTables();
}

function waiterHeader(back) {
  const w = getWaiter();
  return appHeader({
    subtitle: `${state.settings.restaurantName} – Mesero`,
    back,
    right: w ? `<button class="chip-btn" data-action="${state.usersMode ? "my-account" : "change-waiter"}" aria-label="${state.usersMode ? "Mi cuenta" : "Cambiar mesero"}">👤 ${esc(w.name)}</button>` : "",
  }) + demoNotice();
}

function bottomNav(active) {
  const pend = state.activeOrders.filter((o) => o.waiterId === getWaiter()?.id).length + outboxEntries().length + getDrinks().length;
  const extReady = state.activeOrders.filter((o) => isExternal(o) && o.status === "COMPLETED" && o.waiterNotification?.status !== "ACKNOWLEDGED").length;
  return `<nav class="bottom-nav">
    <button class="${active === "tables" ? "on" : ""}" data-action="nav-tables"><span>🍽️</span>Mesas</button>
    <button data-action="nav-ext"><span>🛵</span>Externos${extReady ? `<i class="badge">${extReady}</i>` : ""}</button>
    <button class="${active === "orders" ? "on" : ""}" data-action="nav-orders"><span>🧾</span>Mis pedidos${pend ? `<i class="badge">${pend}</i>` : ""}</button>
    <button data-action="nav-hist"><span>📚</span>Historial</button>
    <button data-action="nav-home"><span>🏠</span>Inicio</button>
  </nav>`;
}

/** Reemplaza el HTML sólo si cambió (evita perder toques en curso). */
function setHtml(el, html) {
  if (el._html !== html) { el.innerHTML = html; el._html = html; }
}

/* ---------- 1. Identificación del mesero ---------- */

function mountSelect() {
  view = "select";
  root.innerHTML = `${waiterHeader("nav-home")}
  <main class="screen waiter-select">
    <h2 class="screen-title">¿Quién está tomando las órdenes?</h2>
    <p class="muted">Selecciona tu nombre. Cada pedido guardará quién lo tomó.</p>
    <div class="waiter-grid" id="waiter-grid"></div>
    <p class="muted small">Cambiar de mesero no modifica las órdenes ya tomadas. Los nombres se editan en Configuración.</p>
  </main>`;
  renderSelect();
}

function renderSelect() {
  const g = $("#waiter-grid", root);
  if (!g) return;
  const cur = getWaiter();
  const ws = activeWaiters();
  g.innerHTML = ws.length ? ws.map((w) => `
    <button class="waiter-btn ${cur?.id === w.id ? "on" : ""}" data-action="pick-waiter" data-id="${esc(w.id)}">
      <span class="avatar">${esc(w.name.trim().charAt(0).toUpperCase())}</span>
      <span>${esc(w.name)}</span>
    </button>`).join("") : `<p class="empty">No hay meseros configurados. Agrégalos en Configuración.</p>`;
}

/* ---------- 2. Mesas ---------- */

function mountTables() {
  view = "tables";
  root.innerHTML = `${waiterHeader("nav-home")}
  <main class="screen tables-screen">
    <div class="legend">${Object.values(TABLE_STATES).map((s) => `<span class="lg ${s.cls}"><i></i>${s.label}</span>`).join("")}</div>
    <div class="table-grid" id="table-grid"></div>
  </main>${bottomNav("tables")}`;
  renderTables();
}

function renderTables() {
  const g = $("#table-grid", root);
  if (!g) return;
  let html = "";
  const drinksByTable = {};
  for (const d of getDrinks()) drinksByTable[d.table] = (drinksByTable[d.table] || 0) + d.items.reduce((a, i) => a + i.quantity, 0);
  for (let n = 1; n <= state.settings.tableCount; n++) {
    const st = tableStatus(n);
    const s = TABLE_STATES[st.key];
    const count = st.orders.length;
    html += `<button class="table-card ${s.cls}" data-action="open-table" data-table="${n}" aria-label="Mesa ${n}: ${s.label}">
      <span class="t-label">MESA</span>
      <span class="t-num">${tableLabel(n)}</span>
      <span class="t-state">${s.label}</span>
      ${count > 1 ? `<span class="t-count">${count} órdenes</span>` : ""}
      ${drinksByTable[n] ? `<span class="t-drinks" title="Bebidas por servir">🥤 ${drinksByTable[n]}</span>` : ""}
    </button>`;
  }
  setHtml(g, html);
  const nav = $(".bottom-nav", root);
  if (nav && nav.outerHTML !== bottomNav("tables")) nav.outerHTML = bottomNav("tables");
}

/* ---------- 3. Crear orden ---------- */

function draftFor(table) {
  const saved = getDraft(table);
  if (saved && !saved.draftId) { saved.draftId = "DRF-" + randomId(10); saveDraft(table, saved); } // borradores de versiones anteriores
  if (saved) return saved;
  // Pedido aún vacío: la promo elegida manualmente se recuerda en esta pantalla hasta agregar el primer producto.
  const pp = ui.pendingPromo;
  const manual = pp && pp.table === table && pp.date === restaurantDayKey();
  if (!ui.freshDraftId || ui.freshDraftTable !== table) { ui.freshDraftId = "DRF-" + randomId(10); ui.freshDraftTable = table; }
  return { items: [], generalNotes: "", waiterId: getWaiter().id, draftId: ui.freshDraftId,
    promoDay: manual ? pp.day : todayPromoId(), promoDate: restaurantDayKey(), promoManual: manual ? pp.manual : false };
}

function mountBuilder(table) {
  if (ui.pendingPromo && ui.pendingPromo.table !== table) ui.pendingPromo = null; // otra mesa = otro pedido
  view = "builder";
  ui.table = table;
  const cats = state.catalog.categories.filter((c) => c.active !== false);
  if (!ui.category || !cats.some((c) => c.id === ui.category)) ui.category = cats[0]?.id || null;
  ui.search = "";
  ui.catalogRef = state.catalog;
  ui.ingRef = state.ingredients;
  const pr = ensurePromo(table);
  const d = pr.d;
  if (pr.changes.length) toast(promoChangeText(pr).replace(/\n/g, " · "), "info", 6000);
  root.innerHTML = `${waiterHeader("nav-tables")}
  <main class="screen builder">
    <div class="builder-top">
      <div class="table-banner">
        <div><span class="tb-label">MESA</span><span class="tb-num">${tableLabel(table)}</span></div>
        <div class="tb-waiter">Mesero<br><b>${esc(getWaiter().name)}</b></div>
      </div>
      ${d.correctionOf ? `<div class="correction-banner">✏️ CORRECCIÓN de la orden ${esc(d.correctionOf.orderNumber ? "#" + d.correctionOf.orderNumber : d.correctionOf.orderId)} — explica el cambio en la nota general</div>` : ""}
      <div id="table-info"></div>
      <div class="wa-promo promo-mesa">
        <span class="x-lbl">PROMOCIÓN DEL DÍA</span>
        <div class="wa-promo-chips" id="promo-chips"></div>
        <div id="promo-req"></div>
      </div>
      <div class="search-wrap">
        <input class="field search" type="search" placeholder="🔎 Buscar producto…" data-input="search" autocomplete="off">
      </div>
      <div class="cat-chips" id="cat-chips"></div>
    </div>
    <div class="product-list" id="product-list"></div>
  </main>
  <div class="order-bar" id="order-bar"></div>`;
  renderTableInfo();
  renderPromos();
  renderPromoRequest();
  renderCats();
  renderProducts();
  renderOrderBar();
}

function renderTableInfo() {
  const el = $("#table-info", root);
  if (!el) return;
  const orders = state.activeOrders.filter((o) => !isExternal(o) && o.tableNumber === ui.table);
  const me = getWaiter();
  const servable = orders.filter((o) => canMarkServed(o, me));
  el.innerHTML = orders.length ? `<div class="table-active">Esta mesa tiene ${orders.length} orden(es) activa(s): ${orders.map((o) =>
    `<span class="mini-chip ${ORDER_STATUS[o.status]?.cls}">${esc(orderLabel(o))} · ${ORDER_STATUS[o.status]?.label}</span>`).join(" ")}</div>
    ${servable.map((o) => `<button class="btn btn-success btn-served" data-action="mark-served" data-id="${esc(o.orderId)}">✅ Marcar ${esc(orderLabel(o))} como SERVIDA${o.waiterId !== me?.id ? ` <small>(mesero: ${esc(o.waiterName || "?")})</small>` : ""}</button>`).join("")}` : "";
}

function renderCats() {
  const el = $("#cat-chips", root);
  const cats = state.catalog.categories.filter((c) => c.active !== false);
  el.innerHTML = cats.map((c) => `<button class="cat-chip ${!ui.search && ui.category === c.id ? "on" : ""}" data-action="cat" data-id="${esc(c.id)}">
      <span>${esc(c.icon || "🍴")}</span>${esc(c.name)}</button>`).join("");
}

function qtyOf(draft, productId) {
  return draft.items.filter((i) => i.productId === productId).reduce((n, i) => n + i.quantity, 0);
}

function normalize(s) {
  return String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function renderProducts() {
  const el = $("#product-list", root);
  if (!el) return;
  const d = draftFor(ui.table);
  const q = normalize(ui.search.trim());
  let prods = state.catalog.products.filter((p) => p.active !== false && categoryById(p.categoryId)?.active !== false);
  // Búsqueda por palabras: "taco res" encuentra "Taco Carne de Res".
  const words = q.split(/\s+/).filter((x) => x && !["de", "con", "al", "la", "el"].includes(x));
  prods = q ? prods.filter((p) => { const t = normalize(p.name + " " + (p.description || "")); return words.every((x) => t.includes(x)); })
    : prods.filter((p) => p.categoryId === ui.category);
  if (!prods.length) { el.innerHTML = `<p class="empty">No se encontraron productos.</p>`; return; }
  el.innerHTML = prods.map((p) => {
    const qty = qtyOf(d, p.id);
    const cat = categoryById(p.categoryId);
    const st = productStatus(p);
    return `<div class="product-card ${qty ? "has-qty" : ""} ${st.available ? "" : "p-off"}" data-pid="${esc(p.id)}">
      <button class="p-main" data-action="add" data-pid="${esc(p.id)}" ${st.available ? "" : 'aria-disabled="true"'}>
        <span class="p-name">${esc(p.name)}</span>
        ${p.description ? `<span class="p-desc">${esc(p.description)}</span>` : ""}
        <span class="p-meta"><span class="p-cat">${esc(cat?.icon || "")} ${esc(cat?.name || "")}</span>
        ${promoFor(p.id, d.promoDay) && typeof p.referencePrice === "number"
          ? `<span class="p-price p-was" title="Precio normal">Ref. ${fmtRefPrice(p.referencePrice)}</span><span class="p-price p-promo" title="${esc(promoFor(p.id, d.promoDay).label)}">🎉 ${fmtRefPrice(promoFor(p.id, d.promoDay).price)}</span>`
          : typeof p.referencePrice === "number" ? `<span class="p-price" title="Precio referencial">Ref. ${fmtRefPrice(p.referencePrice)}</span>` : ""}</span>
        ${!st.available ? `<span class="p-unavail">🔴 Producto no disponible · Agotado: ${esc(st.missing.join(", "))}</span>` : ""}
        ${st.available && st.choiceLimited.length ? `<span class="p-limited">⚠️ Sin ${esc(st.choiceLimited.join(", "))}: elige otra opción</span>` : ""}
        ${st.available && st.optionalMissing.length ? `<span class="p-limited">⚠️ Sin ${esc(st.optionalMissing.join(", ").toLowerCase())} (agotado)</span>` : ""}
      </button>
      <div class="qty-ctl">
        ${qty ? `<button class="qbtn minus" data-action="dec" data-pid="${esc(p.id)}" aria-label="Quitar uno">−</button>
        <span class="qty" aria-label="Cantidad">${qty}</span>` : ""}
        <button class="qbtn plus" data-action="add" data-pid="${esc(p.id)}" aria-label="Agregar uno" ${st.available ? "" : "disabled"}>+</button>
      </div>
    </div>`;
  }).join("");
}

function renderOrderBar() {
  const el = $("#order-bar", root);
  if (!el) return;
  const d = draftFor(ui.table);
  const count = d.items.reduce((n, i) => n + i.quantity, 0);
  el.innerHTML = `<button class="btn btn-primary btn-xl order-bar-btn" data-action="review" ${count || d.correctionOf ? "" : "disabled"}>
    <span>🧾 Revisar pedido</span><span class="ob-count">${count} artículo${count === 1 ? "" : "s"}</span></button>`;
}

function changeQty(productId, delta) {
  const d = draftFor(ui.table);
  const p = state.catalog.products.find((x) => x.id === productId);
  if (!p) return;
  if (delta > 0) {
    // Bloqueo real: un producto con ingrediente agotado no se puede agregar.
    const st = productStatus(p);
    if (!st.available) { toast(`Producto no disponible · Agotado: ${st.missing.join(", ")}`, "error"); return; }
    const line = d.items.find((i) => i.productId === productId);
    if (line) line.quantity += 1;
    else d.items.push({
      productId: p.id, productName: p.name, category: categoryById(p.categoryId)?.name || "",
      referencePrice: isDrink({ productId: p.id, category: categoryById(p.categoryId)?.name || "" }) ? (p.referencePrice ?? null) : (linePrice(p.id, d.promoDay) ?? null),
      promo: !!promoFor(p.id, d.promoDay), quantity: 1, notes: "",
    });
  } else {
    const lines = d.items.filter((i) => i.productId === productId);
    const last = lines[lines.length - 1];
    if (!last) return;
    last.quantity -= 1;
    if (last.quantity <= 0) d.items.splice(d.items.indexOf(last), 1);
  }
  d.waiterId = getWaiter().id;
  saveDraft(ui.table, d);
  renderProducts();
  renderOrderBar();
}

/* ---------- 4. Resumen y envío ---------- */

function mountSummary(table) {
  view = "summary";
  ui.table = table;
  const pr = ensurePromo(table);
  const d = pr.d;
  if (pr.changes.length) toast(promoChangeText(pr).replace(/\n/g, " · "), "info", 6000);
  if (!d.items.length && !d.correctionOf) { go(`mesero/mesa/${table}`, { replace: true }); return; }
  root.innerHTML = `${waiterHeader(`back-builder`)}
  <main class="screen summary">
    <div class="ticket">
      <div class="ticket-head">
        <div class="tk-table">MESA ${tableLabel(table)}</div>
        <div class="tk-waiter">MESERO: <b>${esc(getWaiter().name)}</b></div>
        ${PROMOS[d.promoDay] ? `<div class="wa-promo-tag">${PROMOS[d.promoDay].icon} ${esc(PROMOS[d.promoDay].label)} · ${money2(PROMOS[d.promoDay].price)}${d.promoAuth ? ` · autorizada por ${esc(d.promoAuth.byName || "")}` : ""}</div>` : ""}
        ${d.promoReq ? `<div class="promo-req pending"><b>⏳ Solicitud pendiente:</b> ${esc(promoLabel(d.promoReq.day))}. No se puede enviar con esa promoción hasta que la aprueben.</div>` : ""}
        ${d.correctionOf ? `<div class="correction-banner">✏️ CORRECCIÓN de la orden ${esc(d.correctionOf.orderNumber ? "#" + d.correctionOf.orderNumber : d.correctionOf.orderId)}</div>` : ""}
      </div>
      <div id="sum-lines"></div>
      <div class="general-note">
        <label for="gnote">NOTA GENERAL ${d.correctionOf ? "(obligatoria: describe la corrección)" : ""}</label>
        <div class="quick-notes">${QUICK_GENERAL.map((n) => `<button class="qn" data-action="qgen" data-note="${esc(n)}">${esc(n)}</button>`).join("")}</div>
        <textarea id="gnote" class="field" rows="3" data-input="gnote" placeholder="Ej.: Una persona es alérgica al aguacate.">${esc(d.generalNotes || "")}</textarea>
      </div>
      <p class="no-money">Los precios son sólo referenciales. INSTAOrder no calcula totales ni cobra.</p>
    </div>
  </main>
  <div class="summary-actions">
    <button class="btn btn-ghost" data-action="back-builder">✏️ EDITAR PEDIDO</button>
    <button class="btn btn-danger-ghost" data-action="cancel-draft">CANCELAR</button>
    <button class="btn btn-primary btn-send" data-action="send">🚀 ENVIAR A COCINA</button>
  </div>`;
  renderLines();
}

function lineDesc(it) {
  return state.catalog.products.find((p) => p.id === it.productId)?.description || "";
}

function renderLines() {
  const el = $("#sum-lines", root);
  if (!el) return;
  const d = draftFor(ui.table);
  if (!d.items.length) { el.innerHTML = `<p class="empty">Sin productos${d.correctionOf ? " (corrección sólo con nota)" : ""}.</p>`; return; }
  const lineHtml = (it, i) => {
    const p = productById(it.productId);
    const st = p ? productStatus(p) : null;
    return `
    <div class="line ${isDrink(it) ? "line-drink" : ""} ${st && !st.available ? "line-off" : ""}">
      ${st && !st.available ? `<div class="line-unavail">🔴 NO DISPONIBLE · Agotado: ${esc(st.missing.join(", ").toUpperCase())}</div>` : ""}
      ${st && st.available && st.optionalMissing.length ? `<div class="line-limited">⚠️ Se enviará ${esc(optionalNote(st.optionalMissing))}</div>` : ""}
      <div class="line-row">
        <div class="line-qty">${it.quantity} ×</div>
        <div class="line-name">${esc(it.productName)}
          ${lineDesc(it) ? `<div class="line-desc">${esc(lineDesc(it))}</div>` : ""}
          ${promoFor(it.productId, d.promoDay) && !isDrink(it) ? `<div class="line-promo">🎉 Promo ${fmtRefPrice(promoFor(it.productId, d.promoDay).price)} c/u <s>Ref. ${fmtRefPrice(basePrice(it.productId))}</s></div>` : ""}
          ${it.notes ? `<div class="line-note">📝 ${esc(it.notes)}</div>` : ""}</div>
        <div class="line-ctl">
          <button class="qbtn sm" data-action="ldec" data-i="${i}" aria-label="Quitar uno">−</button>
          <button class="qbtn sm" data-action="linc" data-i="${i}" aria-label="Agregar uno">+</button>
        </div>
      </div>
      <div class="line-tools">
        <button class="tool" data-action="lnote" data-i="${i}">📝 ${it.notes ? "Editar nota" : "Agregar nota"}</button>
        ${it.quantity > 1 ? `<button class="tool" data-action="lsplit" data-i="${i}" title="Separa 1 unidad para darle otra nota">✂️ Separar 1</button>` : ""}
        <button class="tool danger" data-action="ldel" data-i="${i}">🗑 Eliminar</button>
      </div>
      ${ui.openNote === i ? `<div class="note-editor">
        <div class="quick-notes">${QUICK_NOTES.map((n) => `<button class="qn" data-action="qnote" data-i="${i}" data-note="${esc(n)}">${esc(n)}</button>`).join("")}</div>
        <input class="field" data-input="lnote" data-i="${i}" value="${esc(it.notes)}" placeholder="Nota para cocina…">
        <button class="btn btn-sm btn-primary" data-action="lnote-done">Listo</button>
      </div>` : ""}
    </div>`;
  };
  const food = d.items.map((it, i) => [it, i]).filter(([it]) => !isDrink(it));
  const drinks = d.items.map((it, i) => [it, i]).filter(([it]) => isDrink(it));
  el.innerHTML =
    (food.length ? `<div class="group-head group-kitchen">🍳 VA A COCINA</div>` + food.map(([it, i]) => lineHtml(it, i)).join("") : "")
    + (drinks.length ? `<div class="group-head group-drinks">🥤 BEBIDAS — NO VAN A COCINA · las sirves tú</div>` + drinks.map(([it, i]) => lineHtml(it, i)).join("") : "");
}

function editLine(i, fn) {
  const d = draftFor(ui.table);
  if (!d.items[i]) return;
  fn(d, d.items[i]);
  saveDraft(ui.table, d);
  renderLines();
}

async function sendDraft(btn) {
  if (sending) return; // anti doble toque
  const table = ui.table;
  const d = draftFor(table);
  if (!d.items.length && !d.correctionOf) return toast("Agrega al menos un producto", "error");
  if (d.correctionOf && !d.generalNotes.trim()) return toast("Describe la corrección en la nota general", "error");
  // Solicitud pendiente: no se puede enviar con esa promoción.
  if (d.promoReq) {
    const go2 = await confirmDialog("Solicitud de promoción pendiente",
      `Pediste ${promoLabel(d.promoReq.day)} y aún no hay respuesta.\nPuedes esperar la aprobación o cancelar la solicitud y enviar con la promoción actual (${promoLabel(d.promoDay || "")}).`,
      "Cancelar solicitud y enviar", "danger");
    if (!go2) return;
    try { await dataService.cancelPromoRequest(d.promoReq.id, getWaiter()); }
    catch { toast("Sin conexión: no se pudo cancelar la solicitud.", "error", 4000); return; }
    d.promoReq = null; saveDraft(table, d);
  }
  // Antes de confirmar: la promo del día pudo cambiar (medianoche, app abierta desde ayer).
  const pr = ensurePromo(table);
  if (pr.switched || pr.changes.length) {
    renderLines();
    await confirmDialog("Cambió la promoción del día", promoChangeText(pr) + "\n\nRevisa el pedido y vuelve a tocar ENVIAR.", "Entendido", "primary");
    return;
  }
  // Validación de disponibilidad con el estado ACTUAL (aunque el carrito se abrió antes).
  const pre = checkItems(d.items);
  if (pre.blocked.length) { await resolveBlocked(table, pre.blocked); return; }
  sending = true;
  btn.disabled = true;
  try {
    const food = d.items.filter((i) => !isDrink(i));
    const drinks = d.items.filter((i) => isDrink(i));
    const nFood = food.reduce((n, i) => n + i.quantity, 0);
    const nDrinks = drinks.reduce((n, i) => n + i.quantity, 0);
    const toKitchen = food.length > 0 || !!d.correctionOf;
    const ok = await confirmDialog(
      toKitchen ? `¿Enviar a cocina la Mesa ${tableLabel(table)}?` : `Mesa ${tableLabel(table)}: sólo bebidas`,
      (toKitchen ? `🍳 ${nFood} artículo(s) a cocina` : "No se envía nada a cocina.")
        + (nDrinks ? `\n🥤 ${nDrinks} bebida(s) para ti (no van a cocina)` : "")
        + (d.generalNotes && toKitchen ? "\nCon nota general" : "") + (d.correctionOf ? "\nEs una CORRECCIÓN" : "")
        + (toKitchen ? "\n\nUna vez enviada, la orden no se puede modificar (sólo con una corrección)." : ""),
      toKitchen ? "Sí, ENVIAR" : "Guardar bebidas", "primary");
    if (!ok) return;
    // Re-verificar: la cocina pudo agotar algo mientras se confirmaba.
    const again = checkItems(d.items);
    if (again.blocked.length) { await resolveBlocked(table, again.blocked); return; }
    // Opcionales agotados: se avisa a cocina en la nota del producto.
    for (const o of again.optional) {
      const it = d.items[o.index];
      const note = optionalNote(o.optionalMissing);
      if (!String(it.notes || "").includes(note)) it.notes = [it.notes, note].filter(Boolean).join(" · ");
    }
    const waiter = getWaiter();
    if (drinks.length) {
      addDrinks({
        table, waiterId: waiter.id, waiterName: waiter.name,
        items: drinks.map((i) => ({ productId: i.productId, productName: i.productName, quantity: i.quantity, notes: i.notes || "" })),
      });
    }
    ui.lastDrinks = drinks.length ? { table, items: drinks } : null;
    if (!toKitchen) {
      if (d.promoAuth?.requestId) dataService.cancelPromoRequest(d.promoAuth.requestId, waiter).catch(() => {}); // sin comida: la autorización no se usa
      ui.pendingPromo = null; ui.freshDraftId = null; clearDraft(table);
      go(`mesero/enviado/bebidas`, { replace: true });
      return;
    }
    // Promo de otro día: se verifica la autorización CON EL SERVIDOR (no con datos locales).
    const fresh = draftFor(table);
    const exception = !!fresh.promoDay && fresh.promoDay !== todayPromoId();
    if (exception) {
      const auth = fresh.promoAuth;
      const r = auth && dataService.adapter.isConnected() ? await dataService.getPromoRequest(auth.requestId).catch(() => null) : null;
      const valid = r && r.status === "APPROVED" && r.requestedById === dataService.authUid && Number(r.tableNumber) === Number(table)
        && r.draftId === fresh.draftId && r.requestedPromotionId === fresh.promoDay && r.businessDate === restaurantDayKey();
      if (!valid) {
        if (!dataService.adapter.isConnected()) { toast("Sin conexión: no se puede verificar la autorización de la promoción. Espera la conexión o usa la promoción del día.", "error", 6000); return; }
        fresh.promoAuth = null; saveDraft(table, fresh); ensurePromo(table); renderLines();
        await confirmDialog("Autorización no válida", "La promoción excepcional ya no está autorizada para este pedido. Se volvió a la promoción del día. Revisa y vuelve a enviar.", "Entendido", "danger");
        return;
      }
    }
    const order = dataService.buildOrder({
      tableNumber: table, waiter, items: food, generalNotes: d.generalNotes,
      deviceId: deviceId(), correctionOf: d.correctionOf || null,
      promo: { appliedPromotionId: fresh.promoDay || "", ...(exception ? { promotionRequestId: fresh.promoAuth.requestId, promotionAuthorizedByName: fresh.promoAuth.byName || "" } : {}) },
    });
    // submitOrder guarda la orden en la bandeja de forma síncrona antes de
    // navegar, así la pantalla de resultado nunca la muestra como enviada
    // hasta que el servidor confirme.
    const pending = submitOrder(order);
    ui.pendingPromo = null; ui.freshDraftId = null; clearDraft(table);
    go(`mesero/enviado/${order.orderId}`, { replace: true });
    await pending;
  } finally {
    sending = false;
    if (btn.isConnected) btn.disabled = false;
  }
}

/** Muestra "NO SE PUEDE ENVIAR EL PEDIDO" y deja corregir o quitar los agotados. */
async function resolveBlocked(table, blocked) {
  const action = await blockedDialog(blocked);
  if (action === "remove") {
    const d = draftFor(table);
    const idx = new Set(blocked.map((b) => b.index));
    d.items = d.items.filter((_, i) => !idx.has(i));
    saveDraft(table, d);
    toast("Productos no disponibles quitados. Revisa el pedido y vuelve a enviar.", "info", 4000);
  }
  if (view === "summary") renderLines();
}

/* ---------- 5. Resultado del envío ---------- */

function mountSent(orderId) {
  view = "sent";
  ui.sentId = orderId;
  root.innerHTML = `${waiterHeader("nav-tables")}<main class="screen sent-screen" id="sent-box"></main>`;
  renderSent();
}

function renderSent() {
  const el = $("#sent-box", root);
  if (!el) return;
  const id = ui.sentId;
  const drinksHtml = ui.lastDrinks ? `<div class="sent-drinks">
      <h3>🥤 Bebidas para servir tú · Mesa ${tableLabel(ui.lastDrinks.table)}</h3>
      <p>${itemsText(ui.lastDrinks.items)}</p>
      <p class="muted small">No se enviaron a cocina. Quedan en "Mis pedidos" hasta que las marques como servidas.</p></div>` : "";
  if (id === "bebidas") {
    el.innerHTML = drinksHtml + `<button class="btn btn-primary btn-xl" data-action="nav-tables">🍽️ Volver a mesas</button>
      <button class="btn btn-ghost btn-lg" data-action="nav-orders">🧾 Ver mis pedidos</button>`;
    return;
  }
  const q = outboxEntries().find((e) => e.order.orderId === id);
  const live = state.activeOrders.find((o) => o.orderId === id);
  let html;
  if (q) {
    const failed = q.state === "FAILED";
    const sendingNow = q.state === "SENDING";
    html = `<div class="sent-card ${failed ? "bad" : "wait"}">
      <div class="sent-ico">${failed ? "⚠️" : sendingNow ? "⏳" : "📵"}</div>
      <h2>${failed ? "ERROR AL ENVIAR" : sendingNow ? "ENVIANDO…" : "NO ENVIADA — SIN CONEXIÓN"}</h2>
      <p>Mesa ${tableLabel(q.order.tableNumber)} · ${q.order.itemCount} artículo(s)</p>
      <p class="muted">${failed ? esc(q.error || "Reintenta.") : "La orden está guardada en este teléfono y se enviará automáticamente al recuperar la conexión. Cocina AÚN NO la ha recibido."}</p>
      ${failed ? `<button class="btn btn-primary btn-lg" data-action="retry">Reintentar</button>` : ""}
    </div>`;
  } else {
    const label = live ? orderLabel(live) : "";
    html = `<div class="sent-card ok">
      <div class="sent-ico">✅</div>
      <h2>ORDEN ENVIADA A COCINA</h2>
      <p class="sent-num">${esc(label)}</p>
      <p>Mesa ${live ? tableLabel(live.tableNumber) : ""} · confirmada por el servidor</p>
    </div>`;
  }
  el.innerHTML = html + drinksHtml + `<button class="btn btn-primary btn-xl" data-action="nav-tables">🍽️ Volver a mesas</button>
    <button class="btn btn-ghost btn-lg" data-action="nav-orders">🧾 Ver mis pedidos</button>`;
}

/* ---------- 6. Mis pedidos ---------- */

function mountMyOrders() {
  view = "orders";
  root.innerHTML = `${waiterHeader("nav-tables")}
  <main class="screen my-orders"><h2 class="screen-title">Mis pedidos activos</h2><div id="my-orders"></div></main>
  ${bottomNav("orders")}`;
  renderMyOrders();
}

function renderMyOrders() {
  const el = $("#my-orders", root);
  if (!el) return;
  const w = getWaiter();
  const queued = outboxEntries();
  const mine = state.activeOrders.filter((o) => o.waiterId === w.id).sort((a, b) => (b.sentAt || 0) - (a.sentAt || 0));
  const drafts = Object.entries(getDrafts()).filter(([, d]) => d.items?.length || d.correctionOf);
  let html = "";
  const drinkList = getDrinks().slice().sort((a, b) => a.createdAt - b.createdAt);
  if (drinkList.length) html += `<h3 class="sec">🥤 Bebidas por servir (no van a cocina)</h3>` + drinkList.map((dr) => `
    <div class="mo-card st-drinks">
      <div class="mo-top"><b>MESA ${tableLabel(dr.table)}</b><span class="status-chip st-drinks">Por servir</span></div>
      <div class="mo-items">${itemsText(dr.items)}</div>
      <div class="mo-meta">Pedidas ${fmtTime(dr.createdAt)} · hace <span data-since="${dr.createdAt}"></span>${dr.waiterName ? ` · ${esc(dr.waiterName)}` : ""}</div>
      <button class="btn btn-sm btn-success" data-action="drinks-served" data-id="${esc(dr.id)}">✅ Servidas</button>
    </div>`).join("");
  if (queued.length) html += `<h3 class="sec">⏳ Sin enviar (este teléfono)</h3>` + queued.map((e) => `
    <div class="mo-card st-pending">
      <div class="mo-top"><b>MESA ${tableLabel(e.order.tableNumber)}</b><span class="status-chip st-pending">${e.state === "FAILED" ? "Error" : e.state === "SENDING" ? "Enviando…" : "NO ENVIADA"}</span></div>
      <div class="mo-items">${e.order.items.map((i) => `${i.quantity}× ${esc(i.productName)}`).join(" · ") || "(sólo nota)"}</div>
      <button class="btn btn-sm btn-primary" data-action="retry">Reintentar envío</button>
    </div>`).join("");
  if (drafts.length) html += `<h3 class="sec">📝 Borradores</h3>` + drafts.map(([t, d]) => `
    <div class="mo-card st-pending" data-action="open-table" data-table="${t}">
      <div class="mo-top"><b>MESA ${tableLabel(t)}</b><span class="status-chip st-pending">Pendiente de enviar</span></div>
      <div class="mo-items">${d.items.map((i) => `${i.quantity}× ${esc(i.productName)}`).join(" · ") || "(corrección)"}</div>
    </div>`).join("");
  const card = (o) => {
    const s = ORDER_STATUS[o.status] || {};
    return `<div class="mo-card ${s.cls}">
      <div class="mo-top">${isExternal(o) ? `<span class="ext-pill ${o.sourcePlatform === "WHATSAPP" ? "pill-wa" : ""}">${esc(PLATFORM_LABELS[o.sourcePlatform] || "")}</span><b>#${esc(o.platformOrderNumber)}</b>` : `<b>MESA ${tableLabel(o.tableNumber)}</b> <span class="mo-id">${esc(orderLabel(o))}</span>`}
        <span class="status-chip ${s.cls}">${isExternal(o) && o.status === "COMPLETED" ? "Listo para despachar" : s.label}</span></div>
      ${o.type === "CORRECTION" ? `<div class="mini-chip st-pending">Corrección de #${esc(o.correctionOf?.orderNumber || "")}</div>` : ""}
      <div class="mo-items">${o.items.map((i) => `${i.quantity}× ${esc(i.productName)}${i.notes ? ` <em>(${esc(i.notes)})</em>` : ""}`).join(" · ") || "(sólo nota)"}</div>
      <div class="mo-meta">Enviada ${fmtTime(o.sentAt)} · hace <span data-since="${o.sentAt || ""}"></span></div>
      ${o.status !== "COMPLETED" && !isExternal(o) ? `<button class="btn btn-sm btn-ghost" data-action="correct" data-id="${esc(o.orderId)}">✏️ Enviar corrección</button>` : ""}
      ${canMarkServed(o, w) ? `<button class="btn btn-sm btn-success" data-action="mark-served" data-id="${esc(o.orderId)}">${isExternal(o) ? "✅ Confirmar despacho" : "✅ Marcar como servida"}</button>` : ""}
      ${o.waiterId !== w.id ? `<div class="mo-meta">Mesero: <b>${esc(o.waiterName || "?")}</b></div>` : ""}
    </div>`;
  };
  const activeMine = mine.filter((o) => o.status !== "COMPLETED");
  const readyMine = mine.filter((o) => o.status === "COMPLETED");
  html += `<h3 class="sec">🍳 Órdenes activas</h3>` + (activeMine.map(card).join("") || `<p class="empty small">No tienes órdenes en cocina.</p>`);
  html += `<h3 class="sec">🟢 Pedidos listos (alerta pendiente)</h3>` + (readyMine.map(card).join("") || `<p class="empty small">Ninguno.</p>`);
  if (can("admin")) {
    const others = state.activeOrders.filter((o) => !isExternal(o) && o.status === "COMPLETED" && o.waiterId !== w.id)
      .sort((a, b) => (a.completedAt || 0) - (b.completedAt || 0));
    if (others.length) html += `<h3 class="sec">🛡️ Listos de otros meseros (Admin)</h3>` + others.map(card).join("");
  }
  html += `<button class="btn btn-ghost btn-lg ext-hist" data-action="nav-hist">📚 Ver historial (órdenes terminadas)</button>`;
  setHtml(el, html);
  const nav = $(".bottom-nav", root);
  if (nav && nav.outerHTML !== bottomNav("orders")) nav.outerHTML = bottomNav("orders");
}

/** Puede cerrar (marcar servida) una orden lista: su mesero, o un Admin para cualquier orden. */
function canMarkServed(o, me) {
  if (!o || o.status !== "COMPLETED" || o.active === false) return false;
  if (isExternal(o)) return can("waiter");
  return o.waiterId === me?.id || can("admin");
}

async function markServed(orderId) {
  const o = state.activeOrders.find((x) => x.orderId === orderId);
  const me = getWaiter();
  if (!o || !canMarkServed(o, me)) return;
  const other = !isExternal(o) && o.waiterId !== me?.id;
  const ok = await confirmDialog(isExternal(o) ? `¿Confirmar despacho de ${orderTitle(o)}?` : `¿Marcar ${orderLabel(o)} (Mesa ${tableLabel(o.tableNumber)}) como SERVIDA?`,
    other ? `Esta orden es de ${o.waiterName || "otro mesero"}. Se cerrará a nombre de ${me?.name || "Admin"} (Admin) y pasará al historial.` : "La orden se cierra y pasa al historial.",
    "Sí, marcar", "primary");
  if (!ok) return;
  try {
    await dataService.acknowledgeNotification(o, me);
    toast(isExternal(o) ? `${orderTitle(o)}: despacho confirmado` : `Mesa ${tableLabel(o.tableNumber)}: ${orderLabel(o)} servida`, "success");
  } catch {
    toast("Sin conexión: no se pudo registrar. Intenta de nuevo.", "error", 4000);
  }
}

async function startCorrection(orderId) {
  const o = state.activeOrders.find((x) => x.orderId === orderId);
  if (!o) return;
  const ok = await confirmDialog(`Corrección de ${orderLabel(o)}`,
    `Se creará una ORDEN DE CORRECCIÓN para la Mesa ${tableLabel(o.tableNumber)}.\nLa orden original NO se modifica: cocina verá ambas.\nPuedes agregar productos y debes explicar el cambio en la nota general (ej.: "Quitar 1 taco de pastor").`,
    "Crear corrección");
  if (!ok) return;
  const existing = getDraft(o.tableNumber);
  if (existing?.items?.length && !(await confirmDialog("Hay un borrador en esta mesa", "Se reemplazará el borrador actual de esta mesa por la corrección.", "Reemplazar", "danger"))) return;
  saveDraft(o.tableNumber, {
    items: [], generalNotes: "", waiterId: getWaiter().id,
    correctionOf: { orderId: o.orderId, orderNumber: o.orderNumber || null },
  });
  go(`mesero/mesa/${o.tableNumber}`);
}

/* ---------- Eventos ---------- */

async function onClick(e) {
  const b = e.target.closest("[data-action]");
  if (!b) return;
  const a = b.dataset.action;
  switch (a) {
    case "nav-home": go("inicio"); break;
    case "nav-tables": go("mesero"); break;
    case "nav-orders": go("mesero/pedidos"); break;
    case "nav-ext": go("externos"); break;
    case "nav-hist": go("historial"); break;
    case "change-waiter": go("mesero/identificar"); break;
    case "my-account": go("config/cuenta"); break;
    case "pick-waiter": {
      const w = activeWaiters().find((x) => x.id === b.dataset.id);
      if (!w) return;
      const prev = getWaiter();
      setWaiter({ id: w.id, name: w.name });
      toast(prev && prev.id !== w.id ? `Mesero cambiado a ${w.name}. Las órdenes anteriores conservan su mesero.` : `Hola, ${w.name}`, "success", 3200);
      go("mesero", { replace: true });
      break;
    }
    case "open-table": go(`mesero/mesa/${b.dataset.table}`); break;
    case "cat": ui.category = b.dataset.id; ui.search = ""; const s = $("[data-input=search]", root); if (s) s.value = ""; renderCats(); renderProducts(); $("#product-list", root)?.scrollTo?.(0, 0); break;
    case "add": changeQty(b.dataset.pid, +1); break;
    case "dec": changeQty(b.dataset.pid, -1); break;
    case "review": go(`mesero/mesa/${ui.table}/resumen`); break;
    case "back-builder": go(`mesero/mesa/${ui.table}`, { replace: true }); break;
    case "linc": editLine(+b.dataset.i, (d, it) => { it.quantity++; }); break;
    case "ldec": editLine(+b.dataset.i, (d, it) => { it.quantity--; if (it.quantity <= 0) d.items.splice(+b.dataset.i, 1); }); ui.openNote = null; break;
    case "ldel": {
      const d = draftFor(ui.table);
      const it = d.items[+b.dataset.i];
      if (it && await confirmDialog("Eliminar producto", `¿Quitar ${it.quantity} × ${it.productName} del pedido?`, "Eliminar", "danger")) {
        ui.openNote = null;
        editLine(+b.dataset.i, (dd) => dd.items.splice(+b.dataset.i, 1));
      }
      break;
    }
    case "lsplit": editLine(+b.dataset.i, (d, it) => { it.quantity--; d.items.splice(+b.dataset.i + 1, 0, { ...it, quantity: 1, notes: "" }); }); ui.openNote = +b.dataset.i + 1; renderLines(); break;
    case "lnote": ui.openNote = ui.openNote === +b.dataset.i ? null : +b.dataset.i; renderLines(); $(`[data-input=lnote]`, root)?.focus(); break;
    case "lnote-done": ui.openNote = null; renderLines(); break;
    case "qnote": editLine(+b.dataset.i, (d, it) => { it.notes = it.notes ? `${it.notes}, ${b.dataset.note}` : b.dataset.note; }); break;
    case "qgen": {
      const ta = $("#gnote", root);
      ta.value = ta.value ? `${ta.value.trim()} ${b.dataset.note}` : b.dataset.note;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      ta.focus();
      break;
    }
    case "cancel-draft":
      if (await confirmDialog("Cancelar pedido", "Se descartará este pedido (no se ha enviado a cocina).", "Descartar pedido", "danger")) {
        { const dd = getDraft(ui.table); for (const id of [dd?.promoReq?.id, dd?.promoAuth?.requestId]) if (id) dataService.cancelPromoRequest(id, getWaiter()).catch(() => {}); }
        ui.pendingPromo = null; ui.freshDraftId = null; clearDraft(ui.table); toast("Pedido descartado"); go("mesero", { replace: true });
      }
      break;
    case "send": sendDraft(b); break;
    case "retry": processOutbox(); break;
    case "correct": startCorrection(b.dataset.id); break;
    case "mark-served": markServed(b.dataset.id); break;
    case "promo": selectPromo(b.dataset.day || ""); break;
    case "promo-req-cancel": cancelPromoReq(); break;
    case "drinks-served": removeDrinks(b.dataset.id); toast("Bebidas marcadas como servidas", "success"); renderMyOrders(); break;
  }
}

function onInput(e) {
  const t = e.target;
  if (t.dataset.input === "search") { ui.search = t.value; renderCats(); renderProducts(); }
  else if (t.dataset.input === "gnote") { const d = draftFor(ui.table); d.generalNotes = t.value; saveDraft(ui.table, d); }
  else if (t.dataset.input === "lnote") {
    const d = draftFor(ui.table);
    const it = d.items[+t.dataset.i];
    if (it) { it.notes = t.value; saveDraft(ui.table, d); }
  }
}

/* Refresca pantalla de resultado cuando cambia la bandeja de salida. */
subscribe(() => { if (root && view === "sent") renderSent(); });

/* ------------------------------------------------------------------ */
/* Alertas "LISTO PARA SERVIR" (capa global del modo mesero)           */
/* ------------------------------------------------------------------ */

const seenReady = new Set();
let repeatTimer = null;
let lastSound = 0;

function alertsEnabledHere() {
  const r = currentRoute()?.name;
  if (!getWaiter()) return false;
  // Siempre en pantallas del modo mesero; en inicio/configuración sólo si
  // este dispositivo se usa como teléfono de mesero.
  return r === "mesero" || r === "externos" || ((r === "inicio" || r === "config" || r === "historial" || r === "ayuda") && getLastMode() === "mesero");
}

/**
 * Alertas pendientes de este teléfono:
 *  - pedidos de MESA: sólo los del mesero que los tomó;
 *  - pedidos EXTERNOS: todos los meseros (el primero que confirma el despacho la apaga).
 */
function pendingReady() {
  const w = getWaiter();
  if (!w) return [];
  return state.activeOrders.filter((o) => o.status === "COMPLETED" && o.waiterNotification?.status !== "ACKNOWLEDGED"
    && (isExternal(o) ? can("waiter") : o.waiterId === w.id));
}

function renderAlerts() {
  let layer = $("#ready-alerts");
  const list = alertsEnabledHere() ? pendingReady() : [];
  if (!list.length) { layer?.remove(); stopRepeat(); return; }
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "ready-alerts";
    layer.setAttribute("role", "alertdialog");
    layer.setAttribute("aria-label", "Pedidos listos para servir");
    document.body.appendChild(layer);
    layer.addEventListener("click", onAlertClick);
  }
  const blink = getPrefs().blinkStyle;
  layer.dataset.blink = blink;
  const html = `<div class="ra-inner">
    <div class="ra-head">${list.length > 1 ? `${list.length} PEDIDOS LISTOS` : "PEDIDO LISTO"}</div>
    ${list.map((o) => isExternal(o) ? `<div class="ra-card ra-ext ${o.sourcePlatform === "WHATSAPP" ? "ra-wa" : ""}" data-id="${esc(o.orderId)}">
      <div class="ra-platform">${o.sourcePlatform === "WHATSAPP" ? "💬" : "🛵"} ${esc(PLATFORM_LABELS[o.sourcePlatform] || o.sourcePlatform)}</div>
      <div class="ra-table">ORDEN #${esc(o.platformOrderNumber)}</div>
      <div class="ra-msg">¡PEDIDO LISTO PARA DESPACHAR!</div>
      <div class="ra-order">${o.customerName ? `CLIENTE: ${esc(o.customerName)} · ` : ""}${o.itemCount || o.items.length} artículo(s)</div>
      <button class="btn btn-xl ra-btn" data-ack="${esc(o.orderId)}">ACEPTAR / CONFIRMAR DESPACHO</button>
    </div>` : `<div class="ra-card" data-id="${esc(o.orderId)}">
      <div class="ra-table">🟢 MESA ${tableLabel(o.tableNumber)}</div>
      <div class="ra-msg">¡PEDIDO LISTO PARA SERVIR!</div>
      <div class="ra-order">ORDEN ${esc(orderLabel(o))} · ${o.itemCount || o.items.length} artículo(s)</div>
      <button class="btn btn-xl ra-btn" data-ack="${esc(o.orderId)}">ACEPTAR</button>
    </div>`).join("")}
  </div>`;
  // Re-render sólo si cambió la lista (no reinicia la animación).
  const sig = list.map((o) => o.orderId).join(",");
  if (layer.dataset.sig !== sig) { layer.innerHTML = html; layer.dataset.sig = sig; }

  // Nuevas alertas: sonido + vibración + registro de "entregada".
  let fresh = false;
  for (const o of list) {
    if (!seenReady.has(o.orderId)) {
      seenReady.add(o.orderId);
      fresh = true;
      if (o.waiterNotification?.status === "PENDING") dataService.markNotificationDelivered(o, getWaiter()).catch(() => {});
      systemNotify(o);
    }
  }
  if (fresh) { playAlert("ready"); vibrate(); lastSound = Date.now(); }
  startRepeat();
}

function startRepeat() {
  if (repeatTimer) return;
  repeatTimer = setInterval(() => {
    const secs = getPrefs().repeatSeconds;
    if (!secs || !pendingReady().length || !alertsEnabledHere()) return;
    if (Date.now() - lastSound >= secs * 1000) { playAlert("ready"); vibrate([200]); lastSound = Date.now(); }
  }, 1000);
}
function stopRepeat() { clearInterval(repeatTimer); repeatTimer = null; }

async function onAlertClick(e) {
  const b = e.target.closest("[data-ack]");
  if (!b) return;
  const o = state.activeOrders.find((x) => x.orderId === b.dataset.ack);
  if (!o) return;
  b.disabled = true;
  b.textContent = "Guardando…";
  try {
    await dataService.acknowledgeNotification(o, getWaiter());
    toast(isExternal(o) ? `${orderTitle(o)}: despacho confirmado` : `Mesa ${tableLabel(o.tableNumber)}: alerta aceptada`, "success");
  } catch (err) {
    b.disabled = false;
    b.textContent = isExternal(o) ? "ACEPTAR / CONFIRMAR DESPACHO" : "ACEPTAR";
    toast("Sin conexión: no se pudo registrar. Intenta de nuevo.", "error", 4000);
  }
}

/** Notificación del sistema si la app está en segundo plano (si hay permiso). */
function systemNotify(o) {
  if (!document.hidden || !("Notification" in window) || Notification.permission !== "granted") return;
  navigator.serviceWorker?.ready.then((reg) => reg.showNotification(isExternal(o) ? `${orderTitle(o)} – LISTO PARA DESPACHAR` : `MESA ${tableLabel(o.tableNumber)} – LISTO PARA SERVIR`, {
    body: `Orden ${orderLabel(o)}`, tag: o.orderId, icon: "assets/icons/icon-192.png", renotify: true, requireInteraction: true,
  })).catch(() => {});
}

export function startWaiterAlerts() {
  subscribe(renderAlerts);
  subscribe(syncRequestWatchers);
  setInterval(tickRequests, 15000);
  syncRequestWatchers();
  window.addEventListener("hashchange", renderAlerts);
  renderAlerts();
}
