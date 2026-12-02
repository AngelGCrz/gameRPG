import type { TimeOfDay, Weather } from "@aetherbound/game-core";
import type {
  BattleUpdate,
  CodexView,
  CollectionView,
  EnvironmentView,
  InventoryView,
  QuestLogView,
  PlayerBattleAction,
  PlayerView,
  WildDescriptor,
} from "@aetherbound/server-core";
import type { ServerConnection } from "../net/ServerConnection";

/**
 * Servicios de aplicación del cliente: traducen intenciones de la UI y de los
 * sistemas en peticiones al servidor. La UI no habla con la red directamente.
 */
export class GameClient {
  constructor(private readonly conn: ServerConnection) {}

  player = (): Promise<PlayerView> => this.conn.request("player.get", {});
  chooseStarter = (speciesId: string) => this.conn.request("player.chooseStarter", { speciesId });
  environment = (region: string): Promise<EnvironmentView> => this.conn.request("env.get", { region });
  spawn = (region: string, table: string): Promise<WildDescriptor | null> => this.conn.request("encounter.spawn", { region, table });
  release = (wildId: string) => this.conn.request("encounter.release", { wildId });

  startBattle = (wildId: string): Promise<BattleUpdate> => this.conn.request("battle.startWild", { wildId });
  act = (battleId: string, action: PlayerBattleAction): Promise<BattleUpdate> => this.conn.request("battle.action", { battleId, action });
  captureSync = (battleId: string, attemptId: string, pressesMs: number[]): Promise<BattleUpdate> =>
    this.conn.request("battle.captureSync", { battleId, attemptId, pressesMs });

  collection = (region: string): Promise<CollectionView> => this.conn.request("collection.get", { region });
  moveToParty = (creatureId: string) => this.conn.request("collection.moveToParty", { creatureId });
  moveToStorage = (creatureId: string) => this.conn.request("collection.moveToStorage", { creatureId });
  swap = (partyCreatureId: string, storageCreatureId: string) => this.conn.request("collection.swap", { partyCreatureId, storageCreatureId });
  reorderParty = (order: string[]) => this.conn.request("collection.reorderParty", { order });
  setFavorite = (creatureId: string, favorite: boolean) => this.conn.request("collection.setFavorite", { creatureId, favorite });
  rename = (creatureId: string, nickname: string | null) => this.conn.request("collection.rename", { creatureId, nickname });
  healParty = () => this.conn.request("collection.healParty", {});
  setAbilities = (creatureId: string, abilities: string[]) => this.conn.request("creature.setAbilities", { creatureId, abilities });
  evolve = (creatureId: string, to: string, region: string) => this.conn.request("creature.evolve", { creatureId, to, region });
  choosePath = (creatureId: string, pathId: string) => this.conn.request("creature.choosePath", { creatureId, pathId });
  codex = (): Promise<CodexView> => this.conn.request("codex.get", {});
  questLog = (): Promise<QuestLogView> => this.conn.request("quest.log", {});
  acceptQuest = (questId: string) => this.conn.request("quest.accept", { questId });
  claimQuest = (questId: string) => this.conn.request("quest.claim", { questId });
  questTalk = (npc: string) => this.conn.request("quest.talk", { npc });
  questVisit = (region: string) => this.conn.request("quest.visit", { region });
  inventory = (): Promise<InventoryView> => this.conn.request("inventory.get", {});
  useItem = (itemId: string, creatureId: string) => this.conn.request("inventory.use", { itemId, creatureId });
  debugEnvironment = (env: { timeOfDay?: TimeOfDay; weather?: Weather }) => this.conn.request("debug.setEnvironment", env);
}
