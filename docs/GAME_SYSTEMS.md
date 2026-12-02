# Sistemas de juego

Índice de los sistemas implementados. Cada uno tiene su guía detallada; aquí están el resumen, los datos que lo configuran y dónde vive el código.

| Sistema | Guía | Datos | Código principal |
| --- | --- | --- | --- |
| Exploración: mapas, cámara, movimiento, colisión, NPC, transiciones | [exploracion.md](exploracion.md) | `apps/client/public/maps/*.json` (Tiled) | `apps/client/src/world`, `render`, `camera`; `game-core` (movimiento y colisión) |
| Criaturas: especies, ejemplares, encuentros, captura, progresión, colección, Códice | [criaturas.md](criaturas.md) | `species`, `abilities`, `encounters`, `environment`, `items`, `progression` | `server-core/services`, `ui/collection` |
| Combate PvE y PvP, balance, simulación | [combate.md](combate.md) | `combat`, `elements`, `passives`, `synergies`, `rewards`, `pvp` | `game-core/creatures/battle`, `server-core/services/BattleService`, `server-core/pvp`, `ui/battle` |
| Inventario y monedas | [abajo](#inventario) | `items`, `progression.inventory`, `rewards` | `server-core/services/InventoryService`, `ui/InventoryScreen` |
| Misiones | [abajo](#misiones) | `quests.json`; propiedad `key` de los NPC en Tiled | `server-core/services/QuestService`, `server-core/events.ts`, `scenes/QuestController`, `ui/quests/*` |

Todos los datos están en `packages/game-data/data` y se validan al arrancar (`buildGameData`).

## Inventario

**Objetivo:** que todos los objetos y monedas del jugador cambien a través de un único servicio auditable, y que el jugador pueda consultarlos y usarlos fuera del combate.

### Diseño

- `InventoryService.apply(player, cambios, motivo, { clampGains? })`:
  - Valida todos los cambios antes de aplicar ninguno (todo o nada).
  - Ningún objeto ni moneda puede quedar en negativo.
  - Máximo por pila: `progression.json → inventory.maxStack` (999). Los gastos que no se pueden pagar fallan enteros; las ganancias se rechazan, salvo con `clampGains`: las recompensas se recortan y se registra la cantidad realmente recibida.
  - Cada operación añade un `LedgerEntry` con su motivo.
- Quién lo usa:
  - Jugador nuevo (`new_player`).
  - Combate: objeto (`battle_item`), sello (`capture_seal`), recompensa (`battle_reward`).
  - Evolución con objeto (`evolution`) y uso fuera de combate (`item_use`).
  - PvP (`pvp_reward`), temporadas (`season_reward`) y torneos (`tournament_reward`).
- **Guarda**: una prueba de arquitectura falla si cualquier otro archivo del servidor modifica objetos o monedas.

### Uso de objetos

| Categoría | Dónde se usa |
| --- | --- |
| Sellos | En combate (Capturar) |
| Curación | En combate (Objetos) o desde el inventario sobre una criatura del equipo; no durante combates PvE ni PvP, ni con la vida al máximo |
| Evolución | Desde la ficha de la criatura, al evolucionar |

### Protocolo

| Petición | Respuesta |
| --- | --- |
| `inventory.get` | Objetos (nombre, descripción, categoría, cantidad, uso), Esquirlas, Gloria y máximo por pila |
| `inventory.use { itemId, creatureId }` | `{ healed, hp, maxHp }` |
| `inventory.ledger { limit? }` | Últimos movimientos del jugador |

### Cliente

`ui/InventoryScreen.ts` (tecla **I**): pestañas por categoría con recuento, monedas, indicación de uso y selector de criatura para los objetos de curación. Los menús se abren desde la exploración mediante un único `MenuSystem` configurable, que también gestiona la colección.

### Pruebas

`server-core/test/inventory.test.ts` (9): objetos iniciales y libro mayor, atomicidad, máximo por pila (rechazo y recorte), retención del libro mayor, motivos en combate, persistencia y compatibilidad con partidas antiguas, curación (fracción, consumo y registro) y todas las validaciones. Además: `tools/architecture/guards.test.ts` y comprobaciones de inventario en la prueba e2e.

## Misiones

**Objetivo:** dar objetivos y progresión al vertical slice (historia principal, secundarias de NPC, diarias y semanales) sin acoplar los demás sistemas a las misiones.

### Diseño

- **Eventos de dominio** (`server-core/src/events.ts`): los servicios publican hechos sin saber quién los escucha.

  | Evento | Lo publica |
  | --- | --- |
  | `creature.captured` | `BattleService` |
  | `wild.defeated` | `BattleService` |
  | `creature.evolved` | `ProgressionService` |
  | `item.used` | `BattleService`, `InventoryService` |
  | `npc.talked`, `region.visited` | `QuestService`, a partir de lo que informa el cliente |
  | `quest.completed` | `QuestService` |

- `QuestService` escucha esos eventos y avanza los objetivos. Las recompensas se entregan por `InventoryService` con el motivo `quest_reward`.

| Tipo | Cómo se obtiene |
| --- | --- |
| Principal | Se activa sola al completarse sus requisitos (`requires`) |
| Secundaria | La ofrece su NPC (`giver`) después de hablar con él; se acepta desde la oferta o desde el diario |
| Diaria / semanal | `dailyCount` / `weeklyCount` de la reserva, elegidas de forma determinista por jugador y periodo (día UTC; semana ISO-8601). El progreso no pasa de un periodo a otro |

### Objetivos disponibles (`quests.json`)

| Tipo | Campos | Ejemplo |
| --- | --- | --- |
| `capture` | `count`, `species?`, `elements?`, `conditions?` (hora/clima) | Captura un Vaelkin de noche |
| `defeat` | `count`, `species?`, `elements?`, `region?` | Derrota 3 Vaelkin salvajes en la Cueva de Brezal |
| `talk` | `npc` (clave de `npcs`) | Habla con Oriel |
| `visit` | `region` | Visita la Cueva de Brezal |
| `evolve` | `count`, `species?` | Haz evolucionar a una criatura |
| `useItem` | `item`, `count` | Usa 1 Bálsamo |

Los textos de los objetivos se generan en el servidor a partir de los datos. La validación comprueba ids, referencias (especies, elementos, objetos, NPC, regiones), ciclos de requisitos, que las periódicas no tengan requisitos y que la reserva sea suficiente. Una prueba del cliente comprueba que cada NPC de misión existe en un mapa de su región.

**Añadir una misión:** una entrada en `quests.json`. Si la da un NPC nuevo, regístralo en `npcs` y ponle la misma `key` en Tiled.

### Protocolo

| Petición | Uso |
| --- | --- |
| `quest.log` | Todas las misiones visibles con estado (`available`, `active`, `completed`, `claimed`), objetivos con progreso, recompensas y horas de renovación |
| `quest.accept { questId }` | Aceptar una secundaria ofrecida |
| `quest.claim { questId }` | Cobrar la recompensa de una misión completada |
| `quest.talk { npc }` | El cliente informa de una conversación; devuelve las ofertas de ese NPC |
| `quest.visit { region }` | El cliente informa de la entrada a una región |

**Punto de confianza pendiente:** `quest.talk` y `quest.visit` son hechos que ocurren en el cliente. El servidor valida que el NPC y la región existan, pero aún no conoce la posición del jugador. Con el backend (bloque 16), el servidor de zona los generará a partir de la posición autoritativa.

### Cliente

- `scenes/QuestController`:
  - Informa al servidor de las conversaciones y de los cambios de mapa.
  - Muestra las ofertas al cerrar el diálogo.
  - Vuelve a pedir el registro de misiones tras combates y menús, y avisa con notificaciones cuando una misión se completa o aparece una nueva principal. En línea, el servidor lo enviará directamente.
- `ui/quests/QuestTracker`: seguimiento de 3 misiones en el HUD.
- `ui/quests/QuestJournal`: diario (tecla **J**) con pestañas Activas, Disponibles y Completadas, y botones de aceptar y reclamar.
- `ui/quests/QuestOfferScreen`: oferta de misión con Aceptar o Ahora no.

### Pruebas

- `server-core/test/quests.test.ts` (12):
  - Claves de periodo, incluido el cambio de año en las semanas ISO.
  - Activación y cadena de principales.
  - Recompensas y libro mayor.
  - Visitas y derrotas por región.
  - Ofertas y aceptación de secundarias, y filtros por especie y elemento.
  - Evolución real, diarias deterministas y su renovación, condiciones horarias, uso de un Bálsamo.
  - Captura real en combate.
  - Validación de datos.
- `apps/client/test/data-integrity.test.ts`: NPC de misiones ↔ mapas.
- e2e: seguimiento en el HUD tras hablar con Oriel, y diario con principal, diarias y semanales.
