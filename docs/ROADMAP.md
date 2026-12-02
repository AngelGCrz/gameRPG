# Roadmap

Orden de desarrollo incremental acordado. Regla: no se empieza un bloque nuevo si hay errores críticos en el anterior. Cada bloque incluye análisis, diseño, implementación, pruebas, documentación y validación.

## Estado

| # | Bloque | Estado | Notas |
| --- | --- | --- | --- |
| 1 | Inicialización del proyecto | Hecho | Monorepo, TypeScript estricto, Vitest, e2e |
| 2 | Renderizado isométrico | Hecho | Chunks, Y-sorting, culling |
| 3 | Movimiento del jugador | Hecho | 8 direcciones, predicción y reconciliación |
| 4 | Cámara | Hecho | Seguimiento, zoom, límites, resolución |
| 5 | Colisiones | Hecho | Compartidas con el servidor (`game-core`) |
| 6 | Mapas | Hecho | Tiled, transiciones, validación |
| 7 | NPC | Hecho | Deambular, diálogo |
| 8 | Criaturas salvajes | Hecho | Decididas por el servidor |
| 9 | Encuentros | Hecho | Tablas, hora, clima, especiales |
| 10 | Captura | Hecho | Sintonía, probabilidad en el servidor |
| 11 | **Inventario** | **Hecho (2026-12-01)** | Única puerta + libro mayor, uso fuera de combate, pantalla |
| 12 | Colección | Hecho | Equipo, almacén, filtros, Códice |
| 13 | Combate PvE | Hecho | Pasivas, combos, interfaz anime |
| 14 | Experiencia y evolución | Hecho | Sendas; Reliquias pendientes |
| 15 | **Misiones** | **Hecho (2026-12-01)** | Principales, secundarias de NPC, diarias y semanales; eventos de dominio |
| 16 | Backend (NestJS, PostgreSQL, Redis) | **Siguiente** | Interfaces `Store` y `ServerConnection` listas |
| 17 | Multijugador (zonas, sincronización) | Pendiente | Depende de 16 |
| 18 | PvP | Servidor hecho | Falta la pantalla de cliente y las notificaciones en tiempo real (depende de 16) |
| 19 | Sistemas sociales | Pendiente | Amigos, chat, gremios, intercambio |

## Siguiente bloque propuesto: 16 · Backend

**Por qué ahora:** los sistemas de un solo jugador del vertical slice están completos. Lo que queda (multijugador, pantalla de PvP, social) y los puntos de confianza pendientes (`quest.talk`, `quest.visit`, la Sintonía, la curación en la Piedra de Resonancia) necesitan un servidor real. `server-core` ya no depende del navegador, así que el paso es sobre todo de infraestructura.

**Alcance propuesto (dividido en dos entregas para no mezclar riesgos):**

- **16a. Servidor de juego:**
  1. `apps/server` con NestJS: gateway WebSocket con el sobre `{ t, id, d }`, autenticación (registro, login con argon2id, tokens y ticket de WebSocket) y `GameServer.tick` cada segundo.
  2. `SocketConnection` en el cliente (misma interfaz `ServerConnection`), con reconexión. `InProcessServer` se conserva para desarrollo sin conexión.
  3. Notificaciones del servidor (misión completada, partida encontrada) en lugar de la consulta periódica.
- **16b. Persistencia:**
  4. `PostgresStore` (Drizzle) según [DATABASE.md](DATABASE.md), con migraciones. `InventoryService.apply` como transacción con `SELECT … FOR UPDATE`.
  5. Redis para salvajes, combates y colas.
  6. Pruebas de integración con Testcontainers y la misma batería de pruebas de servicios ejecutada contra `PostgresStore`.

## Deuda técnica y riesgos

| Riesgo | Impacto | Acción propuesta |
| --- | --- | --- |
| Servidor en el navegador (manipulable), incluidos `quest.talk` y `quest.visit` | Alto en producción, nulo en desarrollo | Bloque 16 |
| Sin pantalla de PvP | Medio | Tras el bloque 16 (necesita notificaciones en tiempo real) |
| Balance: Brotín, Nocthel y Fulgurath fuera de rango | Bajo | Decisiones de diseño anotadas en [combate.md](combate.md#recomendaciones-pendientes-decisiones-de-diseño) |
| Sin controles táctiles, audio ni muros altos | Medio | Bloques transversales posteriores |
| Reliquias (equipamiento) sin implementar | Bajo | Con la fabricación |
