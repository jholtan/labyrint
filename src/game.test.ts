import { describe, expect, it } from "vitest";
import { ALL_DIRECTIONS, cellsIn, Dungeon, sameCell, type Cell, type Direction } from "./dungeon";
import { CLASSES, SKILLS, SKILL_SLOTS, type HeroClass, type SkillKind, type TreeNode } from "./classes";
import { FLOORS, Game, MAX_HEALTH, MONSTERS, populate, TRAPS, WARES, type MonsterKind, type Spawns, type TrapKind } from "./game";
import { PALETTE, SPRITE_SIZE, SPRITES } from "./sprites";

const dungeon = new Dungeon();
const path = dungeon.findPath(dungeon.start, dungeon.goal);
const first = path[1]!;
const empty: Spawns = { monsters: [], items: [], traps: [] };
const lowest = () => 0;
const highest = () => 0.999;

function towards(from: Cell, to: Cell): Direction {
  return ALL_DIRECTIONS.find((direction) => {
    const next = dungeon.move(from, direction);
    return next && sameCell(next, to);
  })!;
}

describe("Game", () => {
  const walk = (game: Game) => {
    for (const cell of path.slice(1)) game.act(towards(game.hero, cell));
  };

  it("leads through the shop to the next floor, and is won on the last", () => {
    const game = new Game(dungeon, "thief", empty);
    for (let i = 1; i < FLOORS; i++) game.floors.push({ dungeon, spawns: empty });
    for (let floor = 1; floor < FLOORS; floor++) {
      expect(game.floor).toBe(floor);
      walk(game);
      expect(game.status).toBe("shop");
      expect(ALL_DIRECTIONS.some((direction) => game.act(direction))).toBe(false);
      game.descend();
      expect(game.hero).toEqual(dungeon.start);
      expect(game.isVisible(dungeon.goal)).toBe(false);
      expect(game.seen.size).toBe(dungeon.visibleFrom(dungeon.start).length);
    }
    walk(game);
    expect(game.status).toBe("won");
    expect(game.steps).toBe(FLOORS * (path.length - 1));
    game.descend();
    expect(game.floor).toBe(FLOORS);
  });

  it("builds a new dungeon for the next floor, and keeps it when restarted", () => {
    const game = new Game(dungeon, "thief", empty);
    walk(game);
    game.gold = 50;
    game.descend();
    expect(game.dungeon).not.toBe(dungeon);
    expect(game.monsters.length).toBeGreaterThan(0);
    expect(game.gold).toBe(50);

    const restarted = game.restart();
    expect([restarted.floor, restarted.gold]).toEqual([1, 0]);
    walk(restarted);
    restarted.descend();
    expect(restarted.dungeon).toBe(game.dungeon);
  });

  it("makes monsters deal 20 % more damage and have 10 % more health per floor", () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const spawns: Spawns = { monsters: [{ kind: "skeleton", cell: first }], items: [], traps: [] };
    const averages: number[] = [];
    const healths: number[] = [];
    const game = new Game(dungeon, "thief", spawns, random);
    for (let i = 1; i < FLOORS; i++) game.floors.push({ dungeon, spawns });
    for (let floor = 1; floor <= FLOORS; floor++) {
      healths.push(game.monsters[0]!.maxHealth);
      game.monsters[0]!.health = Infinity;
      let lost = 0;
      for (let i = 0; i < 4000; i++) {
        game.health = MAX_HEALTH;
        game.act(towards(game.hero, first));
        lost += MAX_HEALTH - game.health;
      }
      averages.push(lost / 4000);
      game.status = "shop";
      game.descend();
    }
    expect(healths).toEqual([13, 14, 16, 17, 18, 20]);
    averages.forEach((average, i) => expect(average).toBeCloseTo(2 * (1 + 0.2 * i), 0.5));
  });

  it("sells health and equipment in the shop only", () => {
    const game = new Game(dungeon, "thief", empty);
    game.gold = 1000;
    expect(game.buy("sword")).toBe(false);
    game.status = "shop";
    expect(game.buy("potion")).toBe(false);
    game.health = 5;
    expect(game.buy("potion")).toBe(true);
    expect([game.health, game.gold]).toEqual([15, 1000 - WARES.potion.price]);

    game.gold = WARES.sword.price;
    expect(game.buy("sword")).toBe(true);
    expect([game.gold, game.damage.min]).toEqual([0, CLASSES.thief.damage.min + 1]);
    expect(game.priceOf("sword")).toBeGreaterThan(WARES.sword.price);
    expect(game.buy("amulet")).toBe(false);
    game.gold = WARES.amulet.price;
    expect(game.buy("amulet")).toBe(true);
    expect([game.health, game.maxHealth]).toEqual([20, MAX_HEALTH + 5]);
  });

  it("has fewer potions on deeper floors", () => {
    const potions = (floor: number) =>
      populate(dungeon, Math.random, floor).items.filter(({ kind }) => kind === "potion").length;
    for (let floor = 2; floor <= FLOORS; floor++) expect(potions(floor)).toBeLessThan(potions(floor - 1));
  });

  it("remembers seen cells after they leave the view", () => {
    const game = new Game(dungeon, "thief", empty);
    const before = [...game.seen.keys()];
    for (const cell of path.slice(1)) game.act(towards(game.hero, cell));
    for (const index of before) expect(game.seen.has(index)).toBe(true);
    expect(game.isVisible(dungeon.start)).toBe(false);
  });

  it("attacks a monster in the way instead of moving, and the monster strikes back", () => {
    const game = new Game(dungeon, "thief", { monsters: [{ kind: "skeleton", cell: first }], items: [], traps: [] }, highest);
    const direction = towards(game.hero, first);
    game.act(direction);
    expect(game.hero).toEqual(dungeon.start);
    expect(game.monsters[0]!.health).toBe(9);
    expect(game.health).toBe(MAX_HEALTH - 3);
    for (let i = 0; i < 3; i++) game.act(direction);
    expect(game.monsters).toHaveLength(0);
    game.act(direction);
    expect(game.hero).toEqual(first);
  });

  it("ends when the hero dies", () => {
    const game = new Game(dungeon, "thief", { monsters: [{ kind: "skeleton", cell: first }], items: [], traps: [] }, lowest);
    game.health = 1;
    game.act(towards(game.hero, first));
    expect(game.status).toBe("dead");
    expect(game.act(towards(game.hero, first))).toBe(false);
  });

  it("applies items, but leaves potions when at full health", () => {
    const pickUp = (kind: "gold" | "potion" | "sword", health = MAX_HEALTH) => {
      const game = new Game(dungeon, "thief", { monsters: [], items: [{ kind, cell: first }], traps: [] }, lowest);
      game.health = health;
      game.act(towards(game.hero, first));
      return game;
    };
    expect(pickUp("gold").gold).toBe(5);
    expect(pickUp("sword").attackBonus).toBe(1);
    expect(pickUp("potion", 5).health).toBe(13);
    expect(pickUp("potion", MAX_HEALTH - 5).health).toBe(MAX_HEALTH);
    expect(pickUp("potion").items).toHaveLength(1);
  });

  const stepOnTrap = (kind: TrapKind, random: () => number, health = MAX_HEALTH) => {
    const game = new Game(dungeon, "thief", { monsters: [], items: [], traps: [{ kind, cell: first }] }, random);
    game.health = health;
    game.act(towards(game.hero, first));
    return game;
  };

  it.each([
    ["spikes", 2, 4],
    ["rock", 6, 10],
    ["spiders", 1, 4],
  ] as const)("%s deals %i to %i damage, once", (kind, min, max) => {
    expect(stepOnTrap(kind, lowest).health).toBe(MAX_HEALTH - min);
    const game = stepOnTrap(kind, highest);
    expect(game.health).toBe(MAX_HEALTH - max);
    game.act(towards(first, dungeon.start));
    game.act(towards(dungeon.start, first));
    expect(game.health).toBe(MAX_HEALTH - max);
  });

  it("snakes deal 1 damage on each of the next 6 turns", () => {
    const game = stepOnTrap("snakes", lowest);
    const healths = [game.health];
    for (let i = 0; i < 8; i++) {
      game.act(sameCell(game.hero, first) ? towards(first, dungeon.start) : towards(dungeon.start, first));
      healths.push(game.health);
    }
    expect(healths.map((health) => MAX_HEALTH - health)).toEqual([0, 1, 2, 3, 4, 5, 6, 6, 6]);
  });

  it("can die from traps and poison", () => {
    expect(stepOnTrap("rock", lowest, 6).status).toBe("dead");
    const game = stepOnTrap("snakes", lowest, 1);
    expect(game.status).toBe("playing");
    game.act(towards(first, dungeon.start));
    expect(game.status).toBe("dead");
  });

  it("has 2 to 4 traps in every room and none elsewhere, using every kind", () => {
    const counts = new Set<number>();
    const kinds = new Set<TrapKind>();
    for (let i = 0; i < 100; i++) {
      const other = new Dungeon();
      const { traps } = populate(other);
      for (const { kind } of traps) kinds.add(kind);
      for (const room of other.rooms) counts.add(traps.filter(({ cell }) => other.roomAt(cell) === room).length);
      expect(traps.every(({ cell }) => other.roomAt(cell))).toBe(true);
    }
    expect([...counts].sort()).toEqual([2, 3, 4]);
    expect(kinds.size).toBe(Object.keys(TRAPS).length);
  });

  it("can be restarted with the same monsters and items", () => {
    const spawns = populate(dungeon);
    const game = new Game(dungeon, "thief", spawns);
    for (const cell of path.slice(1)) game.act(towards(game.hero, cell));
    const restarted = game.restart();
    expect(restarted.monsters.map(({ kind, cell }) => ({ kind, cell }))).toEqual(populatedMonsters(spawns));
    expect(restarted.items).toEqual(spawns.items);
  });

  it("has 33 corridor monsters, and 3 more per room or 6 for large rooms", () => {
    for (let i = 0; i < 50; i++) {
      const other = new Dungeon();
      const guards = other.rooms.reduce((sum, room) => sum + (cellsIn(room).length >= 30 ? 6 : 3), 0);
      expect(populate(other).monsters).toHaveLength(33 + guards);
    }
  });

  it("never places two things in the same cell, or anything at the start or goal", () => {
    for (let i = 0; i < 50; i++) {
      const other = new Dungeon();
      const { monsters, items, traps } = populate(other);
      const cells = [other.start, other.goal, ...[...monsters, ...items, ...traps].map(({ cell }) => cell)];
      expect(cells.every((cell) => other.isReachable(cell))).toBe(true);
      expect(new Set(cells.map((cell) => other.index(cell))).size).toBe(cells.length);
    }
  });
});

function populatedMonsters({ monsters }: Spawns) {
  return monsters.map(({ kind, cell }) => ({ kind, cell }));
}

describe("classes", () => {
  const straight = dungeon.rooms.find(({ width }) => width >= 3)!;
  const fight = (heroClass: HeroClass, random: () => number, distance = 1, kind: MonsterKind = "skeleton") => {
    const cell = { x: straight.x + distance, y: straight.y };
    const game = new Game(dungeon, heroClass, { monsters: [{ kind, cell }], items: [], traps: [] }, random);
    game.hero = { x: straight.x, y: straight.y };
    game.visible = new Set(dungeon.visibleFrom(game.hero).map((visible) => dungeon.index(visible)));
    return game;
  };
  const healthAfter = (game: Game) => game.monsters[0]?.health ?? 0;

  it("ranks damage dealt and taken as described", () => {
    const { warrior, mage, thief, priest } = CLASSES;
    expect(warrior.damageTaken).toBeLessThan(thief.damageTaken);
    expect(thief.damageTaken).toBeLessThan(mage.damageTaken);
    expect(priest.damageTaken).toBe(mage.damageTaken);
    expect(mage.damage.min).toBeGreaterThan(warrior.damage.min);
    expect(thief.damage).toEqual(warrior.damage);
    expect(priest.damage).toEqual(warrior.damage);

    const lost = (heroClass: HeroClass) => {
      const game = fight(heroClass, highest);
      game.act("right");
      return MAX_HEALTH - game.health;
    };
    expect([lost("warrior"), lost("thief"), lost("mage"), lost("priest")]).toEqual([2, 3, 4, 4]);
  });

  it("does not turn a missed attack into damage", () => {
    const game = fight("mage", lowest, 1, "rat");
    game.monsters[0]!.health = 100;
    game.act("right");
    expect(game.health).toBe(MAX_HEALTH);
  });

  it("Kraftslag deals double damage, only to adjacent monsters, and then recharges", () => {
    const game = fight("warrior", highest);
    game.monsters[0]!.health = 100;
    expect(game.selectSkill(0)).toBe(false);
    expect(game.act("right")).toBe(true);
    expect(healthAfter(game)).toBe(100 - 8);
    for (let i = 0; i < SKILLS.powerStrike.cooldown; i++) {
      game.selectSkill(0);
      expect(game.armed).toBeUndefined();
      game.act("right");
    }
    game.selectSkill(0);
    expect(game.armed).toBeDefined();

    const far = fight("warrior", highest, 2);
    far.selectSkill(0);
    expect(far.act("right")).toBe(false);
    expect(far.skills[0]!.cooldown).toBe(0);
  });

  it("Ildkule deals double damage plus 4 from a distance", () => {
    const game = fight("mage", lowest, 2);
    game.monsters[0]!.health = 100;
    game.selectSkill(0);
    game.act("right");
    expect(healthAfter(game)).toBe(100 - (2 * 3 + 4));
    expect(game.hero).toEqual({ x: straight.x, y: straight.y });
  });

  it("Pil og bue deals normal damage from a distance", () => {
    const game = fight("thief", highest, 2);
    game.selectSkill(0);
    game.act("right");
    expect(healthAfter(game)).toBe(MONSTERS.skeleton.health - 4);
  });

  it("Velsignelse heals 4 to 6, and is not wasted at full health", () => {
    const bless = (random: () => number, health: number) => {
      const game = new Game(dungeon, "priest", empty, random);
      game.health = health;
      return { spent: game.selectSkill(0), health: game.health };
    };
    expect(bless(lowest, 5)).toEqual({ spent: true, health: 9 });
    expect(bless(highest, 5)).toEqual({ spent: true, health: 11 });
    expect(bless(highest, MAX_HEALTH)).toEqual({ spent: false, health: MAX_HEALTH });
  });

  it("cancels an armed skill when it is selected again, and ignores empty slots", () => {
    const game = fight("thief", lowest);
    game.selectSkill(0);
    game.selectSkill(0);
    expect(game.armed).toBeUndefined();
    expect(game.selectSkill(4)).toBe(false);
  });
});

describe("experience and skill trees", () => {
  const room = dungeon.rooms.find(({ width }) => width >= 3)!;
  const at = (distance: number) => ({ x: room.x + distance, y: room.y });
  const arena = (heroClass: HeroClass, random = lowest, distances: number[] = [], kind: MonsterKind = "rat") => {
    const monsters = distances.map((distance) => ({ kind, cell: at(distance) }));
    const game = new Game(dungeon, heroClass, { monsters, items: [], traps: [] }, random);
    game.hero = at(0);
    game.visible = new Set(dungeon.visibleFrom(game.hero).map((cell) => dungeon.index(cell)));
    return game;
  };
  const learnSkill = (game: Game, kind: SkillKind) => {
    const branch = CLASSES[game.heroClass].tree.find(({ nodes }) => nodes.some(({ skill }) => skill === kind))!;
    for (const node of branch.nodes) {
      game.skillPoints++;
      game.learn(node);
      if (node.skill === kind) break;
    }
    return game.skills.findIndex((skill) => skill.kind === kind);
  };

  it("gives XP for a kill, and one skill point per level", () => {
    const game = arena("thief", highest, [1]);
    game.act("right");
    expect(game.xp).toBe(MONSTERS.rat.xp);
    expect([game.level, game.skillPoints]).toEqual([1, 0]);

    const other = arena("thief", highest, [1]);
    other.xp = other.xpToNextLevel - 1;
    const needed = other.xpToNextLevel;
    other.act("right");
    expect([other.level, other.skillPoints]).toEqual([2, 1]);
    expect(other.xp).toBe(MONSTERS.rat.xp - 1);
    expect(other.xpToNextLevel).toBeGreaterThan(needed);
  });

  it("requires a point and the earlier nodes in the branch, and ignores other classes", () => {
    const game = arena("mage");
    const [firstNode, secondNode] = CLASSES.mage.tree[0]!.nodes as [TreeNode, TreeNode];
    expect(game.learn(firstNode)).toBe(false);
    game.skillPoints = 2;
    expect(game.learn(secondNode)).toBe(false);
    expect(game.learn(CLASSES.thief.tree[0]!.nodes[0]!)).toBe(false);
    expect(game.learn(firstNode)).toBe(true);
    expect(game.learn(firstNode)).toBe(false);
    expect(game.learn(secondNode)).toBe(true);
    expect(game.skillPoints).toBe(0);
  });

  it.each(Object.keys(CLASSES) as HeroClass[])("%s can learn the whole tree within the skill bar", (heroClass) => {
    const game = arena(heroClass);
    const nodes = CLASSES[heroClass].tree.flatMap((branch) => branch.nodes);
    game.skillPoints = nodes.length;
    for (const node of nodes) expect(game.learn(node)).toBe(true);
    expect(game.skills.length).toBeGreaterThan(1);
    expect(game.skills.length).toBeLessThanOrEqual(SKILL_SLOTS);
    expect(game.health).toBe(game.maxHealth);
  });

  it("shortens cooldowns and raises damage", () => {
    const game = arena("mage", lowest, [2], "skeleton");
    game.skillPoints = 2;
    game.learn(CLASSES.mage.tree[0]!.nodes[0]!);
    game.learn(CLASSES.mage.tree[0]!.nodes[1]!);
    expect(game.damage).toEqual({ min: 4, max: 7 });
    game.selectSkill(0);
    game.act("right");
    expect(game.skills[0]!.cooldown).toBe(SKILLS.fireball.cooldown - 2);
  });

  it("hits every monster in a line, and stunned monsters lose their turns", () => {
    const game = arena("mage", lowest, [1, 2], "skeleton");
    const line = learnSkill(game, "lightning");
    game.selectSkill(line);
    game.act("right");
    expect(game.monsters.map(({ health }) => health)).toEqual([8, 8]);

    const other = arena("mage", lowest, [1], "skeleton");
    other.monsters[0]!.health = 100;
    other.selectSkill(learnSkill(other, "frostBolt"));
    other.act("right");
    other.act("right");
    other.act("right");
    expect(other.health).toBe(MAX_HEALTH);
    other.act("right");
    expect(other.health).toBeLessThan(MAX_HEALTH);
  });

  it("sees, attracts and hits monsters diagonally across a room", () => {
    const place = (heroClass: HeroClass) => {
      const cell = { x: room.x + 2, y: room.y + 2 };
      const spawns: Spawns = { monsters: [{ kind: "skeleton", cell }], items: [], traps: [] };
      const game = new Game(dungeon, heroClass, spawns, lowest);
      game.hero = at(0);
      game.visible = new Set(dungeon.visibleFrom(game.hero).map((visible) => dungeon.index(visible)));
      return game;
    };
    const priest = place("priest");
    expect(priest.selectSkill(learnSkill(priest, "holyLight"))).toBe(true);
    expect(priest.monsters[0]!.health).toBeLessThan(MONSTERS.skeleton.health);

    const { cell } = priest.monsters[0]!;
    expect(cell.x - room.x + cell.y - room.y).toBe(3);
    for (let i = 0; i < 2; i++) {
      priest.skills[0]!.cooldown = 0;
      priest.health = 10;
      priest.selectSkill(0);
    }
    const next = priest.monsters[0]!.cell;
    expect(next.x - room.x + next.y - room.y).toBe(1);
  });

  it("uses area skills at once, and only when there is something to hit", () => {
    const game = arena("thief", lowest, [2], "skeleton");
    expect(game.selectSkill(learnSkill(game, "smokeBomb"))).toBe(true);
    expect(game.monsters[0]).toMatchObject({ health: MONSTERS.skeleton.health, cell: at(2) });
    const alone = arena("warrior", lowest, [2]);
    expect(alone.selectSkill(learnSkill(alone, "whirlwind"))).toBe(false);
  });

  it("absorbs damage with a shield until it wears off", () => {
    const game = arena("priest", highest, [1], "skeleton");
    game.monsters[0]!.health = 100;
    expect(game.selectSkill(learnSkill(game, "divineShield"))).toBe(true);
    expect([game.health, game.shield.amount]).toEqual([MAX_HEALTH, 4]);
    game.act("right");
    expect([game.health, game.shield.amount]).toEqual([MAX_HEALTH, 0]);
    game.act("right");
    expect(game.health).toBe(MAX_HEALTH - 4);
  });

  it("cures poison with Renselse", () => {
    const game = arena("priest");
    const slot = learnSkill(game, "purify");
    expect(game.selectSkill(slot)).toBe(false);
    game.poison = 5;
    expect(game.selectSkill(slot)).toBe(true);
    expect([game.poison, game.health]).toEqual([0, MAX_HEALTH]);
  });
});

describe("saved state", () => {
  const reload = (game: Game) => Game.fromState(JSON.parse(JSON.stringify(game.getState())));

  it("restores a game in progress exactly", () => {
    const game = new Game(new Dungeon(), "mage");
    game.status = "shop";
    game.gold = 200;
    game.buy("amulet");
    game.descend();
    game.skillPoints = 3;
    game.learn(CLASSES.mage.tree[1]!.nodes[0]!);
    game.learn(CLASSES.mage.tree[2]!.nodes[0]!);
    game.health = 1000;
    for (let i = 0; i < 300; i++) game.act(ALL_DIRECTIONS[Math.floor(Math.random() * 4)]!);
    game.health = 17;

    const loaded = reload(game);
    expect(loaded.getState()).toEqual(game.getState());
    expect(loaded.visible).toEqual(game.visible);
    expect(loaded.maxHealth).toBe(game.maxHealth);
    expect(loaded.dungeon).toBe(loaded.floors[1]!.dungeon);
    expect(loaded.learned).toEqual(game.learned);
    expect(loaded.skillPoints).toBe(game.skillPoints);
  });

  it("goes on in the same way as the original", () => {
    const original = new Game(dungeon, "thief", empty);
    for (const cell of path.slice(1, 40)) original.act(towards(original.hero, cell));
    const loaded = reload(original);
    for (const game of [original, loaded]) {
      for (const cell of path.slice(40)) game.act(towards(game.hero, cell));
      expect(game.status).toBe("shop");
    }
    expect(loaded.steps).toBe(original.steps);
    expect(reload(loaded).status).toBe("shop");
    expect(loaded.restart().getState().floors).toEqual(original.restart().getState().floors);
  });

  it("does not share changes with the loaded game", () => {
    const game = new Game(dungeon, "thief");
    const loaded = reload(game);
    loaded.monsters[0]!.health = 1;
    loaded.bought.sword = 5;
    expect(game.monsters[0]!.health).toBeGreaterThan(1);
    expect(game.bought.sword).toBe(0);
  });

  it("has unique node names in every tree, since they identify what is learned", () => {
    for (const { tree } of Object.values(CLASSES)) {
      const names = tree.flatMap(({ nodes }) => nodes.map(({ name }) => name));
      expect(new Set(names).size).toBe(names.length);
    }
  });
});

describe("sprites", () => {
  it.each(Object.entries(SPRITES))("%s is square and only uses palette colors", (_, lines) => {
    expect(lines).toHaveLength(SPRITE_SIZE);
    for (const line of lines) {
      expect(line).toHaveLength(SPRITE_SIZE);
      for (const pixel of line) expect(pixel === "." || pixel in PALETTE).toBe(true);
    }
  });
});
