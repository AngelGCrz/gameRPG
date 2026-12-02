# GDD — Aetherbound: Ecos de Vael

Resumen operativo del Game Design Document. El documento completo (visión, mundo, narrativa, economía y endgame) está en [Claude Docs: Aetherbound — Game Design Document](https://claude.ai/artifact/Agxft6eiR1iFzX1m9aNj9L). Este archivo recoge lo que el equipo necesita a diario: pilares, decisiones aprobadas y estado de cada sistema.

## Visión

RPG online de captura y colección de criaturas (Vaelkin) en un mundo abierto 2D isométrico de estilo anime, con exploración en tiempo real, combate por turnos, colección, evolución, PvP competitivo y funciones sociales.

**Pilares:** Vínculo · Descubrimiento · Estrategia accesible y profunda · Mundo compartido sin perjudicar a otros.

**Bucle principal:** explorar → encontrar → combatir → capturar o vencer → entrenar y evolucionar → misiones, fabricación y Refugio → nuevas regiones, endgame y temporadas.

## Decisiones de diseño aprobadas

| # | Decisión | Motivo |
| --- | --- | --- |
| D1 | 10 elementos; ventaja ×1,5, resistencia ×0,67, tope ×2, sin inmunidades | Combates legibles, sin golpes de un solo turno |
| D2 | La rareza afecta a la probabilidad de aparición y de captura, **nunca a las stats** | Evitar pay-to-win y un meta concentrado |
| D3 | Cuatro capas de personalización: Potencial (0–5 por stat), Naturaleza, Senda y Reliquia | Profundidad sin grind infinito |
| D4 | **El PvP clasificatorio normaliza nivel 50 y Potencial máximo** (confirmado por el responsable del producto) | La cría importa en PvE y colección, no en el PvP |
| D5 | Recurso de Éter (100; empieza en 40; +15 por turno) en lugar de puntos por habilidad | Decisiones tácticas, sin tedio |
| D6 | Combos de Resonancia entre elementos del mismo bando | Sinergias y valor de los cambios de criatura |
| D7 | Apariciones raras personales; comunes compartidas | Sin competencia por spawns ni kill-stealing |
| D8 | Legendarios: una copia por jugador vía misión, no intercambiables | Prestigio sin escasez artificial |
| D9 | Una moneda blanda (Esquirlas), premium solo cosmética, fichas de actividad no intercambiables (Gloria) | Economía controlable |
| D10 | Criaturas intercambiables una sola vez; comisiones en el mercado | Frenar la venta con dinero real y la inflación |
| D11 | Buffs y debuffs de ±3 niveles que duran 3 turnos | Evitar estrategias de "preparar y arrasar" |
| D12 | Día de 2 h reales y clima con pronóstico | Que ningún horario de juego quede excluido |

## Contenido actual (vertical slice)

- **Mapas**: Costa de Brezal y Cueva de Brezal (Tiled).
- **Especies**: 16, incluidas las tres líneas iniciales (Tallux, Zumbit y Nubrí).
- **Contenido de combate**: 30 habilidades, 11 pasivas y 7 combos.
- **Objetos**: 4 sellos, curación y Piedra Lunar.
- **PvP**: formatos clasificatorio, casual y duelo libre; 2 temporadas definidas.
- **Misiones**: 3 principales (Primeros pasos → Ecos en la cueva → El canto del cristal), 4 secundarias de NPC, una reserva de 4 diarias (se asignan 3) y 2 semanales.

## Estado por sistema del GDD

| Sistema | Estado | Detalle |
| --- | --- | --- |
| Exploración (mapas, cámara, NPC, transiciones) | Hecho | [exploracion.md](exploracion.md) |
| Criaturas (especies, ejemplares, encuentros, captura) | Hecho | [criaturas.md](criaturas.md) |
| Entrenamiento (XP, evolución, Sendas, habilidades) | Hecho (Reliquias pendientes) | [criaturas.md](criaturas.md) |
| Combate PvE | Hecho | [combate.md](combate.md) |
| Inventario y monedas | Hecho | [GAME_SYSTEMS.md](GAME_SYSTEMS.md#inventario) |
| PvP (duelos, clasificatorio, temporadas, torneos) | Solo servidor | [combate.md](combate.md) |
| Ciclo día/noche y clima | Hecho (efecto visual por tinte) | [criaturas.md](criaturas.md) |
| Misiones (principales, secundarias, diarias, semanales) | Hecho; las secretas están pendientes | [GAME_SYSTEMS.md](GAME_SYSTEMS.md#misiones) |
| Refugio, cría, fabricación, mercado | Pendiente | — |
| Social, gremios, intercambio | Pendiente | — |

Cualquier cambio de diseño se registra aquí (tabla de decisiones) y en [CHANGELOG.md](CHANGELOG.md).
