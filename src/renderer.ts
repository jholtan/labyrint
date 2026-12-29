import { SKILLS } from "./classes";
import { ALL_DIRECTIONS, COLUMNS, ROWS, type Cell, type Direction } from "./dungeon";
import type { Game } from "./game";
import { PALETTE, SPRITE_SIZE, SPRITES, type SpriteName } from "./sprites";

const CELL_SIZE = 32;
const WALL = 8;
const PIXEL = 2;
const MARGIN = WALL / 2;
const MIN_HEIGHT = 240;
const HEIGHT_SHARE = 0.6;
const MINIMAP_SCALE = 4;
const CRACK_OPACITY = 0.5;
const STUN_COLOR = "110, 170, 255";
const SHIELD_COLOR = "166, 140, 240";

const DARKNESS = "#08060c";
const LIT = {
  corridor: ["#3b3230", "#40362f", "#372f2e"],
  room: ["#4a4558", "#514b60", "#444052"],
  speck: "#5f5248",
  wallTop: "#a9a0ba",
  wall: "#7b728f",
  wallShade: "#4a4360",
  door: "#99683c",
};
const REMEMBERED: typeof LIT = {
  corridor: ["#1a1619", "#1c1819", "#181418"],
  room: ["#211e2b", "#24212e", "#1e1b28"],
  speck: "#252024",
  wallTop: "#625b73",
  wall: "#494359",
  wallShade: "#2d283b",
  door: "#533923",
};

export function render(canvas: HTMLCanvasElement, game: Game, solution: Cell[]): void {
  const { dungeon, hero } = game;
  const boardWidth = COLUMNS * CELL_SIZE + 2 * MARGIN;
  const boardHeight = ROWS * CELL_SIZE + 2 * MARGIN;
  const width = Math.min(boardWidth, canvas.parentElement!.clientWidth);
  const height = Math.min(boardHeight, Math.max(MIN_HEIGHT, Math.floor(window.innerHeight * HEIGHT_SHARE)));
  const context = prepare(canvas, width, height);

  const camera = {
    x: follow(hero.x, width, boardWidth),
    y: follow(hero.y, height, boardHeight),
  };
  context.translate(MARGIN - camera.x, MARGIN - camera.y);

  const inView = ({ x, y }: Cell) =>
    (x + 2) * CELL_SIZE > camera.x &&
    (x - 1) * CELL_SIZE < camera.x + width &&
    (y + 2) * CELL_SIZE > camera.y &&
    (y - 1) * CELL_SIZE < camera.y + height;

  // Lit cells are drawn last so that walls shared with remembered cells stay lit.
  const cells = [...game.seen.values()].filter(inView);
  const remembered = cells.filter((cell) => !game.isVisible(cell));
  const lit = cells.filter((cell) => game.isVisible(cell));
  for (const cell of remembered) drawFloor(context, game, cell, REMEMBERED);
  for (const cell of lit) drawFloor(context, game, cell, LIT);
  for (const cell of remembered) drawWalls(context, game, cell, REMEMBERED);
  for (const cell of lit) drawWalls(context, game, cell, LIT);

  drawTorchlight(context, hero, cells);

  if (solution.length > 0) {
    context.beginPath();
    solution.forEach(({ x, y }) => context.lineTo((x + 0.5) * CELL_SIZE, (y + 0.5) * CELL_SIZE));
    context.setLineDash([4, 8]);
    context.strokeStyle = PALETTE.y!;
    context.lineWidth = 4;
    context.stroke();
  }

  drawGlow(context, dungeon.goal, "234, 180, 46");
  drawSprite(context, "stairs", dungeon.goal);
  for (const { kind, cell, sprung } of game.traps) {
    if (!game.seen.has(dungeon.index(cell))) continue;
    context.globalAlpha = (game.isVisible(cell) ? 1 : 0.45) * (sprung ? 1 : CRACK_OPACITY);
    drawSprite(context, sprung ? kind : "crack", cell);
  }
  for (const { kind, cell } of game.items) {
    if (!game.seen.has(dungeon.index(cell))) continue;
    context.globalAlpha = game.isVisible(cell) ? 1 : 0.45;
    drawSprite(context, kind, cell);
  }
  context.globalAlpha = 1;
  for (const { kind, cell, health, maxHealth, stunned } of game.monsters) {
    if (!game.isVisible(cell)) continue;
    if (stunned > 0) drawGlow(context, cell, STUN_COLOR);
    drawSprite(context, kind, cell);
    const share = health / maxHealth;
    if (share < 1) drawHealthBar(context, cell, share);
  }
  if (game.shield.amount > 0) drawGlow(context, hero, SHIELD_COLOR);
  drawSprite(context, game.heroClass, hero);
  if (game.effect) {
    for (const cell of game.effect.cells) drawGlow(context, cell, SKILLS[game.effect.skill].glow);
  }
}

export function renderIcon(canvas: HTMLCanvasElement, name: SpriteName, scale: number): void {
  const size = SPRITE_SIZE * scale;
  const context = prepare(canvas, size, size);
  context.clearRect(0, 0, size, size);
  paintSprite(context, name, 0, 0, scale);
}

export function renderMinimap(canvas: HTMLCanvasElement, game: Game): void {
  const context = prepare(canvas, COLUMNS * MINIMAP_SCALE, ROWS * MINIMAP_SCALE);
  const dot = ({ x, y }: Cell, color: string) => {
    context.fillStyle = color;
    context.fillRect(x * MINIMAP_SCALE, y * MINIMAP_SCALE, MINIMAP_SCALE, MINIMAP_SCALE);
  };
  for (const cell of game.seen.values()) dot(cell, game.isVisible(cell) ? "#a9a0ba" : "#4a4360");
  dot(game.dungeon.goal, PALETTE.y!);
  dot(game.hero, PALETTE.R!);
}

function prepare(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const context = canvas.getContext("2d")!;
  context.scale(ratio, ratio);
  context.fillStyle = DARKNESS;
  context.fillRect(0, 0, width, height);
  return context;
}

/** Camera offset that centres the hero without showing anything outside the board. */
function follow(position: number, viewSize: number, boardSize: number): number {
  const centred = MARGIN + (position + 0.5) * CELL_SIZE - viewSize / 2;
  return Math.round(Math.max(0, Math.min(boardSize - viewSize, centred)));
}

function drawFloor(context: CanvasRenderingContext2D, game: Game, cell: Cell, colors: typeof LIT): void {
  const left = cell.x * CELL_SIZE;
  const top = cell.y * CELL_SIZE;
  const noise = (cell.x * 73 + cell.y * 151 + cell.x * cell.y * 31) % 97;
  const inRoom = game.dungeon.roomAt(cell) !== undefined;
  const shades = inRoom ? colors.room : colors.corridor;
  context.fillStyle = shades[noise % shades.length]!;
  context.fillRect(left, top, CELL_SIZE, CELL_SIZE);

  if (inRoom) {
    context.fillStyle = colors.wallShade;
    context.fillRect(left, top, CELL_SIZE, PIXEL);
    context.fillRect(left, top, PIXEL, CELL_SIZE);
  } else {
    context.fillStyle = colors.speck;
    for (let i = 1; i <= 3; i++) {
      context.fillRect(left + 6 + ((noise * i * 6) % 20), top + 6 + ((noise * i * 10) % 20), PIXEL, PIXEL);
    }
  }
}

function drawWalls(context: CanvasRenderingContext2D, game: Game, cell: Cell, colors: typeof LIT): void {
  const { dungeon } = game;
  for (const direction of ALL_DIRECTIONS) {
    const next = dungeon.move(cell, direction);
    if (!next) drawWall(context, cell, direction, colors);
    else if (dungeon.roomAt(cell) !== dungeon.roomAt(next)) drawDoorway(context, cell, direction, colors);
  }
}

function wallOrigin({ x, y }: Cell, direction: Direction): { left: number; top: number; horizontal: boolean } {
  return {
    left: (direction === "right" ? x + 1 : x) * CELL_SIZE - WALL / 2,
    top: (direction === "down" ? y + 1 : y) * CELL_SIZE - WALL / 2,
    horizontal: direction === "up" || direction === "down",
  };
}

function drawWall(context: CanvasRenderingContext2D, cell: Cell, direction: Direction, colors: typeof LIT): void {
  const { left, top, horizontal } = wallOrigin(cell, direction);
  const length = CELL_SIZE + WALL;
  context.fillStyle = colors.wall;
  context.fillRect(left, top, horizontal ? length : WALL, horizontal ? WALL : length);
  context.fillStyle = colors.wallTop;
  context.fillRect(left, top, horizontal ? length : PIXEL, horizontal ? PIXEL : length);
  context.fillStyle = colors.wallShade;
  if (horizontal) context.fillRect(left, top + WALL - PIXEL, length, PIXEL);
  else context.fillRect(left + WALL - PIXEL, top, PIXEL, length);
  for (let offset = WALL; offset < length; offset += WALL) {
    if (horizontal) context.fillRect(left + offset, top + PIXEL, PIXEL, WALL - PIXEL);
    else context.fillRect(left + PIXEL, top + offset, WALL - PIXEL, PIXEL);
  }
}

function drawDoorway(context: CanvasRenderingContext2D, cell: Cell, direction: Direction, colors: typeof LIT): void {
  const { left, top, horizontal } = wallOrigin(cell, direction);
  context.fillStyle = colors.door;
  for (const offset of [WALL - PIXEL, CELL_SIZE - PIXEL]) {
    context.fillRect(left + (horizontal ? offset : 0), top + (horizontal ? 0 : offset), horizontal ? 4 : WALL, horizontal ? WALL : 4);
  }
}

function drawTorchlight(context: CanvasRenderingContext2D, hero: Cell, cells: Cell[]): void {
  const x = (hero.x + 0.5) * CELL_SIZE;
  const y = (hero.y + 0.5) * CELL_SIZE;
  const light = context.createRadialGradient(x, y, 0, x, y, CELL_SIZE * 12);
  light.addColorStop(0, "rgba(255, 170, 70, 0.28)");
  light.addColorStop(0.35, "rgba(255, 140, 50, 0.08)");
  light.addColorStop(1, "rgba(8, 6, 12, 0.3)");
  context.beginPath();
  for (const cell of cells) {
    context.rect(cell.x * CELL_SIZE - MARGIN, cell.y * CELL_SIZE - MARGIN, CELL_SIZE + WALL, CELL_SIZE + WALL);
  }
  context.fillStyle = light;
  context.fill();
}

function drawGlow(context: CanvasRenderingContext2D, cell: Cell, rgb: string): void {
  const x = (cell.x + 0.5) * CELL_SIZE;
  const y = (cell.y + 0.5) * CELL_SIZE;
  const glow = context.createRadialGradient(x, y, 0, x, y, CELL_SIZE * 1.5);
  glow.addColorStop(0, `rgba(${rgb}, 0.5)`);
  glow.addColorStop(1, `rgba(${rgb}, 0)`);
  context.fillStyle = glow;
  context.fillRect(x - CELL_SIZE * 1.5, y - CELL_SIZE * 1.5, CELL_SIZE * 3, CELL_SIZE * 3);
}

function drawSprite(context: CanvasRenderingContext2D, name: SpriteName, cell: Cell): void {
  const inset = (CELL_SIZE - SPRITE_SIZE * PIXEL) / 2;
  paintSprite(context, name, cell.x * CELL_SIZE + inset, cell.y * CELL_SIZE + inset, PIXEL);
}

function paintSprite(
  context: CanvasRenderingContext2D,
  name: SpriteName,
  left: number,
  top: number,
  scale: number,
): void {
  SPRITES[name].forEach((line, row) => {
    [...line].forEach((pixel, column) => {
      const color = PALETTE[pixel];
      if (!color) return;
      context.fillStyle = color;
      context.fillRect(left + column * scale, top + row * scale, scale, scale);
    });
  });
}

function drawHealthBar(context: CanvasRenderingContext2D, cell: Cell, share: number): void {
  const left = cell.x * CELL_SIZE + 4;
  const top = cell.y * CELL_SIZE;
  const width = CELL_SIZE - 8;
  context.fillStyle = PALETTE.k!;
  context.fillRect(left, top, width, 4);
  context.fillStyle = PALETTE.R!;
  context.fillRect(left, top, Math.ceil(width * share), 4);
}
