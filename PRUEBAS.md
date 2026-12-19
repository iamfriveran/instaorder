# INSTAOrder — Pruebas

Pruebas automatizadas ejecutadas el 19-nov-2026 con un navegador Chromium real (Playwright), en **MODO DEMO LOCAL**: un teléfono simulado (390×844) como mesero y una tablet simulada (1280×800 y 820×1180) como cocina, sincronizados en tiempo real. Resultado: **37/37 verificaciones correctas** + prueba de actualización del Service Worker.

> El modo demo usa la misma lógica de negocio (`DataService`) que Firebase; sólo cambia el transporte. Las pruebas contra un proyecto Firebase real quedan **pendientes** porque requieren tus credenciales (ver abajo).

## Pruebas obligatorias

| # | Escenario | Resultado esperado | Estado |
|---|---|---|---|
| 1 | Mesero crea una orden | Aparece en cocina inmediatamente | ✅ Superada |
| 2 | Llega una orden nueva a cocina | La tarjeta parpadea hasta aceptar | ✅ Superada (animación `kBlink` activa) |
| 3 | Cocina acepta | Se detiene el parpadeo y sigue activa | ✅ Superada |
| 4 | Cocina completa | Sale del panel y queda en el historial | ✅ Superada |
| 5 | Mesero recibe orden lista | "MESA XX – ¡PEDIDO LISTO PARA SERVIR!" parpadeando | ✅ Superada |
| 6 | Mesero acepta la notificación | El parpadeo se detiene sólo para esa orden | ✅ Superada |
| 7 | Tres órdenes listas del mismo mesero | Cada alerta es independiente | ✅ Superada (se aceptó la del medio; quedaron las otras 2) |
| 8 | Dos meseros simultáneos | Cada orden guarda quién la tomó | ✅ Superada (Carlos ×3, María ×1); la alerta de María no le apareció a Carlos |
| 9 | Pérdida de conexión | Indica desconexión y no finge envíos | ✅ Superada (orden marcada "NO ENVIADA — SIN CONEXIÓN"; cocina no la recibió; mesa en "Pendiente de enviar") |
| 10 | Vuelve la conexión | Se sincroniza sin duplicar | ✅ Superada (se envió exactamente 1 vez) |
| 11 | Varios toques en "Enviar" | Una sola orden | ✅ Superada |
| 12 | Actualización del código en GitHub | Nueva versión sin perder órdenes | ✅ Superada (aviso "Actualizar ahora", caché nueva, borradores conservados) |

## Verificaciones adicionales superadas
- Reintento con el mismo `orderId` desde la bandeja de salida → no duplica.
- Notas por producto y nota general guardadas y destacadas en cocina.
- Ningún total, subtotal ni IVA en pantalla.
- Marcar productos como preparados (opcional).
- Registro de eventos completo: creada, enviada, aceptada, completada, notificación recibida y aceptada.
- Mesa vuelve a "Disponible" cuando su orden termina (no queda bloqueada).
- Historial: filtros por mesa, mesero, número de orden y fecha; detalle con tiempos.
- Orden de corrección visible en cocina como "CORRECCIÓN DE LA ORDEN #…".
- Configuración: agregar mesero, cambiar número de mesas (20 → 24), PIN.

## Pendientes (requieren tu proyecto Firebase y dispositivos reales)
- [ ] Repetir pruebas 1–12 con Firebase configurado (2 teléfonos + 1 tablet).
- [ ] Verificar en el simulador de reglas de Firebase: borrar una orden → **denegado**; editar productos de una orden enviada → **denegado**.
- [ ] Modo `AUTH_MODE = "email"` con roles (`requireRoles: true`).
- [ ] Desconectar el Wi‑Fi de la tablet durante 1 min con pedidos entrando; verificar banner rojo y recuperación.
- [ ] Sonido y vibración en un iPhone y un Android reales (incluido modo silencio).
- [ ] Instalación PWA en iPhone (Safari) y Android (Chrome).
- [ ] Prueba de carga en hora pico (ej. 30 órdenes en 10 min).

## v1.1.0 — Instalación en teléfonos (20-nov-2026)
- ✅ Botón "Instalar INSTAOrder" visible en navegador; oculto al abrir como app instalada.
- ✅ En iPhone (Safari simulado) el botón muestra las instrucciones de "Añadir a pantalla de inicio".
- ✅ Pantalla Ayuda e instalación (#/ayuda) con estado de conexión.
- ✅ Actualización: aviso "Nueva versión disponible · ACTUALIZAR AHORA", caché nueva, borradores conservados.
- ✅ Regresión: 37/37 verificaciones + separación de bebidas.
- [ ] Instalación real en Android (Chrome) y iPhone (Safari) — pendiente en dispositivos.
- [ ] Compilar el APK en Android Studio e instalarlo — pendiente (no se pudo compilar en este entorno).

## v1.2.0 — Usuarios y roles (20-nov-2026, simulación en modo demo)
- ✅ Configuración inicial: el primer usuario queda como Admin.
- ✅ Admin crea usuarios con roles múltiples (Mesero+Cocina) y tablet compartida.
- ✅ Cada usuario sólo ve sus modos; un mesero no puede entrar a cocina.
- ✅ Las órdenes guardan el usuario con sesión; la tablet compartida registra al cocinero elegido.
- ✅ Alerta "listo" llega sólo a su mesero; cambio de contraseña propia.
- ✅ Desactivar cuenta bloquea la app de esa persona al instante.
- ✅ "Olvidó su contraseña" prepara una cuenta nueva con los mismos roles.
- ✅ Regresión 37/37 + bebidas.
- [ ] Pendiente con Firebase real: reglas nuevas (no hay emulador en este entorno). Probar tras activar: que un usuario desactivado no pueda leer órdenes y que un mesero no pueda completar una orden.

## v1.3.0 — Pedidos externos (PedidosYa), OCR e historial permanente (20-nov-2026)
OCR probado con Tesseract.js 5.1.1 real (mismo motor que usa el teléfono) sobre la captura real #148 y dos variantes generadas a partir de ella.

| # | Prueba | Resultado |
|---|---|---|
| 1 | OCR captura real #148 | ✅ #148 · Elvis Steven Zumbana · producto reconocido como **Promo 2 – Doble Antojo** |
| 2 | Tiempo − 15 + | ✅ 15 min (variante); captura real: 11 min. No se confunde con 2374595122 ni con la cédula |
| 3 | 7:30 PM + 15 min | ✅ 7:45 PM |
| 4 | Tiempo no reconocido | ✅ aviso rojo, campo editable, confirmación explícita para enviar sin tiempo |
| 5 | Productos y cantidades (5 productos, 2Por) | ✅ Quesadilla Full, Burrito Clásico Res, 2× Horchata, Agua de Jamaica |
| 6 | Producto en varias líneas | ✅ "1 burrito res+1 / quesadilla / res+gaseosa 300ml" unido en un solo producto (promo) |
| 7 | Duplicado | ✅ "ESTA ORDEN YA FUE REGISTRADA", no se creó otra |
| 8 | Llega a cocina | ✅ al instante, parpadeando, con hora objetivo y cuenta regresiva |
| 9 | Aceptar | ✅ deja de parpadear |
| 10 | Completar | ✅ sale del panel de cocina, alerta de despacho |
| 11 | Alerta al mesero | ✅ "LISTO PARA DESPACHAR", se apaga al confirmar |
| 12 | Historial permanente | ✅ la orden sigue tras confirmar despacho (eventos DISPATCHED, etc.) |
| 13 | Historial compartido | ✅ mismo historial en teléfono del mesero y tablet de cocina |
| 14 | Pedido de mesa | ✅ también permanece tras aceptar la alerta |
| 15 | Mesa + externo simultáneos | ✅ ambos en cocina; el externo no ocupa ninguna mesa |
| 16 | Desconexión | ✅ (pruebas anteriores) sin conexión no se envía ni se verifica; borrador guardado |
| 17 | Actualización | ✅ aviso de versión nueva, caché nueva, datos intactos |
| — | Regresión | ✅ 37/37 + bebidas + usuarios |

Pendiente en real: probar con varias capturas reales de PedidosYa (distintos productos, combos, notas del cliente) y en los teléfonos del restaurante; publicar las reglas nuevas y verificar en Firebase.

## v1.3.1 — Correcciones con la captura real #154 (20-nov-2026)
- ✅ #154 · Cris Benalcazar · 10 min · "2 tacos de carne + guacamole + gaseosa" → **Promo 1 – Combo Taquero**.
- ✅ Si el lector confunde "#" con "4" ("4154"), se recupera 154 comparando con la barra superior "#154 - 237…".
- ✅ El cliente ya no se toma del correo de facturación ("…@invoices.pedidosya.com").
- ✅ "gaseosa" ya no se confunde con Soda 1 Litro dentro de un combo; "carne" = "res".
- ✅ El campo vacío de número de orden ya no muestra "148" de ejemplo.
- ✅ #148 (real), variantes 15 min y 5 productos: siguen correctas.

## v1.4.0 — Disponibilidad de ingredientes (22-nov-2026, modo demo con 2 teléfonos + tablet)
| # | Prueba | Resultado |
|---|---|---|
| 1 | RES agotada | ✅ los 23 productos con res obligatoria bloqueados (tacos, quesadillas, burritos, chimichangas, nachos, fajitas, doritos, flautas, Promo 1 y 2) |
| 2 | Mensaje | ✅ "🔴 Producto no disponible · Agotado: Res" |
| 3 | Selección | ✅ botón + deshabilitado; tocar el producto no lo agrega |
| 4 | POLLO agotado | ✅ productos de pollo y Promo 3 (res/pollo) bloqueados |
| 5 | Independientes | ✅ pollo/cerdo siguen disponibles con res agotada |
| 6 | A elección | ✅ Bandejas siguen disponibles "Sin Res: elige otra opción" |
| 7 | Restaurar | ✅ todo vuelve a estar disponible al instante |
| 8 | Sincronización | ✅ el segundo teléfono se actualizó sin recargar |
| 9 | Carrito abierto | ✅ "NO SE PUEDE ENVIAR EL PEDIDO", no se envió; al quitar el producto se envió bien |
| 10 | Pedido externo aceptado | ✅ no se modificó |
| 11 | Historial | ✅ ninguna orden previa cambió |
| 12 | Actualización | ✅ caché nueva, datos intactos; el estado vive en Firebase |
| — | Opcional (guacamole) | ✅ Taco Al Pastor se vende con nota "SIN GUACAMOLE (agotado)"; Promo 1 (lleva guacamole) bloqueada |
| — | Registro | ✅ 6 cambios registrados con hora y persona |
| — | Regresión | ✅ 37/37, bebidas, usuarios, pedidos externos |

Pendiente en real: publicar las reglas y probar con la tablet y los teléfonos del restaurante.

## v1.4.2 — Tortillas por uso + atajo 🏠 (22-nov-2026)
- ✅ Tortilla de tacos agotada → 10 bloqueados (6 tacos, 2 bandejas, Promo 1 y 3).
- ✅ Tortilla de burritos y quesadillas agotada → 21 bloqueados (7 quesadillas, 10 burritos/chimichangas, 2 bandejas, Promo 2 y 3).
- ✅ Tortilla de flautas agotada → 3 flautas.
- ✅ "Tortilla de maíz" y "Tortilla de trigo" retiradas; un catálogo guardado con ellas se convierte solo a las nuevas.
- ✅ Botón 🏠 en la cabecera de todas las pantallas (mesero, externos, cocina, historial, configuración, ayuda, ingredientes); si hay cambios sin guardar, pregunta antes.
- ✅ Regresión: 37/37, ingredientes, birria, bebidas, pedidos externos.

## v1.4.3 — Opciones de producto en PedidosYa (orden #159, 23-nov-2026)
Causa del "1 × BURRITO GRATINADO RES" en la #159: el recuadro de opciones de la Promo 2 ("1Por Elige tu salsa · Extra · 1Por Salsa cheddar") se leyó como productos aparte, y "Salsa cheddar" se emparejó con el Burrito Gratinado Res por su descripción.
- ✅ Las opciones (líneas "1Por" con sangría dentro del recuadro) ahora son NOTA del producto: Promo 2 → "Salsa cheddar (extra)".
- ✅ Un producto suelto ya no se elige sólo por su descripción: debe coincidir alguna palabra del nombre.
- ✅ Productos dudosos (amarillo) piden confirmación explícita antes de enviar.
- ✅ #148, #154, #159 reales y variantes: correctas.

## v1.4.4 — Formato nuevo de PedidosYa (orden #160, 25-nov-2026)
Causa: PedidosYa cambió "1Por" por "1x" y "Cliente" por "Customer"; el lector no reconocía productos ni cliente. El teléfono además leyó 4 en vez de 6 minutos.
- ✅ Acepta "1Por", "1x" y "1×"; "Cliente" y "Customer".
- ✅ Segunda lectura de verificación de MINUTOS y NÚMERO DE ORDEN (sólo dígitos); si no coincide, usa la verificada y avisa.
- ✅ Quita la letra suelta del ícono del cliente ("A Niky Garzón" → "Niky Garzón").
- ✅ #160: 160 · Niky Garzón · 6 min · Promo 2 (nota: Salsa agria (extra)).
- ✅ #148, #154, #159 y variantes siguen correctas, también a media resolución.

## v1.5.0 — Pedidos por WhatsApp (27-nov-2026, modo demo)
- ✅ Pedidos externos › dos opciones: PEDIDOS YA (subir captura / ingreso manual) y PEDIDOS POR WHATSAPP (ingreso manual).
- ✅ Celular, nombre, tiempo (− / + de 5 min), productos con pestañas de categorías y buscador, con precio.
- ✅ Total: Promo 2 ($7.99) + 2 Horchata ($1.25) = $10.49; + envío $1.50 = $11.99. Texto del total editable ("· pago en efectivo").
- ✅ Imagen del pedido (1080 px) con logo, productos, precios, envío, total y tiempo; en computadora se descarga y abre wa.me/5939…; en teléfono usa Compartir.
- ✅ 0991234567, 991234567 y +593 99 123 4567 → 593991234567.
- ✅ Cocina recibe WHATSAPP #1001 en verde, sin precios, con cuenta regresiva; alerta de despacho al mesero; historial con filtro WhatsApp y total.
- ✅ Productos con ingrediente agotado bloqueados también en WhatsApp.
- ✅ Regresión: 37/37, pedidos externos (OCR), ingredientes, bebidas, atajo 🏠.
- [ ] Probar "Compartir → WhatsApp" en un teléfono real (Android/iPhone).

## v1.5.1 — Promoción del día en Pedidos por WhatsApp (27-nov-2026, modo demo)
- ✅ Selector: Sin promo · Lunes (Quesadilla $2) · Martes (Burritos $2) · Miércoles (Tacos $1); se preselecciona el día de hoy si es lunes a miércoles.
- ✅ Sólo aplica a: Quesadilla Queso/Res/Pollo/Pastor/Campechano; Burrito Clásico Res/Pollo/Pastor; Taco Carne de Res/Pollo/Al Pastor. Quesadilla Birria, Burritos Gratinados, etc. mantienen su precio.
- ✅ Pedido de prueba (2 Quesadilla Res, 1 Quesadilla Birria, 1 Burrito Clásico Pollo, 3 Taco Pollo): Sin promo $23.50 · Lunes $20.00 · Martes $21.75 · Miércoles $19.00.
- ✅ Cambiar de día recalcula todo el pedido; resumen muestra "promo · antes $x"; imagen y mensaje muestran el nombre de la promo; total guardado correcto.
- ✅ Regresión WhatsApp v1.5.0 y 37/37.

## v1.5.2 — Costo de desechables en Pedidos por WhatsApp (27-nov-2026, modo demo)
- ✅ Nuevo casillero "Desechables" (nombre y monto editables) junto a "Envío"; acepta 0,50 o 0.50.
- ✅ Subtotal $4.00 + envío $1.50 + desechables $0.50 = $6.00; con sólo desechables $4.50; el texto del total se actualiza solo.
- ✅ Imagen y mensaje muestran Envío y Desechables en líneas separadas; se conserva al recargar.
- ✅ Se guarda totalAmount 6 y extraCharge 2 (envío + desechables); cocina sin precios. No requiere cambiar reglas de Firebase.
- ✅ Regresión WhatsApp, promociones y 37/37.

## v1.5.3 — Sólo imagen al cliente (27-nov-2026, modo demo)
- ✅ En teléfono, "Compartir" envía únicamente la imagen (sin el texto debajo).
- ✅ En computadora se descarga la imagen y se abre el chat wa.me/5939… sin mensaje escrito.

## v1.5.4 — Marcar orden como servida (mesero o Admin) (07-dic-2026, modo demo usuarios)
- ✅ Caso real: Carlos envía Mesa 05 y se va; cocina completa; la orden queda "Lista para servir".
- ✅ Otro mesero sin rol Admin (Luis) NO ve el botón.
- ✅ Admin (Francisco) ve en la mesa "✅ Marcar #1001 como SERVIDA (mesero: Carlos)" y en Mis pedidos la sección "🛡️ Listos de otros meseros (Admin)".
- ✅ Confirmación indica que se cierra a nombre del Admin; la orden pasa al historial (acknowledgedBy = Francisco) y la Mesa 05 vuelve a Disponible.
- ✅ El mesero dueño también puede marcarla servida desde la mesa o Mis pedidos (además de la alerta).
- ✅ No requiere cambiar reglas de Firebase (ya permitían al Admin).

## v1.6.0 — Promoción del día automática en mesa y WhatsApp (17-dic-2026, modo demo, reloj simulado)
- ✅ Lunes 14, Martes 15, Miércoles 16 (dic-2026): mesa y WhatsApp seleccionan solos Lunes/Martes/Miércoles en verde.
- ✅ Jueves a domingo (17–20): Sin promo seleccionado en ambos módulos.
- ✅ Precio promo sólo en los 9 ids elegibles; Quesadilla Queso/Campechano/Birria/Full, Burritos Gratinados/Birria, Taco Birria/Campechano/Full y Taco Bowl mantienen precio normal (todos los días).
- ✅ Mesa: promos de otros días bloqueadas (🔒). WhatsApp: elegir otro día pide confirmación; "Cancelar" mantiene la de hoy.
- ✅ Mesa miércoles: resumen muestra "Miércoles de Tacos" y "Promo $1.00"; no se agregan totales; orden guardada con Taco Pollo $1 y Taco Birria $2.75.
- ✅ Agotado RES el miércoles: Taco Carne de Res bloqueado ("Producto no disponible"), Taco Pollo sigue a $1.00; al restablecer RES vuelve a $1.00.
- ✅ Historial al día siguiente: precios guardados sin cambios.
- ✅ App abierta martes 23:59:30 → a medianoche cambia sola a Miércoles y avisa que el burrito vuelve a $3.75.
- ✅ Pedido sin enviar de ayer: al tocar ENVIAR aparece "Cambió la promoción del día" con el cambio de precio; no se envía hasta volver a tocar ENVIAR.
- ✅ Teléfono con zona Asia/Tokyo (jueves local) usa el miércoles de Ecuador.
- ✅ Regresión: 37/37, WhatsApp, desechables, solo imagen, marcar servida, bebidas, atajo 🏠, PedidosYa/OCR (#148 sin cambios), ingredientes.
- [ ] Verificar en teléfonos reales (Android/iPhone) tras publicar.

## v1.6.1 — Selección manual de promo en mesa igual que WhatsApp (17-dic-2026, modo demo, reloj simulado)
- ✅ Auto: lunes/martes/miércoles/jueves → Lunes/Martes/Miércoles/Sin promo en verde.
- ✅ Sin candados; jueves + Lunes → advertencia idéntica a WhatsApp (mismo componente). Cancelar: sigue Sin promo y precios normales. Sí, aplicar: Lunes en verde, Quesadilla Res $2.00; Taco Birria normal.
- ✅ Martes y Miércoles fuera de fecha: advertencia y se aplican tras confirmar.
- ✅ Revisión: se mantienen promo manual, cantidades (2×) y nota ("Sin cebolla"); volver, segundo plano y 40 s de temporizadores no la reinician.
- ✅ ENVIAR no la rechaza ni restablece; orden guardada con Quesadilla Res $2.00 ×2.
- ✅ Nuevo pedido en la mesa → vuelve a Sin promo (día actual). Otra mesa y WhatsApp no se ven afectados. Dos meseros (dos teléfonos): la selección de uno no afecta al otro.
- ✅ Promo elegida con el pedido aún vacío se conserva al agregar productos.
- ✅ Res agotada con Miércoles manual: Taco Carne de Res sigue bloqueado.
- ✅ Cambio real de día (23:59 → 00:00) vuelve a la promo automática del nuevo día con aviso.
- ✅ Historial intacto. Regresión: 41/41 promos, 37/37, WhatsApp, desechables, marcar servida, bebidas, PedidosYa/OCR, ingredientes.

## v1.7.0 — Autorización de promociones excepcionales en mesa (17-dic-2026, modo demo usuarios, reloj simulado martes 15-dic)
Usuarios de prueba: Francisco (Admin), Ana (Admin), Carlos (Mesero). 37/37 comprobaciones:
- ✅ Martes se aplica solo, sin aprobación. Mesero elige Miércoles → "AUTORIZACIÓN REQUERIDA" (hoy corresponde: Martes — Burritos clásicos a $2.00), motivo opcional, CANCELAR / SOLICITAR APROBACIÓN.
- ✅ CANCELAR no crea nada. SOLICITAR crea 1 solicitud PENDING (motivo, mesa, productos elegibles). Doble toque y otra promo durante la espera no crean duplicados.
- ✅ Mientras está pendiente: precios sin cambio, puede seguir agregando productos; ENVIAR avisa y no envía.
- ✅ Mesero NO puede aprobar su propia solicitud, ponerla APPROVED directamente ni crear una aplicación directa (rechazado).
- ✅ Admin: contador AUTORIZACIONES (1) y aviso fijo en tiempo real; otro Admin que abre la app después ve la pendiente; detalle completo (mesa, mesero e id, borrador, fecha/hora, día en Ecuador, promo actual y solicitada, motivo, productos).
- ✅ Aprobar → el mesero recibe "PROMOCIÓN AUTORIZADA · Autorizado por: Francisco"; Miércoles en verde; Taco Pollo $1.00; cantidades conservadas.
- ✅ Segundo Admin con pantalla vieja no puede rechazar algo ya aprobado (la primera resolución gana).
- ✅ Envío: orden con appliedPromotionId "wed", promotionRequestId y "autorizada por Francisco"; la solicitud pasa a CONSUMED en la misma escritura; no se puede reutilizar.
- ✅ Nuevo pedido en la mesa → vuelve a Martes.
- ✅ Rechazo con motivo → "PROMOCIÓN NO AUTORIZADA"; sigue Martes; producto y nota intactos.
- ✅ Cancelada → no se puede aprobar. A los 16 min → EXPIRADA en todos los dispositivos y no se puede aprobar.
- ✅ Sin conexión: no se simula el envío de la solicitud ni cambia la promo.
- ✅ Admin en modo mesero: confirmación "Sí, aplicar" y queda registrada como "Aplicada por Admin".
- ✅ Historial de autorizaciones (todas, sólo lectura) y filtro por mesero; pedido enviado sin cambios.
- ✅ Regresión: promos 41/41, selección manual 24/24, 37/37, WhatsApp, desechables, solo imagen, marcar servida, bebidas, usuarios, atajo 🏠, PedidosYa/OCR, ingredientes.
- [ ] PENDIENTE: probar las reglas de Firebase (database.rules.json) en el proyecto real: el emulador de Firebase no se puede descargar en este entorno. En modo demo se simulan con la misma lógica.
- [ ] PENDIENTE: probar en teléfonos reales (Android/iPhone).

## v1.8.0 — Pestaña PROMOCIONES centralizada + combos del jueves (18-dic-2026, modo demo, reloj simulado 14–18 dic)
Configuración: las 9 promociones de js/promos.js coinciden con las de las reglas (ids, días, tipo, precio, productos) y todos los productos existen en el catálogo.
Pestaña y combos (39/39):
- ✅ Lunes a viernes: 4 grupos por día, 9 promociones, Promos 1–3 se mantienen; el día de hoy en verde con "PROMOCIÓN ACTIVA HOY" (viernes: ninguno); jueves con 6 promociones; las de otros días tienen su botón (no bloqueado).
- ✅ Miércoles: Taco Pollo $1.00 en la categoría Tacos (sin entrar a la pestaña); Taco Birria normal.
- ✅ Jueves: Bandeja Carnal $12 y Bandejalandia $9 en Bandejas; Quesadilla Res sigue $3.75 (el combo no se aplica a productos sueltos).
- ✅ Combo 3 tacos: selector con 3 filas; AGREGAR deshabilitado hasta completar; se guarda Res×1 + Pollo×2 con el mismo combo, precio total $5 (sin precio unitario). Un taco suelto no se mezcla con el combo.
- ✅ Resumen agrupa "COMBO: 3 TACOS POR $5.00 · $5.00 en total" sin +/−; combo incompleto (alterado) → "No se puede enviar … incompleto" y no se envía.
- ✅ Combo 2 gratinados pastor con nota en una unidad ("Sin frejol") + Bandeja Carnal $12 → orden guardada con combo, nota y promoción; cocina muestra "🎁 COMBO: …" sin precios.
- ✅ RES agotada: la pestaña muestra disponibilidad parcial; en el selector Res deshabilitado; al restablecer vuelve a "Disponible".
- ✅ Admin aplica Lunes un jueves (confirmación "Hoy corresponde: JUEVES DE COMBOS"): quesadilla $2 sólo en ese pedido; Martes NO queda habilitado; segunda excepción en el mismo pedido bloqueada; otra mesa sin cambios.
- ✅ Historial igual al día siguiente.
Autorizaciones con usuarios (18/18), martes, mesero Carlos y Admin Francisco:
- ✅ Bandeja Carnal del jueves → "AUTORIZACIÓN REQUERIDA" → solicitud PENDING con promo, mesa, mesero, producto y motivo; precio sin cambio mientras espera; mesero no puede aprobarse.
- ✅ Admin recibe en tiempo real y ve la promoción específica; aprueba → mesero avisado; sólo Bandeja Carnal a $12 (Bandejalandia y combos siguen requiriendo autorización).
- ✅ Orden con exceptionPromotionId y solicitud CONSUMED; no reutilizable; pedido nuevo vuelve a precios del día.
- ✅ Rechazo de combo → aviso con motivo, sin combo, borrador intacto. Combo agregado a mano sin autorización → se convierte a precio normal.
- ✅ WhatsApp sin cambios (lunes–miércoles automáticos, jueves "Sin promo", 2 tacos el miércoles = $2.00).
- ✅ Regresión: 37/37, WhatsApp, desechables, solo imagen, marcar servida, bebidas, usuarios, atajo 🏠, PedidosYa/OCR (#148), ingredientes.
- [ ] PENDIENTE: probar database.rules.json en el Firebase real (el emulador no se puede descargar aquí).
- [ ] PENDIENTE: probar en teléfonos y tablets reales.

## v1.8.1 — Pestaña PROMOCIONES en laptop/tablet (18-dic-2026)
- ✅ "OTRAS PROMOCIONES" → "PROMOCIONES TODA LA SEMANA".
- ✅ Laptop (1366 px): lunes, martes y miércoles en 3 columnas; jueves a todo el ancho con sus 6 promociones en cuadrícula; promociones de toda la semana debajo.
- ✅ Tablet (1024 px): 2 columnas; teléfono (390 px): sin cambios (una columna).
- ✅ Regresión pestaña/combos 39/39.

## v1.9.0 — Promoción de los viernes (18-dic-2026, modo demo, reloj simulado)
- ✅ Configuración app = reglas (12 promociones).
- ✅ Viernes: grupo "VIERNES DE BEBIDAS" en verde con PROMOCIÓN ACTIVA HOY y 3 promociones; aviso "sólo mayores de edad".
- ✅ Cantarito $3.00; Medio Cántaro, Cántaro Entero y Sorbete normales. Los 16 cócteles $3.00 (incluido Frozen para Niños). Micheladas sin precio unitario de promo; combo 2 Pilsener por $5.00 (selector sólo Pilsener).
- ✅ Resumen: sección BEBIDAS con el combo ($5.00 en total) y Cantarito $3.00; sólo bebidas → no se envía nada a cocina ni a Firebase; la lista "Bebidas para servir" conserva la promoción/combo.
- ✅ Pedido mixto: a cocina sólo va el taco (precio normal).
- ✅ Jueves: cócteles normales; Admin aplica "Cócteles" del viernes sólo a ese pedido (Cantarito sigue normal). Sábado: Cantarito normal.
- ✅ Laptop: la tarjeta de cócteles muestra "VER LOS 16 CÓCTELES A $3.00" (lleva a la categoría) en vez de 16 tarjetas.
- ✅ Regresión: pestaña/combos 39/39, autorizaciones 18/18, 37/37, WhatsApp por día, WhatsApp, desechables, marcar servida, bebidas, usuarios, atajo 🏠, PedidosYa/OCR, ingredientes.

## v1.9.1 — Botón "← Volver a PROMOCIONES" (18-dic-2026)
- ✅ Desde "VER LOS 16 CÓCTELES A $3.00" se abre Cócteles con el botón "← Volver a PROMOCIONES" arriba (laptop y teléfono).
- ✅ El botón regresa a la pestaña (5 días) y desde ahí se puede agregar el Cantarito.
- ✅ Si el mesero elige otra categoría a mano, el botón desaparece.
- ✅ Regresión viernes 16/16 y pestaña/combos 39/39.
