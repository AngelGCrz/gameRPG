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
| 15 | Misiones | **Siguiente** | Ver propuesta |
| 16 | Backend (NestJS, PostgreSQL, Redis) | Pendiente | Interfaces `Store` y `ServerConnection` listas |
| 17 | Multijugador (zonas, sincronización) | Pendiente | Depende de 16 |
| 18 | PvP | Servidor hecho | Falta la pantalla de cliente y las notificaciones en tiempo real (depende de 16) |
| 19 | Sistemas sociales | Pendiente | Amigos, chat, gremios, intercambio |

## Siguiente bloque propuesto: 15 · Misiones

**Por qué ahora:** es el último sistema de juego de un solo jugador que falta para cerrar el bucle del vertical slice (objetivos, recompensas, progresión narrativa), y no depende del backend.

**Alcance propuesto:**
1. `data/quests.json`: misiones principales, secundarias, diarias y semanales, con objetivos tipados (capturar especie, vencer N, hablar con un NPC, visitar una zona, usar un objeto…), requisitos y recompensas.
2. `QuestService` en el servidor: progreso por **eventos de dominio** (combate terminado, captura, diálogo…). Las recompensas se entregan a través de `InventoryService` (nuevo motivo `quest_reward`). Reinicio de diarias y semanales con `period_key`.
3. Bus de eventos de dominio en el servidor, para que los servicios no se llamen entre sí.
4. Cliente: diario de misiones (tecla J), seguimiento en el HUD y NPC que dan y completan misiones (propiedad `quest` en Tiled).
5. Pruebas del servidor, validación de datos, e2e y documentación.

## Deuda técnica y riesgos

| Riesgo | Impacto | Acción propuesta |
| --- | --- | --- |
| El proyecto no está bajo control de versiones | Alto | Inicializar git (decisión del equipo) |
| Servidor en el navegador (manipulable) | Alto en producción, nulo en desarrollo | Bloque 16 |
| Sin pantalla de PvP | Medio | Tras el bloque 16 (necesita notificaciones en tiempo real) |
| Balance: Brotín, Nocthel y Fulgurath fuera de rango | Bajo | Decisiones de diseño anotadas en [combate.md](combate.md#recomendaciones-pendientes-decisiones-de-diseño) |
| Sin controles táctiles, audio ni muros altos | Medio | Bloques transversales posteriores |
| Reliquias (equipamiento) sin implementar | Bajo | Con la fabricación |
