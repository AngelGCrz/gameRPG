# Sistema de combate

Combate por turnos PvE y PvP con un único motor puro (`packages/game-core/src/creatures/battle`). No depende de PixiJS ni del navegador: lo ejecutan el servidor, las pruebas y el simulador de balance. Todos los números (fórmulas, multiplicadores, probabilidades, ventajas, curvas) están en archivos de datos (`packages/game-data/data`). El cliente solo envía la acción elegida y anima los eventos que devuelve el servidor.

## 1. Arquitectura

```
data/combat.json · elements.json · abilities.json · passives.json · synergies.json · rewards.json · pvp.json
        │ (buildGameData valida todo)
        ▼
game-core/battle                         server-core
  engine.ts   resolveTurn, battleStart,     BattleService   PvE contra salvajes (+ captura, XP, recompensas)
              forcedSwitch, computeDamage,  PvpService      partidas entre jugadores
              hitChance, turnOrder          MatchmakingService · ChallengeService
  ai.ts       weightedAi, greedyAi,         RankingService (Glicko-2, ligas, temporadas)
              randomAi                      TournamentService (suizo)
  simulate.ts simulateBattle                        │ eventos (JSON)
competitive/  glicko2.ts · swiss.ts                 ▼
                                          cliente: BattleScreen (HTML/CSS, animaciones) — sin fórmulas
tools/balance-sim  ── usa el mismo motor ──► reports/balance.md
```

**Principio:** el motor muta el estado del combate y devuelve un **registro de eventos** (`ability`, `damage`, `miss`, `status`, `stat`, `passive`, `combo`, `faint`…). El servidor valida las acciones antes de llamarlo y guarda el estado. El cliente nunca calcula nada; reproduce el registro.

## 2. Modelo de datos

### Criatura en combate (`BattleCreature`)

| Campo | Origen |
| --- | --- |
| `stats` | Calculadas por el servidor desde especie, nivel, potencial, naturaleza y senda (o normalizadas en PvP) |
| `hp`, `ether` | Vida actual; Éter que empieza en `ether.start` y se regenera `ether.regen` por turno |
| `abilities` | Las 4 equipadas |
| `passive` | Pasiva del ejemplar (`traitId`, una de las de su especie) |
| `status` | Un estado mayor: quemadura, parálisis, sueño, veneno |
| `stages` | Mejoras y empeoramientos de −3 a +3 en Ataque, Defensa, Poder, Resistencia, Velocidad, **Precisión** y **Evasión**; duran `stages.turns` turnos y se pierden al retirarse |

### Bando (`BattleSide`)

Hasta 6 criaturas, el índice activo y la **Resonancia** pendiente (elemento y turnos restantes).

### Acciones

`ability` (habilidad equipada), `switch` (cambio) y, en PvE, objeto, captura y huida, que gestiona el servidor fuera del motor.

## 3. Lógica de combate

### Orden de turno

1. Los cambios de criatura van primero.
2. Después, la **prioridad** de la habilidad (Sombra Furtiva tiene prioridad 1).
3. Después, la **Velocidad efectiva**: stat × nivel de mejora × 0,7 si está paralizada.
4. Empate: al azar con el RNG del servidor.

### Precisión y evasión

```
acierto = precisión de la habilidad × multiplicador( Precisión del atacante − Evasión del defensor )
multiplicador(v) = (base + v) / base  si v ≥ 0,   base / (base − v)  si v < 0      (base = stages.accuracyBase = 3)
```

Las habilidades de estado que solo afectan a uno mismo no pueden fallar.

### Daño (físico y de Éter)

```
A/D = Ataque/Defensa (físico) o Poder/Resistencia (Éter), con niveles de mejora
base = ((nivel · levelMultiplier + levelBase) · poder · A/D) / divisor + flat
daño = ⌊base × elemento × afinidad × crítico × varianza × pasivas × combo⌋, mínimo `minimum`
```

| Factor | Configuración |
| --- | --- |
| Elemento | `elements.json`: ventaja ×1,5, resistencia ×0,67, tope ×2, suelo ×0,45, sin inmunidades |
| Afinidad (mismo elemento que la criatura) | `elements.json → rules.affinity` (×1,2) |
| Crítico | `combat.json → critical` (5 %, ×1,5) + pasiva Instinto |
| Varianza | `damage.varianceMin–varianceMax` (0,92–1,00) |
| Quemadura | Daño físico × `status.burn.physicalMultiplier` |

### Estados alterados (`combat.json → status`)

| Estado | Efecto |
| --- | --- |
| Quemadura | −25 % de daño físico; pierde un 6 % de vida por turno |
| Parálisis | 25 % de no actuar; Velocidad ×0,7 |
| Sueño | No actúa durante 1–3 turnos |
| Veneno | Daño creciente: 4 %, 8 %, 12 %… |

### Habilidades pasivas (`passives.json`)

Cada especie tiene 2 posibles y cada ejemplar, una. La del salvaje se revela cuando se activa.

| Tipo | Ejemplo |
| --- | --- |
| `damageTaken` | Coraza Pétrea: −15 % de daño físico recibido |
| `damageDealt` | Brasa Interior: +30 % de daño Ígneo con menos de un tercio de vida |
| `contactStatus` | Carga Estática: 30 % de paralizar a quien golpea físicamente |
| `statusImmunity` | Pelaje Húmedo (quemadura), Sueño Ligero (sueño) |
| `endOfTurnHeal` | Fotosíntesis: 1/16 de la vida por turno |
| `onSwitchIn` | Alas Silenciosas (Evasión +1), Mirada Glacial (Velocidad del rival −1) |
| `etherRegen` | Conductor: +5 de Éter por turno |
| `critBonus` | Instinto: +10 % de crítico |
| `comboBonus` | Resonante: +20 % de daño en combos |

Añadir una pasiva nueva de un tipo existente es solo JSON. Un tipo nuevo requiere un caso en el motor y su prueba.

### Sinergias: combos de Resonancia (`synergies.json`)

Cada habilidad de daño deja en su bando una Resonancia de su elemento durante `resonance.turns` turnos, sin contar el turno en que se crea. Así se puede **cambiar a una criatura del elemento compatible** y aprovecharla. Si la siguiente habilidad de daño de ese bando es del elemento `second` de una sinergia cuyo `first` coincide, se activa el combo y la Resonancia se consume.

| Combo | Par | Efecto |
| --- | --- | --- |
| Electrocución | Marea → Volt | +30 % de daño, 30 % de parálisis |
| Torbellino Ígneo | Viento → Ígneo | +30 % de daño, 20 % de quemadura |
| Fractura | Escarcha → Roca | Ignora el 30 % de la defensa |
| Florecimiento | Marea → Flora | El atacante recupera el 10 % |
| Eclipse | Umbra → Lumen | Elimina las mejoras del rival (+10 % de daño) |
| Vapor | Ígneo → Marea | +20 % de daño, Precisión del rival −1 |
| Tormenta Glacial | Viento → Escarcha | +25 % de daño, Velocidad del rival −1 |

### Cambios, derrota y recompensas

- **Cambio voluntario**: gasta el turno, se resuelve antes que las habilidades y activa la pasiva de entrada.
- **Cambio forzado** tras un debilitamiento: no consume el turno del rival.
- **PvE**:
  - Victoria: XP (100 % para quien participa, 50 % para el banquillo), vínculo +1 y recompensas de `rewards.json`. Las Esquirlas dependen del nivel, la rareza y la variante Alfa, y hay objetos con probabilidad propia.
  - Derrota: el equipo vuelve curado y no se pierde ningún objeto.
- **PvP**: Sellos de Gloria (más al ganar una clasificatoria), recompensas de temporada por liga y premios de torneo.

### IA (`ai.ts`)

| IA | Uso |
| --- | --- |
| `weightedAi` | Criaturas salvajes: elige al azar, ponderando por valor esperado |
| `greedyAi` | Simulación de jugadores competentes: la mejor habilidad, y cambia si el emparejamiento es muy malo |
| `randomAi` | Línea base del balance |

## 4. Integración con el servidor

### PvE (`BattleService`)

`battle.startWild` → `battleStart` (pasivas de entrada) → `battle.action` (habilidad, cambio, objeto, captura, huida) → eventos. La vida exacta del salvaje viaja como fracción para no revelar sus stats. La huida usa `combat.json → flee`.

### PvP (`PvpService`)

| Aspecto | Implementación |
| --- | --- |
| Formatos (`pvp.json`) | **Clasificatorio** y **Arena casual**: nivel 50, potencial máximo (decisión del GDD), equipos de hasta 6, se eligen 4 y rarezas vetadas. **Duelo libre**: niveles reales y equipo completo |
| Vista previa | Cada jugador ve las especies del rival (sin habilidades) y elige sus 4 (`pvp.pick`). Selección automática al agotarse `previewSeconds` |
| Turnos | Simultáneos. El turno se resuelve cuando han actuado los dos; con un cambio forzado, solo actúa quien lo necesita |
| Reloj | `turn.seconds` (45 s) por turno más una reserva de `reserveSeconds` (5 min) que se consume al pasarse. Reserva agotada: derrota por tiempo (`tick`) |
| Información | Cada jugador recibe los eventos desde su perspectiva (bando 0 = él), la vida del rival como fracción y solo las criaturas rivales ya vistas |
| Resultado | Lo decide el servidor: derrota del equipo, rendición, tiempo o límite de turnos (`maxTurns`) |
| Duelos | `pvp.challenge` → `pvp.accept` / `pvp.decline` (caducan a los 2 min; nunca clasificatorios) |
| Emparejamiento | Cola por formato ordenada por calificación. Ventana aceptable = `baseWindow + windowGrowthPerSecond × espera`, con tope `maxWindow` |
| Clasificación | **Glicko-2** (calificación, desviación y volatilidad) por temporada y formato. Probado con el ejemplo del artículo original |
| Ligas | Bronce, Plata, Oro, Platino, Diamante y Maestro por calificación. **Resonante**: los 500 mejores con al menos 2000 puntos |
| Temporadas | Fechas en `pvp.json`. Al cerrar (`tick`), cada jugador recibe la recompensa de su mejor liga y un título. La siguiente empieza con **reinicio suave**: calificación = 1500 + 50 % de la diferencia, desviación ≥ 200 |
| Torneos | Sistema **suizo**: ⌈log₂ N⌉ rondas, emparejamiento por puntos sin revanchas, descanso para el último sin descanso previo, desempate Buchholz y premios por puesto. Cada emparejamiento es una partida del servidor; el torneo avanza solo al terminar todas |

El gateway WebSocket debe llamar a `GameServer.tick()` cada segundo y avisar a los clientes cuando cambia su partida (emparejamiento encontrado, turno resuelto). Hoy, con el servidor en el navegador, el cliente consultaría `pvp.current` / `pvp.match`.

Peticiones: `pvp.formats`, `pvp.season`, `pvp.queue`, `pvp.leaveQueue`, `pvp.challenge`, `pvp.challenges`, `pvp.accept`, `pvp.decline`, `pvp.current`, `pvp.match`, `pvp.pick`, `pvp.action`, `pvp.forfeit`, `pvp.rating`, `pvp.leaderboard`, `tournament.create`, `tournament.join`, `tournament.start`, `tournament.get`.

## 5. Interfaz visual

`apps/client/src/ui/battle/BattleScreen.ts` y los estilos de combate de `style.css`. HTML/CSS sobre el canvas, sin fórmulas:

- Cielo de atardecer con **líneas de velocidad** radiales; placas de información inclinadas con sombra dura; plataformas bajo las criaturas.
- **Animaciones**: acometida del atacante, destello y sacudida al recibir el golpe, estallido del color del elemento, curación con brillo verde, caída al debilitarse y sacudidas del sello al capturar.
- **Efectos flotantes**: daño (en el rival, porcentaje), "¡Esquiva!", "¡Muy eficaz!", estados, flechas de mejora y nombre de la pasiva activada.
- **Carteles** a pantalla completa: "¡CRÍTICO!", "RESONANCIA · ELECTROCUCIÓN", "¡CAPTURADO!", "¡VICTORIA!".
- **Información**: nivel, barras de vida y Éter, fichas de mejoras (ATQ▲2, EVA▼1), pasiva, equipo (puntos), contador de turnos, aviso de Resonancia activa y **registro** completo desplegable.
- **Habilidades**: color del elemento, categoría (Físico / Éter / Estado), poder, precisión y coste de Éter, enviados por el servidor. Atajos 1–5, Esc y Enter.

Solo hay interfaz de cliente para PvE. El PvP está implementado y probado en el servidor; su pantalla puede reutilizar `BattleScreen` alimentándola con `PvpMatchView`.

## 6. Balance

Todo es configurable sin tocar código:

| Qué | Dónde |
| --- | --- |
| Fórmula de daño (coeficientes), varianza, mínimo | `combat.json → damage` |
| Críticos | `combat.json → critical` |
| Niveles de mejora (tope, duración, bases de stat y precisión) | `combat.json → stages` |
| Éter | `combat.json → ether` |
| Estados (porcentajes y duraciones) | `combat.json → status` |
| Huida, duración de la Resonancia, límite de turnos | `combat.json` |
| Ventajas elementales y multiplicadores | `elements.json` |
| Probabilidades de habilidades y efectos | `abilities.json` |
| Pasivas y combos | `passives.json`, `synergies.json` |
| Curvas de XP, reparto y nivel máximo | `progression.json` |
| Recompensas, PvP, ligas y temporadas | `rewards.json`, `pvp.json` |

Las fórmulas se configuran por **coeficientes**, no por expresiones de texto. Así se evita evaluar código desde los datos y la validación puede comprobar rangos (por ejemplo, divisor > 0 o probabilidades entre 0 y 1).

## 7. Simulaciones

```bash
npm run sim -- --level 50 --battles 200 --ai greedy --out reports/balance.md
```

El simulador (`tools/balance-sim/simulate.ts`) enfrenta todas las parejas dentro de cada grupo comparable (formas básicas, intermedias y finales) en condiciones de clasificatoria (nivel fijo, potencial máximo, naturaleza neutra) y alterna el bando para neutralizar empates. El informe incluye:
- Porcentaje de victorias por especie y matriz de emparejamientos.
- Uso y daño medio de cada habilidad, activaciones de combos y pasivas, y críticos.
- **Avisos** automáticos: más del 62 % o menos del 38 % de victorias, victorias del 95 % o más sin ventaja elemental, y habilidades que nunca se usan.

7.800 combates tardan unos 0,1 s.

### Primera pasada de balance (solo datos)

Informes completos: `reports/balance-antes.md` y `reports/balance.md`.

| Cambio | Motivo |
| --- | --- |
| Fulgurath: más Vida y Resistencia, algo menos de Velocidad | Volt/Viento tiene tres debilidades (la Roca le hace ×2): 20 % de victorias |
| Zumbit y Voltaris: más Vida y Defensa | 26 % y 43 % |
| Tallux: más Velocidad | 30 % |
| Nocthel: Poder 70 → 62 | Al ser rara tenía más stats que las comunes; el GDD exige que la rareza no dé poder |
| Escarchín: stats de forma final (440 → 475) | Especie de una sola etapa: compite con las finales (31 %) |
| Polen Somnífero 70 → 60 % y Pesadilla 65 → 55 % de precisión | El sueño domina los duelos 1 contra 1 |

| Grupo | Rango de victorias antes | Después |
| --- | --- | --- |
| Formas básicas | 26–75 % | 31–72 % |
| Formas intermedias | 43–55 % | 47–52 % |
| Formas finales | 20–69 % | 28–66 % |

### Recomendaciones pendientes (decisiones de diseño)

- **Brotín (72 %) y Nocthel (63 %)**: la combinación de estado y curación o evasión sigue siendo muy fuerte en 1 contra 1. Opciones: limitar el sueño a 1–2 turnos (`combat.json`) o subir el coste de Éter de sus habilidades de estado.
- **Fulgurath (28 %)**: sus debilidades pesan mucho. Darle cobertura contra Roca (una habilidad de Metal o Flora) arreglaría la raíz del problema mejor que subir stats.
- **Habilidades caras sin uso** (Rayo de Tormenta): con 40 de Éter inicial y 15 de regeneración, una IA que gasta en cada turno nunca llega a 50. Revisar `ether.start` / `ether.regen` o el coste.
- Las habilidades básicas "sin uso" a nivel 50 (Lanzarrocas, Burbuja…) son esperables: con 4 huecos se equipan las más recientes. Se pueden simular otros niveles con `--level 20`.

## 8. Pruebas

| Paquete | Qué cubre |
| --- | --- |
| `game-core/test/battle.test.ts` (27) | Orden de turno (cambios, prioridad, parálisis); daño configurable (cambiar el divisor cambia el daño), ventaja, crítico y quemadura; precisión y evasión; sueño, Éter, tope y pérdida de mejoras, veneno creciente; cada tipo de pasiva; combos, caducidad y multiplicador de la Resonancia; IA; simulación determinista y cordura del balance; Glicko-2 (ejemplo de Glickman), reinicio de temporada; suizo sin revanchas y con descanso; validación de los datos de combate |
| `server-core/test/pvp.test.ts` (17) | Validación de equipos y vetos; duelos no clasificatorios; vista previa y selección; normalización a nivel 50 y potencial máximo; turnos simultáneos y validación; perspectiva y vida oculta; ganador decidido por el servidor y Gloria; rendición; selección automática y derrota por tiempo; consumo de reserva; cola, Glicko-2 y clasificación; ventana de emparejamiento creciente; cierre de temporada idempotente con recompensas y reinicio suave; ligas; torneo suizo de 4 y de 3 jugadores |
| `server-core/test/server.test.ts` | PvE con el motor nuevo: recompensas al ganar y pasiva conservada al capturar |
| `tools/balance-sim/simulate.test.ts` | El simulador se ejecuta, es determinista y genera el informe |
| e2e | El combate PvE completo con la interfaz nueva |

El motor se prueba sin cliente gráfico: `npx vitest run packages/game-core`.
