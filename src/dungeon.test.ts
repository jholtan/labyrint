import { describe, expect, it } from "vitest";
import { ALL_DIRECTIONS, cellsIn, COLUMNS, Dungeon, DIRECTIONS, ROOM_LIMITS, ROWS } from "./dungeon";

const dungeons = Array.from({ length: 200 }, () => new Dungeon());

describe("Dungeon", () => {
  it("is 48 x 32 cells, and every cell is either reachable from the top left corner or filled in", () => {
    expect([COLUMNS, ROWS]).toEqual([48, 32]);
    for (const dungeon of dungeons.slice(0, 40)) {
      expect(dungeon.start).toEqual({ x: 0, y: 0 });
      const reached = new Set([dungeon.index(dungeon.start)]);
      const queue = [dungeon.start];
      for (const cell of queue) {
        for (const direction of ALL_DIRECTIONS) {
          const next = dungeon.move(cell, direction);
          if (!next) continue;
          expect(next.x >= 0 && next.x < COLUMNS && next.y >= 0 && next.y < ROWS).toBe(true);
          expect(dungeon.move(next, DIRECTIONS[direction].opposite)).toEqual(cell);
          if (reached.has(dungeon.index(next))) continue;
          reached.add(dungeon.index(next));
          queue.push(next);
        }
      }
      const cells = cellsIn({ x: 0, y: 0, width: COLUMNS, height: ROWS });
      for (const cell of cells) expect(dungeon.isReachable(cell)).toBe(reached.has(dungeon.index(cell)));
      for (const cell of [dungeon.goal, ...dungeon.rooms.flatMap(cellsIn)]) expect(dungeon.isReachable(cell)).toBe(true);
    }
  });

  it("removes some dead ends, but not all", () => {
    const cells = cellsIn({ x: 0, y: 0, width: COLUMNS, height: ROWS });
    for (const dungeon of dungeons) {
      expect(cells.filter((cell) => dungeon.isReachable(cell)).length).toBeLessThan(COLUMNS * ROWS);
    }
    const deadEnds = dungeons.flatMap((dungeon) =>
      cells.filter((cell) => ALL_DIRECTIONS.filter((direction) => dungeon.isOpen(cell, direction)).length === 1),
    );
    expect(deadEnds.length).toBeGreaterThan(dungeons.length * 5);
  });

  it("has 2 to 6 separate rooms of different sizes", () => {
    const counts = new Set<number>();
    for (const { rooms } of dungeons) {
      counts.add(rooms.length);
      expect(new Set(rooms.map(({ width, height }) => `${width}x${height}`)).size).toBe(rooms.length);
      const cells = rooms.flatMap(cellsIn);
      expect(new Set(cells.map(({ x, y }) => `${x},${y}`)).size).toBe(cells.length);
      expect(cells).not.toContainEqual({ x: 0, y: 0 });
    }
    const { min, max } = ROOM_LIMITS.count;
    expect([...counts].sort()).toEqual(Array.from({ length: max - min + 1 }, (_, i) => min + i));
  });

  it("has rooms that are open inside and have at least two doors", () => {
    for (const dungeon of dungeons) {
      for (const room of dungeon.rooms) {
        let doors = 0;
        for (const cell of cellsIn(room)) {
          if (cell.x < room.x + room.width - 1) expect(dungeon.isOpen(cell, "right")).toBe(true);
          if (cell.y < room.y + room.height - 1) expect(dungeon.isOpen(cell, "down")).toBe(true);
          for (const direction of ALL_DIRECTIONS) {
            const next = dungeon.move(cell, direction);
            if (next && dungeon.roomAt(next) !== room) doors++;
          }
        }
        expect(doors).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("places the goal along the bottom or right edge", () => {
    for (const { goal } of dungeons) expect(goal.x === COLUMNS - 1 || goal.y === ROWS - 1).toBe(true);
    expect(new Set(dungeons.map(({ goal }) => `${goal.x},${goal.y}`)).size).toBeGreaterThan(20);
  });

  it("sees in straight lines until a wall blocks the view", () => {
    for (const dungeon of dungeons) {
      const room = dungeon.rooms[0]!;
      const visible = dungeon.visibleFrom(room);
      expect(visible).toContainEqual({ x: room.x + room.width - 1, y: room.y });
      expect(visible).toContainEqual({ x: room.x, y: room.y + room.height - 1 });
      expect(visible).not.toContainEqual({ x: room.x + 1, y: room.y + 1 });
      for (const cell of visible) {
        if (cell.y !== room.y || cell.x <= room.x) continue;
        expect(dungeon.isOpen(cell, "left")).toBe(true);
      }
    }
  });
});
