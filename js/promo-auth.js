/**
 * INSTAOrder — AUTORIZACIONES de promociones excepcionales (pedidos en mesa)
 * =========================================================================
 * Ruta: #/autorizaciones (sólo Admin = administrador / propietario).
 *  - Lista en tiempo real: pendientes, aprobadas, rechazadas, canceladas, expiradas y usadas.
 *  - APROBAR / RECHAZAR: la primera resolución válida gana (las reglas de Firebase sólo
 *    permiten resolver una solicitud que siga PENDIENTE y no vencida; un Admin no puede
 *    resolver su propia solicitud).
 *  - Aviso persistente en todas las pantallas del Admin mientras haya pendientes.
 * El historial de autorizaciones es de sólo lectura y está separado del de pedidos.
 */

import { dataService } from "../firebase-service.js";
import { state, can, subscribe } from "./state.js";
import { go, currentRoute } from "./router.js";
import { appHeader, demoNotice } from "./components.js";
import { getWaiter } from "./store.js";
import { playAlert, vibrate } from "./sound.js";
import { $, esc, toast, dialog, confirmDialog, fmtTime, tableLabel } from "./ui.js";
import { promotionById, REQUEST_TTL_MS, REQUEST_STATUS, effectiveStatus, dayNameOf, promoLabel } from "./promos.js";

let requests = {};
let unwatch = null;
let seenPending = new Set();
let root = null;
let ui = { tab: "PENDING", date: "", waiter: "" };

const nowS = () => dataService.now();
const list = () => Object.values(requests).filter((r) => r && r.requestId);
export const pendingRequests = () => list().filter((r) => effectiveStatus(r, nowS()) === "PENDING" && !r.direct);
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString("es-EC", { day: "2-digit", month: "2-digit", year: "numeric" }) : "");

/* ---------- Vigilancia global (sólo Admin) ---------- */

export function startPromoAuthAlerts() {
  subscribe(syncWatch);
  syncWatch();
  setInterval(() => { if (unwatch) { expireOverdue(); renderBanner(); if (root) render(); } }, 15000);
  window.addEventListener("hashchange", renderBanner);
}

function syncWatch() {
  const admin = can("admin") && (!state.usersMode || !!state.me);
  if (admin && !unwatch) {
    unwatch = dataService.watchPromoRequests((v) => {
      requests = v || {};
      const fresh = pendingRequests().filter((r) => !seenPending.has(r.requestId));
      fresh.forEach((r) => seenPending.add(r.requestId));
      if (fresh.length) { playAlert("new"); vibrate(); }
      expireOverdue();
      renderBanner();
      if (root) render();
      updateHomeBadge();
    }, () => {});
  } else if (!admin && unwatch) {
    unwatch(); unwatch = null; requests = {}; renderBanner();
  }
  updateHomeBadge();
}

/** Las pendientes vencidas se marcan EXPIRADAS (las reglas lo validan con la hora del servidor). */
function expireOverdue() {
  for (const r of list()) if (r.status === "PENDING" && effectiveStatus(r, nowS()) === "EXPIRED") dataService.expirePromoRequest(r.requestId).catch(() => {});
}

function updateHomeBadge() {
  const n = pendingRequests().length;
  document.querySelectorAll("[data-auth-count]").forEach((el) => { el.textContent = n ? `(${n})` : ""; el.closest(".mode-auth")?.classList.toggle("has-pending", !!n); });
}

/** Aviso persistente (no depende de notificaciones del navegador). */
function renderBanner() {
  const pend = unwatch ? pendingRequests() : [];
  let el = $("#promo-auth-alert");
  const onScreen = currentRoute()?.name === "autorizaciones";
  if (!pend.length || onScreen) { el?.remove(); updateHomeBadge(); return; }
  if (!el) {
    el = document.createElement("button");
    el.id = "promo-auth-alert";
    el.addEventListener("click", () => go("autorizaciones"));
    document.body.appendChild(el);
  }
  const r = pend[0];
  el.innerHTML = `<span class="pa-ico">🛡️</span><span class="pa-txt"><b>AUTORIZACIONES (${pend.length})</b>
    <small>${esc(r.requestedByName)} · Mesa ${esc(tableLabel(r.tableNumber))} pide ${esc(promoLabel(r.requestedPromotionId))}</small></span><span class="pa-go">VER</span>`;
  updateHomeBadge();
}

/* ---------- Pantalla ---------- */

export const AuthorizationsScreen = {
  mount(el) {
    if (!can("admin")) { toast("Sólo el administrador o propietario puede ver las autorizaciones", "error"); go("inicio", { replace: true }); return; }
    root = el;
    root.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
    renderBanner();
    render();
  },
  update() { if (root) render(); },
  unmount() { root?.removeEventListener("click", onClick); root?.removeEventListener("change", onChange); root = null; renderBanner(); },
};

const TABS = [["PENDING", "Pendientes"], ["APPROVED", "Aprobadas"], ["CONSUMED", "Usadas"], ["REJECTED", "Rechazadas"], ["CANCELLED", "Canceladas"], ["EXPIRED", "Expiradas"], ["ALL", "Todas"]];

function render() {
  const now = nowS();
  const all = list().sort((a, b) => (b.requestedAt || 0) - (a.requestedAt || 0));
  const count = (st) => all.filter((r) => (st === "ALL" ? true : effectiveStatus(r, now) === st)).length;
  const dates = [...new Set(all.map((r) => r.businessDate))].sort().reverse();
  const waiters = [...new Set(all.map((r) => r.requestedByName))].sort();
  const rows = all.filter((r) => (ui.tab === "ALL" || effectiveStatus(r, now) === ui.tab)
    && (!ui.date || r.businessDate === ui.date) && (!ui.waiter || r.requestedByName === ui.waiter));
  const scroll = root.querySelector(".auth-list")?.scrollTop || 0;
  root.innerHTML = `${appHeader({ subtitle: "Autorizaciones de promociones", back: "inicio" })}${demoNotice()}
  <main class="screen auth-screen">
    <h2 class="sec-title">🛡️ AUTORIZACIONES ${pendingRequests().length ? `<span class="auth-badge">${pendingRequests().length}</span>` : ""}</h2>
    <p class="muted small">Promociones fuera de su día pedidas por meseros en PEDIDOS EN MESA. Registro de sólo lectura.</p>
    <div class="auth-tabs">${TABS.map(([k, l]) => `<button class="cat-chip ${ui.tab === k ? "on" : ""}" data-action="a-tab" data-tab="${k}">${l} <small>${count(k)}</small></button>`).join("")}</div>
    <div class="auth-filters">
      <label>Fecha <select class="field" data-f="date"><option value="">Todas</option>${dates.map((d) => `<option value="${esc(d)}" ${ui.date === d ? "selected" : ""}>${esc(dayNameOf(d))} ${esc(d)}</option>`).join("")}</select></label>
      <label>Mesero <select class="field" data-f="waiter"><option value="">Todos</option>${waiters.map((w) => `<option ${ui.waiter === w ? "selected" : ""}>${esc(w)}</option>`).join("")}</select></label>
    </div>
    <div class="auth-list">${rows.map((r) => card(r, now)).join("") || `<p class="empty">No hay solicitudes ${ui.tab === "PENDING" ? "pendientes" : "con este filtro"}.</p>`}</div>
  </main>`;
  const l = root.querySelector(".auth-list"); if (l) l.scrollTop = scroll;
}

function card(r, now) {
  const st = effectiveStatus(r, now);
  const left = Math.max(0, r.requestedAt + REQUEST_TTL_MS - now);
  const me = getWaiter();
  const canResolve = st === "PENDING" && !r.direct && r.requestedById !== dataService.authUid;
  return `<article class="auth-card st-${st.toLowerCase()}">
    <div class="auth-head"><b>SOLICITUD DE PROMOCIÓN EXCEPCIONAL</b><span class="auth-st">${esc(r.direct ? "Aplicada por Admin" : REQUEST_STATUS[st] || st)}</span></div>
    <dl class="auth-dl">
      <dt>Mesa</dt><dd><b>${esc(tableLabel(r.tableNumber))}</b></dd>
      <dt>Mesero</dt><dd>${esc(r.requestedByName)} <small class="muted">(${esc(r.requestedById)})</small></dd>
      <dt>Pedido</dt><dd>${r.consumedOrderId ? `<b>${esc(r.consumedOrderId)}</b>` : `borrador ${esc(r.draftId)}`}</dd>
      <dt>Solicitada</dt><dd>${esc(fmtDate(r.requestedAt))} ${esc(fmtTime(r.requestedAt))}</dd>
      <dt>Día en Ecuador</dt><dd>${esc(dayNameOf(r.businessDate))} ${esc(r.businessDate)}</dd>
      <dt>Promoción de hoy</dt><dd>${esc(promoLabel(r.currentPromotionId))}</dd>
      <dt>Promoción solicitada</dt><dd><b>${esc(promotionById(r.requestedPromotionId)?.icon || "")} ${esc(promotionById(r.requestedPromotionId)?.name || "")}</b><br><small>${esc(promoLabel(r.requestedPromotionId))}</small></dd>
      ${r.reason ? `<dt>Motivo</dt><dd>${esc(r.reason)}</dd>` : ""}
      ${r.items ? `<dt>Productos elegibles</dt><dd>${Object.values(r.items).map((i) => `${i.quantity}× ${esc(i.productName)}`).join(" · ")}</dd>` : ""}
      ${r.resolvedAt ? `<dt>${r.status === "REJECTED" ? "Rechazada por" : "Autorizada por"}</dt><dd><b>${esc(r.resolvedByName)}</b> · ${esc(fmtDate(r.resolvedAt))} ${esc(fmtTime(r.resolvedAt))}</dd>` : ""}
      ${r.rejectionReason ? `<dt>Motivo del rechazo</dt><dd>${esc(r.rejectionReason)}</dd>` : ""}
      ${r.cancelledAt ? `<dt>Cancelada</dt><dd>${esc(fmtTime(r.cancelledAt))} por el mesero</dd>` : ""}
      ${r.consumedAt ? `<dt>Usada</dt><dd>${esc(fmtTime(r.consumedAt))} en el pedido enviado a cocina</dd>` : ""}
    </dl>
    ${st === "PENDING" ? `<div class="auth-left">⏳ Vence en ${Math.min(15, Math.ceil(left / 60000))} min</div>` : ""}
    ${canResolve ? `<div class="auth-actions">
      <button class="btn btn-danger-ghost" data-action="a-reject" data-id="${esc(r.requestId)}">RECHAZAR</button>
      <button class="btn btn-success" data-action="a-approve" data-id="${esc(r.requestId)}">APROBAR</button></div>`
      : st === "PENDING" && r.requestedById === dataService.authUid ? `<p class="muted small">No puedes resolver tu propia solicitud.</p>` : ""}
  </article>`;
}

async function onClick(e) {
  const b = e.target.closest("[data-action]");
  if (!b) return;
  if (b.dataset.action === "a-tab") { ui.tab = b.dataset.tab; render(); return; }
  const r = requests[b.dataset.id];
  if (!r) return;
  const me = getWaiter();
  if (b.dataset.action === "a-approve") {
    if (!(await confirmDialog(`¿Aprobar ${promoLabel(r.requestedPromotionId)}?`, `Mesa ${tableLabel(r.tableNumber)} · ${r.requestedByName}\nSe aplicará sólo a ese pedido.`, "APROBAR", "primary"))) return;
    await resolve(r, true, "", me, b);
  } else if (b.dataset.action === "a-reject") {
    const reason = await dialog({ title: "Rechazar solicitud", body: `Mesa ${tableLabel(r.tableNumber)} · ${r.requestedByName} · ${promoLabel(r.requestedPromotionId)}`,
      input: { placeholder: "Motivo del rechazo (opcional)" }, confirmText: "RECHAZAR", tone: "danger" });
    if (reason === null) return;
    await resolve(r, false, reason, me, b);
  }
}

async function resolve(r, approve, reason, me, btn) {
  if (!dataService.adapter.isConnected()) { toast("Sin conexión: no se registró la resolución. Intenta de nuevo al reconectar.", "error", 5000); return; }
  btn.disabled = true; btn.textContent = "Guardando…";
  try {
    await dataService.resolvePromoRequest(r.requestId, approve, me, reason);
    toast(approve ? "✅ Promoción autorizada. El mesero ya la recibió." : "Solicitud rechazada", approve ? "success" : "info");
  } catch (err) {
    // La primera resolución gana: si otro Admin ya resolvió o venció, el servidor lo rechaza.
    const fresh = await dataService.getPromoRequest(r.requestId).catch(() => null);
    const st = fresh ? effectiveStatus(fresh, nowS()) : "";
    toast(st && st !== "PENDING" ? `No se aplicó: la solicitud ya está ${REQUEST_STATUS[st]?.toLowerCase()}${fresh.resolvedByName ? ` (por ${fresh.resolvedByName})` : ""}.` : "Sin conexión o sin permiso: no se registró.", "error", 6000);
  } finally { if (root) render(); }
}

function onChange(e) {
  const f = e.target.dataset.f;
  if (!f) return;
  ui[f] = e.target.value; render();
}
