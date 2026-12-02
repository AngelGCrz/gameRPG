# Base de datos

Modelo de persistencia actual (`InMemoryStore` + snapshot en `localStorage`) y su correspondencia con el esquema objetivo en PostgreSQL y Redis (paso 16). La interfaz `Store` (`packages/server-core/src/store/Store.ts`) es el contrato: cambiar la implementación no debe tocar los servicios.

## Entidades actuales

### `PlayerRecord` (duradero)

| Campo | Tipo | Notas |
| --- | --- | --- |
| `id` | string | De la sesión |
| `createdAt` | ISO | |
| `starterChosen` | bool | |
| `party` | string[] (≤ 6) | Ids de criatura en orden |
| `storage` | string[] (≤ 300) | |
| `items` | Record<itemId, n> | **Solo lo modifica `InventoryService`**; no guarda entradas a 0 |
| `shards`, `glory` | number | Monedas; solo `InventoryService` |
| `titles` | string[] | Títulos de temporada |
| `codex` | `{ seen, caught }`: Record<speciesId, ISO> | |
| `failedCaptures` | Record<speciesId, n> | Bonificación por intentos |
| `activeBattleId` | string \| null | |
| `pvp` | Record<`temporada:formato`, rating> | Glicko-2: `rating`, `rd`, `volatility`, `wins`, `losses` |
| `closedSeasons` | string[] | Temporadas ya recompensadas (idempotencia) |
| `quests` | Record<questId, `{ status, progress[], period?, acceptedAt }`> | `status`: `active`, `completed` o `claimed`; las periódicas guardan su `period` |
| `metNpcs` | string[] | NPC con los que ha hablado (desbloquean las ofertas de secundarias) |
| `periodic` | `{ daily, weekly }` → `{ period, ids[] }` | Diarias y semanales asignadas en el periodo actual |

### `CreatureInstance` (duradero)

`id`, `speciesId` (cambia al evolucionar), `ownerId`, `nickname`, `level`, `xp`, `hp`, `potential` (6 × 0–5), `natureId`, `learned[]`, `equipped[]` (≤ 4), `pathId`, `traitId` (pasiva), `bond`, `variant`, `specialRarity`, `caughtAt`, `caughtLevel`, `origin`, `favorite`. **Las stats no se guardan**: siempre se calculan.

### `LedgerEntry` (duradero, solo se añade)

`id`, `playerId`, `at`, `reason` (`new_player`, `battle_item`, `capture_seal`, `battle_reward`, `evolution`, `item_use`, `pvp_reward`, `season_reward`, `tournament_reward`, `quest_reward`) y `changes[]` (`item` + `delta` o `currency` + `delta`). La retención en desarrollo está en `progression.json → inventory.ledgerRetention`.

### Efímeros (memoria; Redis en producción)

| Entidad | Contenido | TTL |
| --- | --- | --- |
| `WildRecord` | Aparición personal con potencial y naturaleza ocultos | 10 min |
| `BattleRecord` | Estado del combate PvE, semilla del RNG, reto de captura | Hasta terminar |
| `PvpMatch` | Equipos, selecciones, lados, reloj, eventos | Hasta terminar (el resultado se guarda) |
| Cola de emparejamiento, desafíos, torneos | En los servicios PvP | Desafíos: 2 min |

## Persistencia actual

`InProcessServer` guarda `InMemoryStore.snapshot()` (jugadores, criaturas y libro mayor) en `localStorage` con la clave `aetherbound.dev-server.v1`. Las partidas antiguas siguen cargando: sin libro mayor, sin `traitId` (se usa la primera pasiva de la especie) y sin monedas (0).

## Esquema objetivo (PostgreSQL)

| Tabla | Origen | Claves e índices |
| --- | --- | --- |
| `players` | `PlayerRecord` (salvo listas) | PK `id` |
| `player_codex` | `codex.seen/caught` | PK (`player_id`, `species_id`) |
| `creatures` | `CreatureInstance` | PK `id`; índice `owner_id`; `version` para bloqueo optimista |
| `creature_storage` | `party`/`storage` | PK `creature_id`; (`player_id`, `location`, `slot`) único |
| `inventory_stacks` | `items` | PK (`player_id`, `item_id`); `CHECK quantity > 0`, `CHECK quantity <= max_stack` |
| `wallets` | `shards`, `glory` | PK (`player_id`, `currency`); `CHECK balance >= 0` |
| `ledger_entries` | `LedgerEntry` | PK `id`; índice (`player_id`, `at DESC`); particionada por mes |
| `pvp_ratings` | `pvp` | PK (`player_id`, `season`, `format`); índice (`season`, `format`, `rating DESC`) para clasificaciones |
| `pvp_matches` + `pvp_match_logs` | Resultado y registro de `PvpMatch` | Retención: 30 días salvo clasificatorias |
| `tournaments`, `tournament_entrants`, `tournament_matches` | `Tournament` | |
| `player_titles` | `titles` | |
| `quest_progress` | `quests` | PK (`player_id`, `quest_id`, `period_key`); `period_key` = `''` para principales y secundarias |
| `player_npcs_met` | `metNpcs` | PK (`player_id`, `npc_key`) |
| `player_periodic_quests` | `periodic` | PK (`player_id`, `kind`, `period_key`) |

`InventoryService.apply` se convertirá en una única transacción: `SELECT … FOR UPDATE` sobre `inventory_stacks` y `wallets` en orden fijo, validación, actualización e inserción en `ledger_entries`.
