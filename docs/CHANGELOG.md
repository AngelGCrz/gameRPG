# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Fechas en formato ISO.

## [Sin publicar]

### 2026-12-01 · Misiones (bloque 15)

**Añadido**
- `quests.json`: 3 misiones principales encadenadas, 4 secundarias de NPC, reserva de 4 diarias (se asignan 3 por día) y 2 semanales. Seis tipos de objetivo: capturar, derrotar, hablar, visitar, evolucionar y usar un objeto.
- Bus de **eventos de dominio** en el servidor (`events.ts`). Combate, progresión e inventario publican hechos sin conocer a quien los escucha.
- `QuestService`: activación de principales, ofertas tras hablar con el NPC, periodos diarios (UTC) y semanales (ISO-8601) deterministas por jugador, progreso por eventos y recompensas por `InventoryService` (`quest_reward`).
- Peticiones `quest.log`, `quest.accept`, `quest.claim`, `quest.talk` y `quest.visit`.
- Cliente: `QuestController`, seguimiento en el HUD, diario (tecla J) y pantalla de oferta de misión.
- Propiedad `key` en los NPC de Tiled (añadida a los mapas existentes sin regenerarlos) y prueba de integridad NPC ↔ mapas.
- Posiciones de los NPC en la API de depuración (`?debug`) para las pruebas e2e.

**Cambiado**
- `MenuSystem` gestiona también el diario.
- El evento `map:loaded` incluye la región.

### 2026-12-01 · Inventario (bloque 11) y documentación de control

**Añadido**
- `InventoryService`: única puerta para objetos y monedas, con atomicidad, saldos no negativos, máximo por pila configurable y libro mayor con motivo (`LedgerEntry`).
- Peticiones `inventory.get`, `inventory.use` (curación fuera de combate) e `inventory.ledger`.
- Pantalla de inventario (tecla I): categorías, monedas y selector de criatura.
- `progression.json → inventory` (`maxStack`, `ledgerRetention`).
- Guardas de arquitectura en Vitest (`tools/architecture/guards.test.ts`): única puerta del inventario, independencia de los paquetes, sin APIs obsoletas de PixiJS, composición del cliente.
- Documentos de control: `GDD.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `DATABASE.md`, `GAME_SYSTEMS.md` y `CHANGELOG.md`.

**Cambiado**
- Combate, evolución, PvP, temporadas, torneos y alta de jugador ya no modifican objetos ni monedas directamente: usan `InventoryService` (9 puntos de modificación en 6 archivos).
- `MenuSystem` generalizado: un único sistema para todos los menús (colección e inventario).
- El inventario ya no guarda entradas con cantidad 0.
- El snapshot de persistencia incluye el libro mayor (compatible con partidas anteriores).

### 2026-12-01 · Sistema de combate

**Añadido**
- Motor ampliado: precisión y evasión, 11 pasivas de 9 tipos, 7 combos de Resonancia, efectos de entrada y recompensas PvE.
- `combat.json`, `passives.json`, `synergies.json`, `rewards.json` y `pvp.json`.
- PvP en el servidor: vista previa con selección de 4 de 6, turnos simultáneos con reloj y reserva, duelos, emparejamiento, Glicko-2, ligas, temporadas con reinicio suave y torneos suizos.
- Interfaz de combate de estilo anime.
- Simulador de balance (`npm run sim`) e informes en `reports/`.

**Cambiado**
- Pasada de balance basada en datos (6 especies, 2 habilidades).
- Las reglas de combate pasan de `progression.json` a `combat.json`.

**Corregido**
- La Resonancia caducaba un turno antes de tiempo, lo que impedía hacer el combo cambiando de criatura.

### 2026-11-27 · Sistema de criaturas

**Añadido**
- `game-data` (16 especies, habilidades, encuentros, entorno, objetos, progresión) con validación.
- `server-core` autoritativo con servidor en el navegador (`InProcessServer`).
- Encuentros por hora y clima, captura con Sintonía, progresión, evolución, Sendas, colección y Códice.

**Corregido**
- La derrota curaba al equipo y después le volvía a poner la vida a 0.
- El nivel podía bajar con datos de XP inconsistentes.
- El registro de combate revelaba la vida exacta del salvaje.

### 2026-11-27 · Exploración y mapas

**Añadido**
- Monorepo (`game-core`, cliente PixiJS 8), mundo isométrico por chunks, Y-sorting y culling.
- Movimiento en 8 direcciones con predicción y reconciliación, cámara y colisiones.
- Mapas Tiled (Costa y Cueva de Brezal), NPC, transiciones y prueba e2e.

**Corregido**
- Condición de carrera al encadenar transiciones durante el fundido.
- Se perdían las pulsaciones de tecla más breves que un paso de simulación.

### 2026-11-27 · Diseño

- GDD y arquitectura técnica (documentos de Claude Docs; resumen en `GDD.md` y `ARCHITECTURE.md`).
