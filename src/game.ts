import {
  ALL_DIRECTIONS,
  cellsIn,
  Dungeon,
  pick,
  randomInt,
  sameCell,
  SIGHT_RADIUS,
  type Cell,
  type Direction,
  type DungeonState,
  type Random,
} from "./dungeon";
import {
  CLASSES,
  SHIELD_TURNS,
  SKILLS,
  type AttackTarget,
  type Bonuses,
  type HeroClass,
  type SkillKind,
  type TreeNode,
} from "./classes";

export const MAX_HEALTH = 25;
export const FLOORS = 6;
/** Added to monster damage and health for every floor below the first, as a share of the original. */
const DAMAGE_PER_FLOOR = 0.2;
const HEALTH_PER_FLOOR = 0.1;
const POTION_HEALING = 8;
const SAFE_DISTANCE = 8;
const LEVEL_HEALING = 8;
const CORRIDOR_SPAWNS = { rat: 21, goblin: 12, gold: 10, potion: 15 };
/** Each floor has this many fewer potions in the corridors than the one above. */
const FEWER_POTIONS_PER_FLOOR = 3;
const ROOM_GUARDS = 3;
const LARGE_ROOM = { cells: 30, extraGoblins: 3 };

export const MONSTERS = {
  rat: { name: "rotta", health: 4, xp: 4, damage: { min: 0, max: 1 } },
  goblin: { name: "goblinen", health: 8, xp: 10, damage: { min: 1, max: 2 } },
  skeleton: { name: "skjelettet", health: 13, xp: 18, damage: { min: 1, max: 3 } },
} as const;

interface Ware {
  name: string;
  description: string;
  price: number;
  /** Added to the price for each one already bought. */
  priceIncrease: number;
  healing?: number;
  bonus?: Partial<Bonuses>;
}

export type WareKind = "potion" | "sword" | "armor" | "amulet";

export const WARES: Record<WareKind, Ware> = {
  potion: { name: "Trylledrikk", description: "Gir 10 helse med en gang.", price: 15, priceIncrease: 0, healing: 10 },
  sword: { name: "Bedre våpen", description: "Angrep +1.", price: 60, priceIncrease: 40, bonus: { damage: 1 } },
  armor: {
    name: "Rustning",
    description: "Treff fra monstre gjør 1 mindre skade, men minst 1.",
    price: 70,
    priceIncrease: 70,
    bonus: { damageTaken: -1 },
  },
  amulet: {
    name: "Livsamulett",
    description: "Maks liv +5, og du får like mye helse.",
    price: 45,
    priceIncrease: 25,
    bonus: { maxHealth: 5 },
  },
};

export const TRAPS_PER_ROOM = { min: 2, max: 4 };

export const TRAPS = {
  spikes: { event: "Du faller i en grop med pigger", cause: "piggene", damage: { min: 2, max: 4 }, poison: 0 },
  rock: { event: "En stein faller fra taket", cause: "steinen", damage: { min: 6, max: 10 }, poison: 0 },
  spiders: { event: "Du tråkker i et edderkopprede", cause: "edderkoppene", damage: { min: 1, max: 4 }, poison: 0 },
  snakes: { event: "Du faller i en grop med giftige slanger", cause: "slangene", damage: { min: 0, max: 0 }, poison: 6 },
} as const;

export type TrapKind = keyof typeof TRAPS;
export type MonsterKind = keyof typeof MONSTERS;
export type ItemKind = "gold" | "potion" | "sword";

export interface Monster {
  kind: MonsterKind;
  cell: Cell;
  health: number;
  maxHealth: number;
  /** Turns until the monster can act again. */
  stunned: number;
}

export type MonsterSpawn = Pick<Monster, "kind" | "cell">;

export interface Item {
  kind: ItemKind;
  cell: Cell;
}

export interface Trap {
  kind: TrapKind;
  cell: Cell;
  sprung: boolean;
}

export interface Skill {
  kind: SkillKind;
  /** Turns left until the skill is ready. */
  cooldown: number;
}

/** What the last skill hit, for drawing. */
export interface Effect {
  skill: SkillKind;
  cells: Cell[];
}

export interface Spawns {
  monsters: readonly MonsterSpawn[];
  items: readonly Item[];
  traps: readonly Omit<Trap, "sprung">[];
}

export interface Floor {
  dungeon: Dungeon;
  spawns: Spawns;
}

/** In the shop, the hero is between two floors. */
export type Status = "playing" | "shop" | "won" | "dead";

/** Everything that is stored as it is. The rest of GameState needs converting. */
const PLAIN_STATE = [
  "floor",
  "hero",
  "health",
  "attackBonus",
  "poison",
  "shield",
  "level",
  "xp",
  "skillPoints",
  "bought",
  "gold",
  "steps",
  "status",
  "monsters",
  "items",
  "traps",
  "skills",
] as const;

/** A game in progress as plain data that survives JSON. */
export interface GameState extends Pick<Game, (typeof PLAIN_STATE)[number]> {
  heroClass: HeroClass;
  floors: { dungeon: DungeonState; spawns: Spawns }[];
  /** Names of the learned nodes in the skill tree. */
  learned: string[];
  seen: Cell[];
  log: string[];
}

const SAVED_LOG_LINES = 20;

export class Game {
  /** Every floor visited so far, and any that are already known because the game was restarted. */
  readonly floors: Floor[];
  /** Floor number, starting at 1. */
  floor = 1;
  dungeon: Dungeon;
  hero: Cell = { x: 0, y: 0 };
  health = MAX_HEALTH;
  attackBonus = 0;
  /** Turns of poison left, each costing one health. */
  poison = 0;
  /** Damage that will be absorbed, and for how many more turns. */
  shield = { amount: 0, turns: 0 };
  level = 1;
  /** Experience earned towards the next level. */
  xp = 0;
  skillPoints = 0;
  readonly learned = new Set<TreeNode>();
  readonly bought: Record<WareKind, number> = { potion: 0, sword: 0, armor: 0, amulet: 0 };
  gold = 0;
  steps = 0;
  status: Status = "playing";
  monsters: Monster[] = [];
  items: Item[] = [];
  traps: Trap[] = [];
  readonly skills: Skill[];
  /** A selected skill that is waiting for a direction. */
  armed?: Skill;
  effect?: Effect;
  /** Cells in view right now, by dungeon index. */
  visible = new Set<number>();
  /** Every cell seen so far on this floor, by dungeon index. */
  readonly seen = new Map<number, Cell>();
  readonly log: string[] = ["Du går ned i mørket. Finn trappen ned!"];

  constructor(
    dungeon: Dungeon,
    readonly heroClass: HeroClass,
    spawns: Spawns = populate(dungeon),
    private readonly random: Random = Math.random,
  ) {
    this.floors = [{ dungeon, spawns }];
    this.dungeon = dungeon;
    this.skills = [{ kind: CLASSES[heroClass].skill, cooldown: 0 }];
    this.enterFloor(spawns);
  }

  static fromState(state: GameState): Game {
    const floors = state.floors.map(({ dungeon, spawns }) => ({ dungeon: new Dungeon(dungeon), spawns }));
    const [first, ...rest] = floors as [Floor, ...Floor[]];
    const game = new Game(first.dungeon, state.heroClass, first.spawns);
    game.floors.push(...rest);
    Object.assign(game, Object.fromEntries(PLAIN_STATE.map((key) => [key, state[key]])));
    game.dungeon = floors[state.floor - 1]!.dungeon;
    for (const { nodes } of CLASSES[state.heroClass].tree) {
      for (const node of nodes) if (state.learned.includes(node.name)) game.learned.add(node);
    }
    game.log.splice(0, Infinity, ...state.log);
    game.seen.clear();
    for (const cell of state.seen) game.seen.set(game.dungeon.index(cell), cell);
    game.look();
    return game;
  }

  /** Shares data with the game, so it must be turned into JSON before the game goes on. */
  getState(): GameState {
    const plain = Object.fromEntries(PLAIN_STATE.map((key) => [key, this[key]])) as Pick<
      Game,
      (typeof PLAIN_STATE)[number]
    >;
    return {
      ...plain,
      heroClass: this.heroClass,
      floors: this.floors.map(({ dungeon, spawns }) => ({ dungeon: dungeon.getState(), spawns })),
      learned: [...this.learned].map(({ name }) => name),
      seen: [...this.seen.values()],
      log: this.log.slice(-SAVED_LOG_LINES),
    };
  }

  get isOver(): boolean {
    return this.status === "won" || this.status === "dead";
  }

  /** A new game with the same class and the same floors. */
  restart(): Game {
    const [first, ...rest] = this.floors as [Floor, ...Floor[]];
    const game = new Game(first.dungeon, this.heroClass, first.spawns, this.random);
    game.floors.push(...rest);
    return game;
  }

  /** Leaves the shop and enters the next floor. */
  descend(): void {
    if (this.status !== "shop") return;
    if (!this.floors[this.floor]) {
      const dungeon = new Dungeon();
      this.floors.push({ dungeon, spawns: populate(dungeon, this.random, this.floor + 1) });
    }
    const { dungeon, spawns } = this.floors[this.floor]!;
    this.floor++;
    this.dungeon = dungeon;
    this.status = "playing";
    this.log.push(`Du går ned til etasje ${this.floor}. Monstrene er sterkere her.`);
    this.enterFloor(spawns);
  }

  priceOf(kind: WareKind): number {
    return WARES[kind].price + this.bought[kind] * WARES[kind].priceIncrease;
  }

  canBuy(kind: WareKind): boolean {
    const useful = !WARES[kind].healing || this.health < this.maxHealth;
    return this.status === "shop" && useful && this.gold >= this.priceOf(kind);
  }

  buy(kind: WareKind): boolean {
    if (!this.canBuy(kind)) return false;
    const { name, healing, bonus } = WARES[kind];
    this.gold -= this.priceOf(kind);
    this.bought[kind]++;
    this.heal((healing ?? 0) + (bonus?.maxHealth ?? 0));
    this.log.push(`Du kjøper ${name.toLowerCase()}.`);
    return true;
  }

  private enterFloor(spawns: Spawns): void {
    this.hero = this.dungeon.start;
    this.poison = 0;
    this.shield = { amount: 0, turns: 0 };
    this.armed = undefined;
    this.effect = undefined;
    for (const skill of this.skills) skill.cooldown = 0;
    this.monsters = spawns.monsters.map((spawn) => {
      const health = Math.round(MONSTERS[spawn.kind].health * (1 + HEALTH_PER_FLOOR * (this.floor - 1)));
      return { ...spawn, health, maxHealth: health, stunned: 0 };
    });
    this.items = [...spawns.items];
    this.traps = spawns.traps.map((spawn) => ({ ...spawn, sprung: false }));
    this.seen.clear();
    this.look();
  }

  /** Damage range of a normal attack. */
  get damage(): { min: number; max: number } {
    const { min, max } = CLASSES[this.heroClass].damage;
    const bonus = this.attackBonus + this.bonus("damage");
    return { min: min + bonus, max: max + bonus };
  }

  get maxHealth(): number {
    return MAX_HEALTH + this.bonus("maxHealth");
  }

  get xpToNextLevel(): number {
    return 5 * this.level ** 2 + 5 * this.level;
  }

  canLearn(node: TreeNode): boolean {
    if (this.status !== "playing" || this.skillPoints === 0 || this.learned.has(node)) return false;
    return CLASSES[this.heroClass].tree.some(({ nodes }) => {
      const position = nodes.indexOf(node);
      return position >= 0 && nodes.slice(0, position).every((earlier) => this.learned.has(earlier));
    });
  }

  /** Spends a skill point on a node in the class' skill tree. This does not take a turn. */
  learn(node: TreeNode): boolean {
    if (!this.canLearn(node)) return false;
    this.skillPoints--;
    this.learned.add(node);
    if (node.skill) this.skills.push({ kind: node.skill, cooldown: 0 });
    if (node.bonus?.maxHealth) this.heal(node.bonus.maxHealth);
    this.log.push(`Du lærer ${node.name}.`);
    return true;
  }

  private bonus(kind: keyof Bonuses): number {
    const learned = [...this.learned].reduce((sum, node) => sum + (node.bonus?.[kind] ?? 0), 0);
    const wares = Object.keys(WARES) as WareKind[];
    return wares.reduce((sum, ware) => sum + this.bought[ware] * (WARES[ware].bonus?.[kind] ?? 0), learned);
  }

  private cooldownOf(kind: SkillKind): number {
    return [...this.learned].reduce(
      (turns, { faster }) => (faster?.skill === kind ? turns - faster.turns : turns),
      SKILLS[kind].cooldown,
    );
  }

  private gainXp(amount: number): void {
    this.xp += amount;
    while (this.xp >= this.xpToNextLevel) {
      this.xp -= this.xpToNextLevel;
      this.level++;
      this.skillPoints++;
      this.heal(LEVEL_HEALING);
      this.log.push(`Du er nå nivå ${this.level} og får ett ferdighetspoeng!`);
    }
  }

  /**
   * Uses the skill in a slot, or arms it if it needs a direction. Selecting an armed skill
   * again cancels it. Returns false if no turn was spent.
   */
  selectSkill(slot: number): boolean {
    const skill = this.skills[slot];
    if (this.status !== "playing" || !skill) return false;
    this.effect = undefined;
    const info = SKILLS[skill.kind];
    if (skill === this.armed) {
      this.armed = undefined;
      return false;
    }
    if (skill.cooldown > 0) {
      this.note(`${info.name} er ikke klar ennå.`);
      return false;
    }
    if (info.target === "self") return this.useOnSelf(skill);
    if (info.target === "around" || info.target === "view") return this.useAttack(skill, this.areaCells(info.target));
    this.armed = skill;
    this.note(`${info.name}: velg en retning.`);
    return false;
  }

  /** Moves the hero, attacks whatever is in the way or aims the armed skill. Returns false if no turn was spent. */
  act(direction: Direction): boolean {
    if (this.status !== "playing") return false;
    this.effect = undefined;
    if (this.armed) {
      const { target } = SKILLS[this.armed.kind];
      return target !== "self" && this.useAttack(this.armed, this.aimedCells(target, direction));
    }
    const next = this.dungeon.move(this.hero, direction);
    if (!next) return false;

    const monster = this.monsterAt(next);
    if (monster) {
      this.attack(monster, this.rollDamage());
    } else {
      this.hero = next;
      this.steps++;
      this.look();
      this.pickUp();
      if (sameCell(next, this.dungeon.goal)) {
        this.status = this.floor < FLOORS ? "shop" : "won";
        this.log.push(this.status === "shop" ? "Du finner trappen ned." : "Du har kommet gjennom hele labyrinten!");
        return true;
      }
    }
    this.endTurn();
    return true;
  }

  private useOnSelf(skill: Skill): boolean {
    const info = SKILLS[skill.kind];
    if (info.target !== "self") return false;
    const { name, healing, shield, curesPoison } = info;
    const canHeal = healing && this.health < this.maxHealth;
    const canCure = curesPoison && this.poison > 0;
    if (!canHeal && !canCure && !shield) {
      this.note(`Du trenger ikke ${name} nå.`);
      return false;
    }

    if (canCure) {
      this.poison = 0;
      this.log.push(`${name} fjerner giften.`);
    }
    if (canHeal) {
      const healed = this.heal(randomInt(this.random, healing.min, healing.max));
      this.log.push(`${name} gir deg ${healed} helse.`);
    }
    if (shield) {
      this.shield = { amount: shield, turns: SHIELD_TURNS };
      this.log.push(`${name} beskytter deg mot ${shield} skade.`);
    }
    this.effect = { skill: skill.kind, cells: [this.hero] };
    this.endTurn(skill);
    return true;
  }

  /** Cells an aimed skill passes through. It reaches no further than the hero can see. */
  private aimedCells(target: AttackTarget, direction: Direction): Cell[] {
    const cells: Cell[] = [];
    let next = this.dungeon.move(this.hero, direction);
    while (next && this.isVisible(next)) {
      cells.push(next);
      if (target === "adjacent" || (target === "sight" && this.monsterAt(next))) break;
      next = this.dungeon.move(next, direction);
    }
    return cells;
  }

  private areaCells(target: "around" | "view"): Cell[] {
    if (target === "view") return this.dungeon.visibleFrom(this.hero).slice(1);
    return ALL_DIRECTIONS.flatMap((direction) => this.aimedCells("adjacent", direction));
  }

  private useAttack(skill: Skill, cells: Cell[]): boolean {
    const info = SKILLS[skill.kind];
    if (info.target === "self") return false;
    const targets = cells.flatMap((cell) => this.monsterAt(cell) ?? []);
    if (targets.length === 0) {
      this.note(`${info.name}: ingen å treffe der.`);
      return false;
    }

    this.armed = undefined;
    this.effect = { skill: skill.kind, cells };
    for (const monster of targets) {
      if (info.multiplier > 0) this.attack(monster, this.rollDamage() * info.multiplier + info.bonus, info.name);
      if (info.stun && monster.health > 0) {
        monster.stunned = info.stun;
        this.log.push(`${capitalize(MONSTERS[monster.kind].name)} er lammet i ${info.stun} runder.`);
      }
    }
    this.endTurn(skill);
    return true;
  }

  private endTurn(used?: Skill): void {
    for (const skill of this.skills) skill.cooldown = Math.max(0, skill.cooldown - 1);
    if (used) used.cooldown = this.cooldownOf(used.kind);
    // Poison runs before the trap, so a new bite starts hurting on the next turn.
    this.sufferPoison();
    this.springTrap();
    this.moveMonsters();
    this.shield.turns = Math.max(0, this.shield.turns - 1);
    if (this.shield.turns === 0) this.shield.amount = 0;
  }

  /** Rounds up or down so that the average is exact, since most hits are too small for 20 % to show otherwise. */
  private roundRandomly(value: number): number {
    const whole = Math.floor(value);
    return this.random() < value - whole ? whole + 1 : whole;
  }

  private rollDamage(): number {
    return randomInt(this.random, this.damage.min, this.damage.max);
  }

  private heal(amount: number): number {
    const healed = Math.min(amount, this.maxHealth - this.health);
    this.health += healed;
    return healed;
  }

  /** Logs a message, unless it was also the last one. */
  private note(text: string): void {
    if (this.log.at(-1) !== text) this.log.push(text);
  }

  isVisible(cell: Cell): boolean {
    return this.visible.has(this.dungeon.index(cell));
  }

  private look(): void {
    const cells = this.dungeon.visibleFrom(this.hero);
    this.visible = new Set(cells.map((cell) => this.dungeon.index(cell)));
    for (const cell of cells) this.seen.set(this.dungeon.index(cell), cell);
  }

  private monsterAt(cell: Cell): Monster | undefined {
    return this.monsters.find((monster) => sameCell(monster.cell, cell));
  }

  private attack(monster: Monster, damage: number, skillName?: string): void {
    const { name, xp } = MONSTERS[monster.kind];
    monster.health -= damage;
    if (monster.health > 0) {
      this.log.push(`${skillName ?? "Du"} treffer ${name} for ${damage}.`);
    } else {
      this.monsters = this.monsters.filter((other) => other !== monster);
      this.log.push(`${skillName ?? "Du"} beseirer ${name}! +${xp} XP`);
      this.heal(this.bonus("healOnKill"));
      this.gainXp(xp);
    }
  }

  private pickUp(): void {
    const item = this.items.find(({ cell }) => sameCell(cell, this.hero));
    if (!item) return;
    if (item.kind === "potion" && this.health === this.maxHealth) {
      this.note("Du har full helse og lar trylledrikken stå.");
      return;
    }

    this.items = this.items.filter((other) => other !== item);
    if (item.kind === "gold") {
      const amount = randomInt(this.random, 5, 20);
      this.gold += amount;
      this.log.push(`Du finner ${amount} gull.`);
    } else if (item.kind === "potion") {
      const healed = this.heal(POTION_HEALING + this.bonus("potionHealing"));
      this.log.push(`Du drikker en trylledrikk og får ${healed} liv.`);
    } else {
      this.attackBonus++;
      this.log.push("Du finner et bedre sverd. Angrep +1!");
    }
  }

  private springTrap(): void {
    const trap = this.traps.find(({ cell, sprung }) => !sprung && sameCell(cell, this.hero));
    if (!trap || this.status !== "playing") return;
    trap.sprung = true;
    const { event, cause, damage, poison } = TRAPS[trap.kind];
    if (poison > 0) {
      this.poison = poison;
      this.log.push(`${event}. Du er forgiftet i ${poison} runder!`);
    } else {
      const roll = randomInt(this.random, damage.min, damage.max);
      const amount = this.absorb(Math.max(1, roll + this.bonus("trapDamage")));
      this.log.push(`${event}! Du tar ${amount} skade.`);
      this.hurt(amount, cause);
    }
  }

  private sufferPoison(): void {
    if (this.poison === 0) return;
    this.poison--;
    this.log.push("Giften gjør 1 skade.");
    this.hurt(1, "giften");
  }

  /** Returns the damage that gets through the shield. */
  private absorb(damage: number): number {
    const absorbed = Math.min(damage, this.shield.amount);
    this.shield.amount -= absorbed;
    if (absorbed > 0) this.log.push(`Skjoldet stopper ${absorbed} skade.`);
    return damage - absorbed;
  }

  private hurt(amount: number, cause: string): void {
    this.health = Math.max(0, this.health - amount);
    if (this.health > 0) return;
    this.status = "dead";
    this.log.push(`Du ble drept av ${cause}.`);
  }

  // Monsters in view take the shortest way to the hero, around each other if they can.
  private moveMonsters(): void {
    const distances = this.dungeon.distancesFrom(this.hero, 2 * SIGHT_RADIUS);
    const distanceTo = (cell: Cell) => distances.get(this.dungeon.index(cell)) ?? Infinity;
    for (const monster of this.monsters) {
      if (this.status !== "playing") return;
      if (monster.stunned > 0) {
        monster.stunned--;
        continue;
      }
      if (!this.isVisible(monster.cell)) continue;
      const distance = distanceTo(monster.cell);
      if (distance > 1) {
        const closer = ALL_DIRECTIONS.map((direction) => this.dungeon.move(monster.cell, direction)).find(
          (cell) => cell && distanceTo(cell) < distance && !this.monsterAt(cell),
        );
        if (closer) monster.cell = closer;
        continue;
      }

      const { name, damage } = MONSTERS[monster.kind];
      const roll = randomInt(this.random, damage.min, damage.max);
      if (roll === 0) {
        this.log.push(`Du unngår angrepet fra ${name}.`);
        continue;
      }
      const damageTaken = CLASSES[this.heroClass].damageTaken + this.bonus("damageTaken");
      const strength = this.roundRandomly(roll * (1 + DAMAGE_PER_FLOOR * (this.floor - 1)));
      const amount = this.absorb(Math.max(1, strength + damageTaken));
      if (amount > 0) this.log.push(`Du blir truffet av ${name} for ${amount}.`);
      this.hurt(amount, name);
    }
  }
}

export function populate(dungeon: Dungeon, random: Random = Math.random, floor = 1): Spawns {
  const monsters: MonsterSpawn[] = [];
  const items: Item[] = [];
  const traps: Omit<Trap, "sprung">[] = [];
  const taken = new Set([dungeon.index(dungeon.start), dungeon.index(dungeon.goal)]);
  const isFree = (cell: Cell) => !taken.has(dungeon.index(cell));
  const claim = (cells: Cell[]): Cell => {
    const cell = pick(random, cells.filter(isFree));
    taken.add(dungeon.index(cell));
    return cell;
  };

  const board = { x: 0, y: 0, width: dungeon.columns, height: dungeon.rows };
  const corridors = cellsIn(board).filter(
    (cell) => cell.x + cell.y >= SAFE_DISTANCE && dungeon.isReachable(cell) && !dungeon.roomAt(cell),
  );

  for (const room of dungeon.rooms) {
    const cells = cellsIn(room);
    items.push({ kind: "gold", cell: claim(cells) });
    // One sword per floor, so that finding them does not outpace the monsters.
    items.push({ kind: room === dungeon.rooms[0] ? "sword" : "potion", cell: claim(cells) });

    // Doorways are avoided when there is room, since a trap there is hard to walk around.
    const awayFromDoors = cells.filter((cell) =>
      ALL_DIRECTIONS.every((direction) => {
        const next = dungeon.move(cell, direction);
        return !next || dungeon.roomAt(next) === room;
      }),
    );
    const trapCount = randomInt(random, TRAPS_PER_ROOM.min, TRAPS_PER_ROOM.max);
    for (let i = 0; i < trapCount; i++) {
      const hasSpace = awayFromDoors.some(isFree);
      const kind = pick(random, Object.keys(TRAPS) as TrapKind[]);
      traps.push({ kind, cell: claim(hasSpace ? awayFromDoors : cells) });
    }

    // The smallest rooms can be full by now, so guards that do not fit wait in the corridors.
    const guards = Array.from({ length: ROOM_GUARDS }, () => pick<MonsterKind>(random, ["goblin", "skeleton"]));
    if (cells.length >= LARGE_ROOM.cells) {
      guards.push(...Array.from({ length: LARGE_ROOM.extraGoblins }, () => "goblin" as const));
    }
    for (const kind of guards) monsters.push({ kind, cell: claim(cells.some(isFree) ? cells : corridors) });
  }

  for (const kind of ["rat", "goblin"] as const) {
    for (let i = 0; i < CORRIDOR_SPAWNS[kind]; i++) monsters.push({ kind, cell: claim(corridors) });
  }
  for (let i = 0; i < CORRIDOR_SPAWNS.gold; i++) items.push({ kind: "gold", cell: claim(corridors) });
  const potions = CORRIDOR_SPAWNS.potion - FEWER_POTIONS_PER_FLOOR * (floor - 1);
  for (let i = 0; i < potions; i++) items.push({ kind: "potion", cell: claim(corridors) });
  return { monsters, items, traps };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
