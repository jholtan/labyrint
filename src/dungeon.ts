export const COLUMNS = 48;
export const ROWS = 32;

export const ROOM_LIMITS = {
  count: { min: 3, max: 6 },
  width: { min: 3, max: 9 },
  height: { min: 3, max: 7 },
} as const;

/** How far the hero can see, in cells. */
export const SIGHT_RADIUS = 5;

const MIN_DOORS = 2;
/** Chance that a side branch leading to a dead end is filled in. */
const DEAD_END_REMOVAL = 0.75;
/** Walls opened between corridors, so there is more than one way through. */
const OPENINGS = 8;
/** An opening must save at least this many steps between its two sides, or it would not be a real choice. */
const MIN_DETOUR = 20;

export interface Cell {
  x: number;
  y: number;
}

export interface Room extends Cell {
  width: number;
  height: number;
}

export type Direction = "up" | "right" | "down" | "left";

export const DIRECTIONS: Record<Direction, { dx: number; dy: number; opposite: Direction }> = {
  up: { dx: 0, dy: -1, opposite: "down" },
  right: { dx: 1, dy: 0, opposite: "left" },
  down: { dx: 0, dy: 1, opposite: "up" },
  left: { dx: -1, dy: 0, opposite: "right" },
};

export const ALL_DIRECTIONS = Object.keys(DIRECTIONS) as Direction[];

export type Random = () => number;

export function randomInt(random: Random, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

export function pick<T>(random: Random, options: readonly T[]): T {
  return options[Math.floor(random() * options.length)]!;
}

export function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

/** A dungeon as plain data. */
export interface DungeonState {
  goal: Cell;
  rooms: Room[];
  /** One hexadecimal digit per cell, with a bit for each open direction in ALL_DIRECTIONS. */
  openings: string;
}

export class Dungeon {
  readonly columns = COLUMNS;
  readonly rows = ROWS;
  readonly start: Cell = { x: 0, y: 0 };
  readonly goal: Cell;
  readonly rooms: Room[];
  private readonly openings: Set<Direction>[];

  /** Builds a random dungeon, or restores one from its state. */
  constructor(source: Random | DungeonState = Math.random) {
    if (typeof source === "object") {
      this.goal = source.goal;
      this.rooms = source.rooms;
      this.openings = [...source.openings].map((digit) => {
        const bits = parseInt(digit, 16);
        return new Set(ALL_DIRECTIONS.filter((_, i) => bits & (1 << i)));
      });
      if (this.openings.length !== COLUMNS * ROWS) throw new Error("The dungeon has the wrong size");
      return;
    }

    const random = source;
    this.openings = Array.from({ length: COLUMNS * ROWS }, () => new Set<Direction>());
    this.rooms = this.placeRooms(random);
    this.carve(random);
    this.addDoors(random);
    this.goal = this.pickGoal(random);
    this.removeDeadEnds(random);
    this.addOpenings(random);
  }

  getState(): DungeonState {
    const openings = this.openings.map((open) =>
      ALL_DIRECTIONS.reduce((bits, direction, i) => (open.has(direction) ? bits | (1 << i) : bits), 0).toString(16),
    );
    return { goal: this.goal, rooms: this.rooms, openings: openings.join("") };
  }

  /** Returns the neighbouring cell, or undefined if a wall is in the way. */
  move(from: Cell, direction: Direction): Cell | undefined {
    return this.isOpen(from, direction) ? step(from, direction) : undefined;
  }

  isOpen(cell: Cell, direction: Direction): boolean {
    return this.openingsAt(cell).has(direction);
  }

  /** Cells that were filled in have no openings and cannot be reached. */
  isReachable(cell: Cell): boolean {
    return this.openingsAt(cell).size > 0;
  }

  roomAt(cell: Cell): Room | undefined {
    return this.rooms.find(
      ({ x, y, width, height }) => cell.x >= x && cell.x < x + width && cell.y >= y && cell.y < y + height,
    );
  }

  index({ x, y }: Cell): number {
    return y * COLUMNS + x;
  }

  /** Every cell within SIGHT_RADIUS that is not hidden behind a wall, starting with the cell itself. */
  visibleFrom(from: Cell): Cell[] {
    const size = 2 * SIGHT_RADIUS + 1;
    const nearby = cellsIn({ x: from.x - SIGHT_RADIUS, y: from.y - SIGHT_RADIUS, width: size, height: size });
    const visible = nearby.filter(
      (cell) =>
        !sameCell(cell, from) &&
        this.contains(cell) &&
        (cell.x - from.x) ** 2 + (cell.y - from.y) ** 2 <= SIGHT_RADIUS ** 2 &&
        this.hasLineOfSight(from, cell),
    );
    return [from, ...visible];
  }

  // Follows the line between the two cell centres and checks every wall it crosses. A line that
  // goes exactly through a corner gets past if it is open around either side of the corner.
  private hasLineOfSight(from: Cell, to: Cell): boolean {
    const width = Math.abs(to.x - from.x);
    const height = Math.abs(to.y - from.y);
    const horizontal = to.x > from.x ? "right" : "left";
    const vertical = to.y > from.y ? "down" : "up";
    const isOpenVia = (cell: Cell, first: Direction, second: Direction) => {
      const corner = this.move(cell, first);
      return corner !== undefined && this.isOpen(corner, second);
    };

    let cell = from;
    let x = 0;
    let y = 0;
    while (x < width || y < height) {
      // Negative when the line reaches the next vertical wall first, and zero at a corner.
      const order = (1 + 2 * x) * height - (1 + 2 * y) * width;
      if (order === 0) {
        if (!isOpenVia(cell, horizontal, vertical) && !isOpenVia(cell, vertical, horizontal)) return false;
        cell = step(step(cell, horizontal), vertical);
        x++;
        y++;
      } else {
        const direction = order < 0 ? horizontal : vertical;
        if (!this.isOpen(cell, direction)) return false;
        cell = step(cell, direction);
        if (order < 0) x++;
        else y++;
      }
    }
    return true;
  }

  /** Walking distance to every cell at most `limit` steps away, by index. */
  distancesFrom(from: Cell, limit: number): Map<number, number> {
    const distances = new Map([[this.index(from), 0]]);
    const queue = [from];
    for (const cell of queue) {
      const distance = distances.get(this.index(cell))! + 1;
      if (distance > limit) break;
      for (const direction of this.openingsAt(cell)) {
        const next = step(cell, direction);
        if (distances.has(this.index(next))) continue;
        distances.set(this.index(next), distance);
        queue.push(next);
      }
    }
    return distances;
  }

  /** Shortest path between two cells, including both ends. */
  findPath(from: Cell, to: Cell): Cell[] {
    const previous = new Map<number, Cell | undefined>([[this.index(from), undefined]]);
    const queue = [from];
    for (const cell of queue) {
      if (sameCell(cell, to)) break;
      for (const direction of this.openingsAt(cell)) {
        const next = step(cell, direction);
        if (previous.has(this.index(next))) continue;
        previous.set(this.index(next), cell);
        queue.push(next);
      }
    }

    const path: Cell[] = [];
    for (let cell: Cell | undefined = to; cell; cell = previous.get(this.index(cell))) {
      path.unshift(cell);
    }
    return path;
  }

  // Rooms never touch each other or the start cell's corner, and no two have the same dimensions.
  private placeRooms(random: Random): Room[] {
    const { count, width, height } = ROOM_LIMITS;
    const target = randomInt(random, count.min, count.max);
    const rooms: Room[] = [];
    while (rooms.length < target) {
      const size = {
        width: randomInt(random, width.min, width.max),
        height: randomInt(random, height.min, height.max),
      };
      const room = {
        ...size,
        x: randomInt(random, 0, COLUMNS - size.width),
        y: randomInt(random, 0, ROWS - size.height),
      };
      const coversStart = room.x === 0 && room.y === 0;
      const conflicts = rooms.some(
        (other) =>
          (other.width === room.width && other.height === room.height) ||
          (room.x <= other.x + other.width &&
            other.x <= room.x + room.width &&
            room.y <= other.y + other.height &&
            other.y <= room.y + room.height),
      );
      if (!coversStart && !conflicts) rooms.push(room);
    }
    return rooms;
  }

  // Depth-first search with backtracking, where each room is entered as one big open cell.
  private carve(random: Random): void {
    const visited = new Set([this.index(this.start)]);
    const stack = [this.start];
    while (stack.length > 0) {
      const cell = stack[stack.length - 1]!;
      const options = ALL_DIRECTIONS.filter((direction) => {
        const next = step(cell, direction);
        return this.contains(next) && !visited.has(this.index(next));
      });
      if (options.length === 0) {
        stack.pop();
        continue;
      }
      const direction = pick(random, options);
      const next = step(cell, direction);
      this.open(cell, direction);

      const room = this.roomAt(next);
      const entered = room ? cellsIn(room) : [next];
      if (room) {
        for (const inside of entered) {
          if (inside.x < room.x + room.width - 1) this.open(inside, "right");
          if (inside.y < room.y + room.height - 1) this.open(inside, "down");
        }
        shuffle(random, entered);
      }
      for (const inside of entered) visited.add(this.index(inside));
      stack.push(...entered);
    }
  }

  // Extra doors create loops, so rooms are not dead ends and monsters can be avoided.
  private addDoors(random: Random): void {
    for (const room of this.rooms) {
      const sides = this.sidesOf(room);
      const closed = sides.filter(({ cell, direction }) => !this.isOpen(cell, direction));
      shuffle(random, closed);
      const missing = MIN_DOORS - (sides.length - closed.length);
      for (const { cell, direction } of closed.slice(0, Math.max(0, missing))) this.open(cell, direction);
    }
  }

  private sidesOf(room: Room): { cell: Cell; direction: Direction }[] {
    return cellsIn(room).flatMap((cell) =>
      ALL_DIRECTIONS.filter((direction) => {
        const next = step(cell, direction);
        return this.contains(next) && this.roomAt(next) !== room;
      }).map((direction) => ({ cell, direction })),
    );
  }

  // Fills in branches from the dead end back to the nearest junction. The start, the goal and all
  // rooms are kept, and so are branches that a room needs to have enough doors.
  private removeDeadEnds(random: Random): void {
    const isPassage = (cell: Cell, openings: number) =>
      this.openingsAt(cell).size === openings &&
      !this.roomAt(cell) &&
      !sameCell(cell, this.start) &&
      !sameCell(cell, this.goal);

    const board = { x: 0, y: 0, width: COLUMNS, height: ROWS };
    for (const end of cellsIn(board).filter((cell) => isPassage(cell, 1))) {
      const branch = [end];
      let [direction] = this.openingsAt(end);
      let next = step(end, direction!);
      while (isPassage(next, 2)) {
        branch.push(next);
        const back = DIRECTIONS[direction!].opposite;
        direction = [...this.openingsAt(next)].find((option) => option !== back);
        next = step(next, direction!);
      }

      const room = this.roomAt(next);
      const doors = room && this.sidesOf(room).filter((side) => this.isOpen(side.cell, side.direction)).length;
      if (doors !== undefined && doors <= MIN_DOORS) continue;
      if (random() >= DEAD_END_REMOVAL) continue;
      for (const cell of branch) this.close(cell);
    }
  }

  private addOpenings(random: Random): void {
    const isCorridor = (cell: Cell) => this.contains(cell) && this.isReachable(cell) && !this.roomAt(cell);
    const walls = cellsIn({ x: 0, y: 0, width: COLUMNS, height: ROWS })
      .filter(isCorridor)
      .flatMap((cell) => (["right", "down"] as const).map((direction) => ({ cell, direction })))
      .filter(({ cell, direction }) => !this.isOpen(cell, direction) && isCorridor(step(cell, direction)));
    shuffle(random, walls);

    let remaining = OPENINGS;
    for (const { cell, direction } of walls) {
      if (remaining === 0) break;
      const detour = this.findPath(cell, step(cell, direction)).length - 1;
      if (detour < MIN_DETOUR) continue;
      this.open(cell, direction);
      remaining--;
    }
  }

  // Numbers the edge cells along the bottom row, then up the right column, counting the corner once.
  private pickGoal(random: Random): Cell {
    const choice = randomInt(random, 0, COLUMNS + ROWS - 2);
    return choice < COLUMNS ? { x: choice, y: ROWS - 1 } : { x: COLUMNS - 1, y: choice - COLUMNS };
  }

  private open(cell: Cell, direction: Direction): void {
    this.openingsAt(cell).add(direction);
    this.openingsAt(step(cell, direction)).add(DIRECTIONS[direction].opposite);
  }

  private close(cell: Cell): void {
    for (const direction of this.openingsAt(cell)) {
      this.openingsAt(step(cell, direction)).delete(DIRECTIONS[direction].opposite);
    }
    this.openingsAt(cell).clear();
  }

  private contains({ x, y }: Cell): boolean {
    return x >= 0 && x < COLUMNS && y >= 0 && y < ROWS;
  }

  private openingsAt(cell: Cell): Set<Direction> {
    return this.openings[this.index(cell)]!;
  }
}

export function cellsIn({ x, y, width, height }: Room): Cell[] {
  return Array.from({ length: width * height }, (_, i) => ({
    x: x + (i % width),
    y: y + Math.floor(i / width),
  }));
}

function step({ x, y }: Cell, direction: Direction): Cell {
  const { dx, dy } = DIRECTIONS[direction];
  return { x: x + dx, y: y + dy };
}

function shuffle<T>(random: Random, items: T[]): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(random, 0, i);
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
}
