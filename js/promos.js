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
export const promoLabel = (id) => {
  const p = promotionById(id);
  if (!p) return "Sin promo";
  return p.type === "combo" || p.day >= 4 ? `${p.short} — ${p.title} por $${p.price.toFixed(2)}${p.type === "combo" ? " en total" : ""}` : `${p.short} — ${p.title} a $${p.price.toFixed(2)}`;
};

/**
 * CATÁLOGO ÚNICO DE PROMOCIONES (pedidos en mesa y, para lunes–miércoles, WhatsApp).
 *  type "unit":  precio promocional por unidad para los productos listados.
 *  type "combo": un grupo de `quantity` productos elegibles por `price` EN TOTAL.
 *  day: 1 = lunes … 4 = jueves (zona America/Guayaquil).
 *  status "active" | "inactive". Fuera de su día requiere autorización de un Admin.
 * Los ids de productos son los reales del catálogo. Para agregar una promoción basta
 * con añadirla aquí (y su precio/productos en database.rules.json, que lo verifica).
 * IMPORTANTE: mismos ids, productos y precios en database.rules.json.
 */
const Q3 = ["p-quesadilla-res", "p-quesadilla-pollo", "p-quesadilla-pastor"];
const BC3 = ["p-burrito-clasico-res", "p-burrito-clasico-pollo", "p-burrito-clasico-pastor"];
const BG3 = ["p-burrito-gratinado-res", "p-burrito-gratinado-pollo", "p-burrito-gratinado-pastor"];
const T3 = ["p-taco-carne-de-res", "p-taco-pollo", "p-taco-al-pastor"];
const COCTELES = ["p-frozen-para-ninos", "p-mexican-flag", "p-ronchata", "p-margarita-jamaiquina", "p-fizzy-mango", "p-mojituna-azteca",
  "p-canequila", "p-mojito", "p-pina-colada", "p-cuba-libre", "p-daiquiri", "p-tequila-sunrise", "p-laguna-azul", "p-margarita", "p-la-catrina", "p-morir-sonando"];
export const PROMOTIONS = [
  { id: "mon", day: 1, type: "unit", status: "active", requiresAuthorizationOffDay: true, icon: "🧀",
    name: "LUNES DE QUESADILLAS", label: "Lunes de Quesadilla", short: "Lunes", title: "Quesadillas", price: 2, ids: Q3,
    conditions: "Precio por unidad. Sólo quesadillas de res, pollo o pastor." },
  { id: "tue", day: 2, type: "unit", status: "active", requiresAuthorizationOffDay: true, icon: "🌯",
    name: "MARTES DE BURRITOS CLÁSICOS", label: "Martes de Burritos", short: "Martes", title: "Burritos clásicos", price: 2, ids: BC3,
    conditions: "Precio por unidad. Sólo burritos clásicos de res, pollo o pastor (no gratinados)." },
  { id: "wed", day: 3, type: "unit", status: "active", requiresAuthorizationOffDay: true, icon: "🌮",
    name: "MIÉRCOLES DE TACOS", label: "Miércoles de Tacos", short: "Miércoles", title: "Tacos", price: 1, ids: T3,
    conditions: "Precio por unidad. Sólo tacos de res, pollo o pastor." },
  { id: "thu-2quesadillas", day: 4, type: "combo", status: "active", requiresAuthorizationOffDay: true, icon: "🧀",
    name: "2 QUESADILLAS POR $5.00", short: "Jueves", title: "2 quesadillas", quantity: 2, price: 5, ids: Q3,
    conditions: "Combo de 2 quesadillas (res, pollo o pastor). $5.00 en total." },
  { id: "thu-2burritos", day: 4, type: "combo", status: "active", requiresAuthorizationOffDay: true, icon: "🌯",
    name: "2 BURRITOS CLÁSICOS POR $5.00", short: "Jueves", title: "2 burritos clásicos", quantity: 2, price: 5, ids: BC3,
    conditions: "Combo de 2 burritos clásicos (res, pollo o pastor). $5.00 en total." },
  { id: "thu-2gratinados", day: 4, type: "combo", status: "active", requiresAuthorizationOffDay: true, icon: "🧀",
    name: "2 BURRITOS GRATINADOS POR $6.00", short: "Jueves", title: "2 burritos gratinados", quantity: 2, price: 6, ids: BG3,
    conditions: "Combo de 2 burritos gratinados (res, pollo o pastor). $6.00 en total." },
  { id: "thu-3tacos", day: 4, type: "combo", status: "active", requiresAuthorizationOffDay: true, icon: "🌮",
    name: "3 TACOS POR $5.00", short: "Jueves", title: "3 tacos", quantity: 3, price: 5, ids: T3,
    conditions: "Combo de 3 tacos (res, pollo o pastor). $5.00 en total." },
  { id: "thu-bandeja-carnal", day: 4, type: "unit", status: "active", requiresAuthorizationOffDay: true, icon: "🍱",
    name: "BANDEJA CARNAL A $12.00", short: "Jueves", title: "Bandeja Carnal", price: 12, ids: ["p-bandeja-carnal"],
    conditions: "Bandeja Carnal con su composición normal del catálogo. Precio por bandeja." },
  { id: "thu-bandejalandia", day: 4, type: "unit", status: "active", requiresAuthorizationOffDay: true, icon: "🍱",
    name: "BANDEJALANDIA A $9.00", short: "Jueves", title: "Bandejalandia", price: 9, ids: ["p-bandejalandia"],
    conditions: "Bandejalandia con su composición normal del catálogo. Precio por bandeja." },
  // Viernes: bebidas (estación mesero, no van a cocina). Bebidas con alcohol sólo para mayores de edad.
  { id: "fri-cantarito", day: 5, type: "unit", status: "active", requiresAuthorizationOffDay: true, icon: "🏺",
    name: "CANTARITO A $3.00", short: "Viernes", title: "Cantarito", price: 3, ids: ["p-cantarito"],
    conditions: "Precio por unidad. Sólo Cantarito (no medio cántaro ni cántaro entero). Bebida con alcohol: sólo mayores de edad." },
  { id: "fri-cocteles", day: 5, type: "unit", status: "active", requiresAuthorizationOffDay: true, icon: "🍹",
    name: "CÓCTELES A $3.00", short: "Viernes", title: "Cócteles", price: 3, ids: COCTELES,
    conditions: "Precio por unidad. Todos los cócteles. Los que llevan alcohol: sólo mayores de edad." },
  { id: "fri-2micheladas", day: 5, type: "combo", status: "active", requiresAuthorizationOffDay: true, icon: "🍺",
    name: "2 MICHELADAS PILSENER POR $5.00", short: "Viernes", title: "2 micheladas Pilsener", quantity: 2, price: 5, ids: ["p-michelada-pilsener"],
    conditions: "Combo de 2 Micheladas Pilsener. $5.00 en total. Bebida con alcohol: sólo mayores de edad." },
];
export const PROMO_DAYS = [
  { day: 1, name: "Lunes", title: "LUNES DE QUESADILLAS" },
  { day: 2, name: "Martes", title: "MARTES DE BURRITOS CLÁSICOS" },
  { day: 3, name: "Miércoles", title: "MIÉRCOLES DE TACOS" },
  { day: 4, name: "Jueves", title: "JUEVES DE COMBOS" },
  { day: 5, name: "Viernes", title: "VIERNES DE BEBIDAS" },
];
export const promotionById = (id) => PROMOTIONS.find((p) => p.id === id) || null;
/** Promociones activas HOY en Ecuador (ids). */
export const todayPromotionIds = (date) => { const wd = restaurantWeekday(date); return PROMOTIONS.filter((p) => p.day === wd && p.status === "active").map((p) => p.id); };

/** Vista de compatibilidad: promociones unitarias lunes–miércoles (usada por WhatsApp). */
export const PROMOS = Object.fromEntries(PROMOTIONS.filter((p) => ["mon", "tue", "wed"].includes(p.id)).map((p) => [p.id, { ...p, weekday: p.day }]));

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
  if (!day || day === today || todayPromotionIds().includes(day)) return true;
  const todayDay = PROMO_DAYS.find((g) => g.day === restaurantWeekday());
  const todayText = todayPromotionIds().length ? todayDay.title : "Sin promo";
  const p = PROMOS[day] || promotionById(day);
  if (!PROMOS[day]) { // promociones de mesa (jueves, combos…): misma advertencia
    return confirmDialog(`${p.icon} ${p.name} no corresponde a hoy`,
      `Hoy en Ecuador corresponde: ${todayText}.\n¿Aplicar igualmente esta promoción a este pedido?`, "Sí, aplicar", "danger");
  }
  return confirmDialog(`${p.icon} ${p.label} no corresponde a hoy`,
    `Hoy en Ecuador corresponde: ${PROMOS[today] ? PROMOS[today].label : todayText}.\n¿Aplicar igualmente la promoción de ${p.short.toLowerCase()} a este pedido?`, "Sí, aplicar", "danger");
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
