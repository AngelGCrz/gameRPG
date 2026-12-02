# Arquitectura

Arquitectura implementada y su relación con el diseño aprobado ([Claude Docs: Aetherbound — Arquitectura técnica](https://claude.ai/artifact/2nQ7QJi2ERE2WkJvAdY6Uj)). Principio rector: **el servidor decide, el cliente presenta**. Las reglas son funciones puras compartidas y los datos de diseño viven en JSON.

## Paquetes

```
packages/game-core     reglas puras y deterministas: isometría, colisión, movimiento, stats, elementos,
                       captura, XP y evolución, motor de combate, IA, simulación, Glicko-2, sistema suizo
packages/game-data     datos de diseño en JSON + buildGameData() (validación completa de referencias)
packages/server-core   lógica autoritativa: GameServer.handle(playerId, tipo, payload) + servicios
apps/client            PixiJS 8 + Vite + UI en HTML/CSS
tools/                 generador de mapas, e2e (playwright-core), simulador de balance, guardas de arquitectura
```

### Reglas de dependencia (comprobadas por `tools/architecture/guards.test.ts`)

| Regla | Guarda |
| --- | --- |
| `game-core` y `game-data` no dependen de PixiJS, del navegador ni del servidor | Sí |
| `server-core` no depende de PixiJS ni del cliente | Sí |
| Solo `InventoryService` modifica objetos y monedas | Sí |
| El cliente solo instancia el servidor en proceso en `core/Game.ts` | Sí |
| La UI y el render no hablan con la red ni con el servidor | Sí |
| No se usan APIs obsoletas de PixiJS v7 | Sí |
| `apps → packages`, nunca al revés; sin ciclos | Por estructura de paquetes |

## Topología en ejecución

**Hoy (desarrollo y vertical slice):**

```
Navegador
 ├─ PixiJS (render, cámara, vistas) ◄─ World (modelo) ◄─ sistemas de paso fijo (60 Hz)
 ├─ UI HTML/CSS ◄─ EventBus ─► GameClient (servicios de aplicación)
 └─ ServerConnection = InProcessServer ──JSON──► GameServer (server-core) ──► InMemoryStore ─► localStorage
                       LocalAuthority (movimiento autoritativo simulado con latencia configurable)
```

**Objetivo (paso 16 del roadmap):** `InProcessServer` → `SocketConnection` (WebSocket). Un gateway de NestJS llama a `GameServer.handle` y a `GameServer.tick` cada segundo. `InMemoryStore` → `Store` sobre PostgreSQL (duradero) y Redis (salvajes, combates, colas). `LocalAuthority` → autoridad de movimiento en el servidor de zona con los mismos `game-core/movement` y colisión.

## Cliente

| Capa | Módulos | Responsabilidad |
| --- | --- | --- |
| Composición | `core/Game.ts` | Crea y conecta todo; único sitio que conoce la implementación de la conexión |
| Controladores | `scenes/WorldScene`, `EnvironmentController`, `QuestController` | Orquestan casos de uso entre eventos del cliente y el servidor |
| Núcleo | `core/EventBus`, `events`, `ActionQueue`, `FixedStepLoop`, `config` | Eventos tipados, modo de juego, acciones de un solo consumo, bucle fijo |
| Modelo | `world/World`, `Entity`, `systems/*` | Estado del mapa y lógica local (predicción, NPC, interacción, menús…) |
| Render | `render/*`, `world/views/*`, `camera/*`, `assets/*` | Solo presentación; lee el modelo e interpola |
| Red | `net/*`, `services/GameClient` | Contrato con el servidor; la UI solo habla con `GameClient` |
| UI | `ui/*` | Pantallas HTML (combate, colección, inventario, misiones, inicial); sin reglas de juego |

## Servidor (`server-core`)

| Servicio | Responsabilidad |
| --- | --- |
| `GameServer` | Fachada: valida payloads, enruta, `tick()` |
| `InventoryService` | **Única puerta** de objetos y monedas: atómico, sin negativos, máximo por pila, libro mayor |
| `QuestService` | Misiones: escucha eventos de dominio y entrega recompensas por `InventoryService` |
| `EncounterService` | Apariciones por tabla, región, hora y clima; datos ocultos |
| `BattleService` | Combate PvE y captura |
| `ProgressionService` | XP, evolución, Sendas, habilidades |
| `CollectionService`, `CodexService` | Equipo, almacén, favoritos; Códice |
| `EnvironmentService` | Hora del día y clima deterministas por región |
| `PvpService`, `MatchmakingService`, `ChallengeService`, `RankingService`, `TournamentService` | PvP completo |

Las dependencias entre servicios se **inyectan por constructor** (visibles y testeables). `ServerContext` solo contiene infraestructura: datos, store, RNG, reloj, ids y el **bus de eventos de dominio** (`events.ts`).

**Eventos de dominio:** los servicios publican hechos (`creature.captured`, `wild.defeated`, `creature.evolved`, `item.used`, `npc.talked`, `region.visited`, `quest.completed`) sin conocer a quien los escucha. Así las misiones (y en el futuro logros, estadísticas o notificaciones) no crean dependencias cruzadas. El bus es síncrono: los suscriptores corren dentro de la misma operación (en producción, la misma transacción).

## Protocolo

`packages/server-core/src/protocol.ts`: cada petición se declara como `[payload, respuesta]`. Las respuestas son `{ ok, data }` o `{ ok: false, error: { code, message } }`, con códigos estables. Todo payload se valida en `GameServer` (`validate.ts`). El `playerId` sale de la sesión, nunca del mensaje.

## Seguridad aplicada

- Combate, captura, XP, stats, objetos, monedas y resultados PvP se calculan solo en el servidor.
- Los ids los genera el servidor; la información oculta (potencial, naturaleza, vida exacta del rival) no viaja al cliente.
- Las operaciones de inventario son atómicas, con libro mayor y motivo.
- El progreso de las misiones solo avanza con eventos del servidor. Las excepciones (`quest.talk` y `quest.visit`, hechos del cliente) están documentadas hasta que el servidor conozca la posición del jugador.
- Limitación conocida: con el servidor en el navegador, un jugador con herramientas de desarrollo puede manipularlo. Se resuelve en el paso 16 (backend).

## Desviaciones respecto al diseño aprobado

| Diseño | Estado | Motivo |
| --- | --- | --- |
| NestJS + PostgreSQL + Redis | Pendiente (paso 16) | El vertical slice se valida con el servidor en proceso; la interfaz `Store` y la fachada ya están listas |
| Drizzle ORM | Pendiente | Llega con PostgreSQL |
| Preact para la UI | No adoptado: DOM con helpers (`ui/dom.ts`) | Las pantallas actuales no lo justifican; se reevaluará con mercado y social |
| MessagePack para snapshots | Pendiente | Llega con el multijugador real |
| Pnpm + Turborepo | npm workspaces | Menos dependencias con el tamaño actual |
| `dependency-cruiser` | Sustituido por guardas propias en Vitest | Sin dependencia extra; reglas específicas del proyecto |
