import "./style.css";
import { CLASSES, SKILLS, SKILL_SLOTS, type HeroClass } from "./classes";
import { Dungeon, type Cell, type Direction } from "./dungeon";
import { FLOORS, Game, WARES, type WareKind } from "./game";
import { MusicPlayer } from "./music";
import { loadGame, saveGame } from "./save";
import { render, renderIcon, renderMinimap } from "./renderer";

const SWIPE_DISTANCE = 24;
const LOG_LINES = 6;
const EFFECT_DURATION = 200;

const KEYS: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowRight: "right",
  ArrowDown: "down",
  ArrowLeft: "left",
  KeyW: "up",
  KeyD: "right",
  KeyS: "down",
  KeyA: "left",
};

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const solutionButton = element<HTMLButtonElement>("solution");
const canvas = element<HTMLCanvasElement>("board");
const minimap = element<HTMLCanvasElement>("minimap");
const healthBar = element<HTMLProgressElement>("health");
const healthText = element("health-text");
const poisonOutput = element("poison");
const shieldOutput = element("shield");
const floorOutput = element("floor");
const levelOutput = element("level");
const xpOutput = element("xp");
const classOutput = element("class");
const attackOutput = element("attack");
const goldOutput = element("gold");
const stepsOutput = element("steps");
const timeOutput = element("time");
const message = element("message");
const log = element("log");
const skillBar = element("skills");
const classDialog = element<HTMLDialogElement>("class-dialog");
const classList = element("classes");
const treeButton = element<HTMLButtonElement>("tree-button");
const treeDialog = element<HTMLDialogElement>("tree-dialog");
const treePoints = element("tree-points");
const tree = element("tree");
const shopDialog = element<HTMLDialogElement>("shop-dialog");
const shopGold = element("shop-gold");
const wares = element("wares");
const shopLeave = element("shop-leave");
const confirmDialog = element<HTMLDialogElement>("confirm-dialog");
const saveStatus = element("save-status");
const musicTitle = element("music-title");
const musicPlay = element("music-play");
const musicMute = element("music-mute");
const musicVolume = element<HTMLInputElement>("music-volume");
const creditsDialog = element<HTMLDialogElement>("credits-dialog");

let game: Game;
let startedAt: number | undefined;
/** Playing time in milliseconds from before the saved game was loaded. */
let earlierTime = 0;
let shopOpenedAt = 0;
let showSolution: boolean;
let effectTimer: number | undefined;
let classChosen = false;
let confirmed: (() => void) | undefined;

function start(next: Game, elapsed = 0): void {
  game = next;
  startedAt = undefined;
  earlierTime = elapsed;
  showSolution = false;
  updateTime();
  update();
  canvas.focus({ preventScroll: true });
}

function act(direction: Direction): void {
  afterInput(game.act(direction));
}

function selectSkill(slot: number): void {
  afterInput(game.selectSkill(slot));
}

function playingTime(): number {
  if (startedAt === undefined) return earlierTime;
  return (shopDialog.open ? shopOpenedAt : performance.now()) - startedAt;
}

function save(): void {
  saveStatus.textContent = saveGame(game, playingTime())
    ? "Spillet lagres automatisk."
    : "Nettleseren lar ikke spillet lagres.";
}

function confirmAction(title: string, text: string, action: () => void): void {
  element("confirm-title").textContent = title;
  element("confirm-text").textContent = text;
  confirmed = action;
  confirmDialog.showModal();
}

function afterInput(turnSpent: boolean): void {
  if (turnSpent) {
    startedAt ??= performance.now() - earlierTime;
    if (game.status !== "playing") updateTime();
    save();
  }
  // Browsers only allow music after some input, which has not happened yet when a saved game is loaded.
  music.start();
  update();
  clearTimeout(effectTimer);
  if (game.effect) {
    effectTimer = window.setTimeout(() => {
      game.effect = undefined;
      draw();
    }, EFFECT_DURATION);
  }
  if (game.status === "shop") openShop();
}

function openShop(): void {
  shopOpenedAt = performance.now();
  element("shop-title").textContent = `Etasje ${game.floor} av ${FLOORS} er fullført`;
  shopLeave.textContent = `Gå ned til etasje ${game.floor + 1}`;
  updateShop();
  shopDialog.showModal();
  shopLeave.focus();
}

function updateShop(): void {
  shopGold.textContent = `Gull: ${game.gold} · Liv: ${game.health}/${game.maxHealth}`;
  wares.replaceChildren(
    ...(Object.keys(WARES) as WareKind[]).map((kind) => {
      const { name, description } = WARES[kind];
      const button = create("button", "ware");
      button.type = "button";
      button.disabled = !game.canBuy(kind);
      const icon = create("canvas");
      renderIcon(icon, kind, 3);
      const owned = WARES[kind].bonus && game.bought[kind] > 0 ? ` (har ${game.bought[kind]})` : "";
      button.append(
        icon,
        create("strong", "", name + owned),
        create("small", "", description),
        create("span", "price", `${game.priceOf(kind)} gull`),
      );
      button.addEventListener("click", () => {
        game.buy(kind);
        save();
        update();
        updateShop();
        const again = wares.children[Object.keys(WARES).indexOf(kind)] as HTMLButtonElement;
        (again.disabled ? shopLeave : again).focus();
      });
      return button;
    }),
  );
}

// However the shop is closed, the only way on is down. Time spent shopping does not count.
function leaveShop(): void {
  if (startedAt !== undefined) startedAt += performance.now() - shopOpenedAt;
  game.descend();
  save();
  update();
  canvas.focus({ preventScroll: true });
}

function chooseClass(heroClass: HeroClass): void {
  classDialog.close();
  start(new Game(new Dungeon(), heroClass));
  save();
  music.start();
}

function update(): void {
  healthBar.max = game.maxHealth;
  healthBar.value = game.health;
  healthText.textContent = `${game.health}/${game.maxHealth}`;
  healthBar.classList.toggle("poisoned", game.poison > 0);
  poisonOutput.textContent = game.poison > 0 ? `Gift: ${game.poison}` : "";
  shieldOutput.textContent = game.shield.amount > 0 ? `Skjold: ${game.shield.amount}` : "";
  floorOutput.textContent = `${game.floor}/${FLOORS}`;
  levelOutput.textContent = String(game.level);
  xpOutput.textContent = `${game.xp}/${game.xpToNextLevel}`;
  treeButton.textContent = game.skillPoints > 0 ? `Ferdighetstre (${game.skillPoints})` : "Ferdighetstre";
  const canLearn = CLASSES[game.heroClass].tree.some(({ nodes }) => nodes.some((node) => game.canLearn(node)));
  treeButton.classList.toggle("attention", canLearn);
  classOutput.textContent = CLASSES[game.heroClass].name;
  attackOutput.textContent = `${game.damage.min}–${game.damage.max}`;
  goldOutput.textContent = String(game.gold);
  stepsOutput.textContent = String(game.steps);
  solutionButton.textContent = showSolution ? "Skjul løsning" : "Vis løsning";
  solutionButton.setAttribute("aria-pressed", String(showSolution));
  message.dataset.status = game.status;
  message.textContent = endMessage();
  log.replaceChildren(
    ...game.log.slice(-LOG_LINES).map((line) => {
      const item = document.createElement("li");
      item.textContent = line;
      return item;
    }),
  );
  updateSkills();
  draw();
}

function updateSkills(): void {
  skillButtons.forEach(({ button, icon, name, cooldown }, slot) => {
    const skill = game.skills[slot];
    button.disabled = !skill;
    button.classList.toggle("waiting", !!skill && skill.cooldown > 0);
    button.setAttribute("aria-pressed", String(!!skill && skill === game.armed));
    name.textContent = skill ? SKILLS[skill.kind].name : "Tom";
    button.title = skill ? SKILLS[skill.kind].description : "Ledig plass";
    cooldown.textContent = skill && skill.cooldown > 0 ? String(skill.cooldown) : "";
    icon.hidden = !skill;
    if (skill) renderIcon(icon, skill.kind, 2);
  });
}

function updateTree(): void {
  const { name, tree: branches } = CLASSES[game.heroClass];
  element("tree-title").textContent = `Ferdighetstre: ${name}`;
  treePoints.textContent = `Ledige ferdighetspoeng: ${game.skillPoints}`;
  tree.replaceChildren(
    ...branches.map((branch) => {
      const column = create("section", "branch");
      column.append(create("h3", "", branch.name));
      for (const node of branch.nodes) {
        const learned = game.learned.has(node);
        const button = create("button", learned ? "node learned" : "node");
        button.type = "button";
        button.disabled = !game.canLearn(node);
        if (node.skill) {
          const icon = create("canvas");
          renderIcon(icon, node.skill, 2);
          button.append(icon);
        }
        button.append(create("strong", "", learned ? `✓ ${node.name}` : node.name), create("small", "", node.description));
        button.addEventListener("click", () => {
          game.learn(node);
          save();
          update();
          updateTree();
          (tree.querySelector<HTMLElement>("button:enabled") ?? element("tree-close")).focus();
        });
        column.append(button);
      }
      return column;
    }),
  );
}

function openTree(): void {
  updateTree();
  treeDialog.showModal();
}

function endMessage(): string {
  if (game.status === "dead") return `Du døde i etasje ${game.floor} av ${FLOORS}. Prøv igjen!`;
  if (game.status !== "won") return "";
  const shortest = game.floors.reduce(
    (sum, { dungeon }) => sum + dungeon.findPath(dungeon.start, dungeon.goal).length - 1,
    0,
  );
  return `Du kom gjennom alle ${FLOORS} etasjene på ${game.steps} steg! Korteste vei er ${shortest} steg.`;
}

function draw(): void {
  render(canvas, game, showSolution ? game.dungeon.findPath(game.hero, game.dungeon.goal) : []);
  renderMinimap(minimap, game);
}

function updateTime(): void {
  const seconds = Math.floor(playingTime() / 1000);
  timeOutput.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const create = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
};

const skillButtons = Array.from({ length: SKILL_SLOTS }, (_, slot) => {
  const button = create("button", "skill");
  button.type = "button";
  const icon = create("canvas");
  const name = create("span", "skill-name");
  const cooldown = create("span", "cooldown");
  button.append(create("kbd", "", String(slot + 1)), icon, name, cooldown);
  button.addEventListener("click", () => {
    selectSkill(slot);
    canvas.focus({ preventScroll: true });
  });
  skillBar.append(button);
  return { button, icon, name, cooldown };
});

const heroClasses = Object.keys(CLASSES) as HeroClass[];
heroClasses.forEach((heroClass, index) => {
  const { name, deals, takes, damage, skill } = CLASSES[heroClass];
  const button = create("button", "class-card");
  button.type = "button";
  const icon = create("canvas");
  renderIcon(icon, heroClass, 5);
  button.append(
    icon,
    create("strong", "", `${index + 1}. ${name}`),
    create("span", "", `Gjør ${deals} skade (${damage.min}–${damage.max})`),
    create("span", "", `Tar ${takes} skade`),
    create("span", "class-skill", SKILLS[skill].name),
    create("small", "", SKILLS[skill].description),
  );
  button.addEventListener("click", () => chooseClass(heroClass));
  classList.append(button);
});

// Before the first choice there is no adventure to go back to.
classDialog.addEventListener("cancel", (event) => {
  if (!classChosen) event.preventDefault();
});
classDialog.addEventListener("close", () => (classChosen = true));

const music = new MusicPlayer(updateMusic);
updateMusic();

function updateMusic(): void {
  musicTitle.textContent = `♪ ${music.title}`;
  musicTitle.title = music.title;
  musicPlay.textContent = music.playing ? "Pause" : "Spill";
  musicMute.textContent = music.muted ? "Lyd på" : "Demp";
  musicVolume.value = String(Math.round(music.volume * 100));
}

musicPlay.addEventListener("click", () => music.togglePlay());
element("music-next").addEventListener("click", () => music.next());
musicMute.addEventListener("click", () => music.toggleMute());
musicVolume.addEventListener("input", () => music.setVolume(musicVolume.valueAsNumber / 100));
// Gives the arrow keys back to the hero after dragging the slider.
musicVolume.addEventListener("pointerup", () => canvas.focus({ preventScroll: true }));

element("credits-button").addEventListener("click", () => creditsDialog.showModal());
element("credits-close").addEventListener("click", () => creditsDialog.close());
creditsDialog.addEventListener("close", () => canvas.focus({ preventScroll: true }));

shopDialog.addEventListener("cancel", (event) => event.preventDefault());
shopDialog.addEventListener("close", leaveShop);
shopLeave.addEventListener("click", () => shopDialog.close());

treeButton.addEventListener("click", openTree);
element("tree-close").addEventListener("click", () => treeDialog.close());
treeDialog.addEventListener("close", () => canvas.focus({ preventScroll: true }));

confirmDialog.addEventListener("close", () => canvas.focus({ preventScroll: true }));
element("confirm-no").addEventListener("click", () => confirmDialog.close());
element("confirm-yes").addEventListener("click", () => {
  confirmDialog.close();
  confirmed?.();
});

const lossWarning = () => (game.isOver ? "" : " Du mister fremgangen i spillet du holder på med.");
element("new").addEventListener("click", () =>
  confirmAction("Nytt eventyr?", `Du velger klasse på nytt og får nye labyrinter.${lossWarning()}`, () =>
    classDialog.showModal(),
  ),
);
element("restart").addEventListener("click", () =>
  confirmAction(
    "Start på nytt?",
    `Du begynner på nytt i etasje 1 med samme klasse og de samme labyrintene.${lossWarning()}`,
    () => {
      start(game.restart());
      save();
    },
  ),
);
solutionButton.addEventListener("click", () => {
  showSolution = !showSolution;
  update();
});

window.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const digit = Number(/^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]);
  if (classDialog.open) {
    const heroClass = heroClasses[digit - 1];
    if (heroClass) chooseClass(heroClass);
    return;
  }
  if (creditsDialog.open || shopDialog.open || confirmDialog.open) return;
  if (event.code === "KeyT" && !event.repeat) {
    if (treeDialog.open) treeDialog.close();
    else openTree();
    return;
  }
  if (treeDialog.open) return;
  if (event.code === "KeyM") {
    if (!event.repeat) music.toggleMute();
    return;
  }
  if (event.target === musicVolume && event.code.startsWith("Arrow")) return;
  if (digit <= SKILL_SLOTS) {
    if (!event.repeat) selectSkill(digit - 1);
    return;
  }
  if (event.code === "Escape" && game.armed) {
    game.armed = undefined;
    update();
    return;
  }
  const direction = KEYS[event.code];
  if (!direction) return;
  event.preventDefault();
  act(direction);
});

let swipeFrom: Cell | undefined;
canvas.addEventListener("pointerdown", (event) => {
  swipeFrom = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener("pointermove", (event) => {
  if (!swipeFrom) return;
  const dx = event.clientX - swipeFrom.x;
  const dy = event.clientY - swipeFrom.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_DISTANCE) return;
  swipeFrom = { x: event.clientX, y: event.clientY };
  if (Math.abs(dx) > Math.abs(dy)) act(dx > 0 ? "right" : "left");
  else act(dy > 0 ? "down" : "up");
});
for (const type of ["pointerup", "pointercancel"] as const) {
  canvas.addEventListener(type, () => (swipeFrom = undefined));
}

window.addEventListener("resize", draw);
setInterval(() => {
  if (startedAt !== undefined && game.status === "playing") updateTime();
}, 200);

const saved = loadGame();
if (saved) {
  classChosen = true;
  start(saved.game, saved.elapsed);
  save();
  if (saved.game.status === "shop") openShop();
} else {
  // Shown behind the class dialog until the player has chosen.
  start(new Game(new Dungeon(), "warrior"));
  classDialog.showModal();
}
