/**
 * INSTAOrder — PROMOCIONES DEL DÍA (fuente única)
 * ===============================================
 * Usado por PEDIDOS EN MESA (js/waiter.js) y PEDIDOS POR WHATSAPP (js/whatsapp.js).
 * PedidosYa NO usa promociones.
 *
 * Para cambiar una promoción (productos o precio) se edita SÓLO este archivo.
 * La elegibilidad es por id real del catálogo (no por palabras del nombre).
 * Los precios base del catálogo nunca se modifican.
 */

import { state } from "./state.js";
import { confirmDialog } from "./ui.js";

/** Zona horaria del restaurante (Ecuador continental, sin horario de verano). */
export const RESTAURANT_TZ = "America/Guayaquil";

/** Restaurante (proyecto de un solo local). Las reglas de Firebase exigen este mismo valor. */
export const RESTAURANT_ID = "takolandia";
/** Vigencia de una solicitud PENDIENTE de promo excepcional. Debe coincidir con 900000 en database.rules.json. */
export const REQUEST_TTL_MS = 15 * 60000;
export const REQUEST_STATUS = {
  PENDING: "Pendiente", APPROVED: "Aprobada", REJECTED: "Rechazada", CANCELLED: "Cancelada", EXPIRED: "Expirada", CONSUMED: "Usada en pedido",
};
/** Estado real de una solicitud considerando el vencimiento (hora del servidor si se pasa). */
export function effectiveStatus(req, now = Date.now()) {
  if (req?.status === "PENDING" && typeof req.requestedAt === "number" && now >= req.requestedAt + REQUEST_TTL_MS) return "EXPIRED";
  return req?.status || "";
}
const DAY_NAMES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
/** Nombre del día (Ecuador) de una fecha "YYYY-MM-DD". */
export const dayNameOf = (key) => { const [y, m, d] = String(key).split("-").map(Number); return y ? DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] : ""; };
export const promoLabel = (id) => (PROMOS[id] ? `${PROMOS[id].short} — ${PROMOS[id].title} a $${PROMOS[id].price.toFixed(2)}` : "Sin promo");

/** Las claves (mon/tue/wed) se conservan por compatibilidad con borradores de WhatsApp ya guardados. */
export const PROMOS = {
  mon: {
    id: "mon", promoId: "lunes-quesadillas", weekday: 1, label: "Lunes de Quesadilla", short: "Lunes", icon: "🧀",
    title: "Quesadillas", price: 2,
    ids: ["p-quesadilla-res", "p-quesadilla-pollo", "p-quesadilla-pastor"],
  },
  tue: {
    id: "tue", promoId: "martes-burritos-clasicos", weekday: 2, label: "Martes de Burritos", short: "Martes", icon: "🌯",
    title: "Burritos clásicos", price: 2,
    ids: ["p-burrito-clasico-res", "p-burrito-clasico-pollo", "p-burrito-clasico-pastor"],
  },
  wed: {
    id: "wed", promoId: "miercoles-tacos", weekday: 3, label: "Miércoles de Tacos", short: "Miércoles", icon: "🌮",
    title: "Tacos", price: 1,
    ids: ["p-taco-carne-de-res", "p-taco-pollo", "p-taco-al-pastor"],
  },
};
// (El catálogo no tiene variantes; si se agregan, listar aquí sus ids como productos elegibles.)

const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Partes de fecha en la zona del restaurante (no depende de la zona del teléfono). */
function tzParts(date = new Date()) {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: RESTAURANT_TZ, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(date).map((x) => [x.type, x.value]));
    return { weekday: WD[p.weekday], key: `${p.year}-${p.month}-${p.day}` };
  } catch {
    // Respaldo: Ecuador es UTC-5 todo el año.
    const d = new Date(date.getTime() - 5 * 3600000);
    return { weekday: d.getUTCDay(), key: d.toISOString().slice(0, 10) };
  }
}

/** Día de la semana del restaurante: 0 = domingo … 6 = sábado. */
export const restaurantWeekday = (date) => tzParts(date).weekday;
/** Fecha del restaurante "YYYY-MM-DD". */
export const restaurantDayKey = (date) => tzParts(date).key;
/** Promo que corresponde HOY en Ecuador ("" = Sin promo de jueves a domingo). */
export function todayPromoId(date) {
  const wd = restaurantWeekday(date);
  return Object.values(PROMOS).find((p) => p.weekday === wd)?.id || "";
}

export const basePrice = (pid) => {
  const p = state.catalog?.products?.find((x) => x.id === pid);
  return typeof p?.referencePrice === "number" ? p.referencePrice : null;
};
/** Promoción aplicable a un producto con la promo seleccionada (o null). */
export const promoFor = (pid, promoId) => (PROMOS[promoId] && PROMOS[promoId].ids.includes(pid) ? PROMOS[promoId] : null);
/** Precio efectivo (promo si aplica; si no, el del catálogo). */
export const priceFor = (pid, promoId) => (promoFor(pid, promoId) ? promoFor(pid, promoId).price : basePrice(pid));

/**
 * Asegura que un borrador use la promo de HOY. Si el borrador es de otro día
 * (app abierta desde ayer, borrador viejo), vuelve a la promo automática.
 * Devuelve true si cambió la selección.
 */
export function syncDraftPromo(d) {
  const key = restaurantDayKey();
  if (d.promoDate === key && d.promoDay !== undefined) return false;
  const before = d.promoDay;
  d.promoDay = todayPromoId();
  d.promoDate = key;
  d.promoManual = false;
  return before !== undefined && before !== d.promoDay;
}

/**
 * Advertencia al elegir una promo que NO corresponde a hoy (mesa y WhatsApp).
 * Devuelve true si se puede aplicar (es la de hoy, "Sin promo", o el usuario confirmó).
 */
export async function confirmPromoChoice(day) {
  const today = todayPromoId();
  if (!day || day === today) return true;
  const p = PROMOS[day];
  return confirmDialog(`${p.icon} ${p.label} no corresponde a hoy`,
    `Hoy en Ecuador corresponde: ${PROMOS[today] ? PROMOS[today].label : "Sin promo"}.\n¿Aplicar igualmente la promoción de ${p.short.toLowerCase()} a este pedido?`, "Sí, aplicar", "danger");
}

/** Botones de PROMOCIÓN DEL DÍA (mismo diseño en mesa y WhatsApp). */
export function promoChipsHtml(selected, { action, lockOthers, money }) {
  const today = todayPromoId();
  const chip = (id, inner, extra = "") => `<button type="button" class="wa-pchip ${selected === id ? "on" : ""}" data-action="${action}" data-day="${id}" aria-pressed="${selected === id}" ${extra}>${inner}</button>`;
  return chip("", `<span>${selected === "" ? "✓ " : ""}Sin promo${today === "" ? " · hoy" : ""}</span><small>Precios normales</small>`)
    + Object.values(PROMOS).map((p) => {
      const locked = lockOthers && p.id !== today;
      return chip(p.id, `<span>${selected === p.id ? "✓ " : locked ? "🔒 " : ""}${p.icon} ${p.short}${p.id === today ? " · hoy" : ""}</span><small>${p.title} a ${money(p.price)}</small>`,
        locked ? `disabled title="Sólo se aplica los ${p.short.toLowerCase()}"` : "");
    }).join("");
}

/* ---------- Vigilancia del cambio de día ----------
 * Revisa cada 30 s, al volver de segundo plano y al recuperar el foco.
 * Emite "instaorder:promoday" cuando cambia la fecha del restaurante.
 */
let lastKey = restaurantDayKey();
function checkDay() {
  const k = restaurantDayKey();
  if (k !== lastKey) { lastKey = k; window.dispatchEvent(new CustomEvent("instaorder:promoday", { detail: { promoId: todayPromoId(), dayKey: k } })); }
}
export function startPromoWatcher() {
  if (window.__promoWatch) return;
  window.__promoWatch = setInterval(checkDay, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkDay(); });
  window.addEventListener("focus", checkDay);
}
