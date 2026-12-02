# Sistemas de juego

Índice de los sistemas implementados. Cada uno tiene su guía detallada; aquí están el resumen, los datos que lo configuran y dónde vive el código.

| Sistema | Guía | Datos | Código principal |
| --- | --- | --- | --- |
| Exploración: mapas, cámara, movimiento, colisión, NPC, transiciones | [exploracion.md](exploracion.md) | `apps/client/public/maps/*.json` (Tiled) | `apps/client/src/world`, `render`, `camera`; `game-core` (movimiento y colisión) |
| Criaturas: especies, ejemplares, encuentros, captura, progresión, colección, Códice | [criaturas.md](criaturas.md) | `species`, `abilities`, `encounters`, `environment`, `items`, `progression` | `server-core/services`, `ui/collection` |
| Combate PvE y PvP, balance, simulación | [combate.md](combate.md) | `combat`, `elements`, `passives`, `synergies`, `rewards`, `pvp` | `game-core/creatures/battle`, `server-core/services/BattleService`, `server-core/pvp`, `ui/battle` |
| Inventario y monedas | [abajo](#inventario) | `items`, `progression.inventory`, `rewards` | `server-core/services/InventoryService`, `ui/InventoryScreen` |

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
