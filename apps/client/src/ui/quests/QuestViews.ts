import type { QuestView } from "@aetherbound/server-core";
import { el } from "../dom";
import { bar } from "../format";

export const TYPE_LABELS: Record<QuestView["type"], string> = { main: "Principal", side: "Secundaria", daily: "Diaria", weekly: "Semanal" };

/** Bloque reutilizable: objetivos con progreso y recompensas de una misión. */
export function questDetails(q: QuestView): HTMLElement {
  const box = el("div", "quest-details");
  const objectives = el("ul", "quest-objectives");
  for (const o of q.objectives) {
    const li = el("li", o.done ? "done" : "", `${o.done ? "✔ " : ""}${o.text}${o.count > 1 ? ` (${o.progress}/${o.count})` : ""}`);
    if (o.count > 1) li.append(bar("quest mini", o.progress / o.count));
    objectives.append(li);
  }
  const rewards = el("div", "quest-rewards", `Recompensa: ${q.rewards.map((r) => `${r.name} × ${r.quantity}`).join(", ") || "—"}`);
  box.append(objectives, rewards);
  return box;
}
