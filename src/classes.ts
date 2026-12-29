export const SKILL_SLOTS = 5;

interface SkillInfo {
  name: string;
  description: string;
  /** Turns to wait before the skill can be used again. */
  cooldown: number;
  /** Color of the flash when the skill is used, as "r, g, b". */
  glow: string;
}

/**
 * What an attack hits: the monster next to the hero, the first in a direction, all in a
 * direction, all next to the hero, or all in view.
 */
export type AttackTarget = "adjacent" | "sight" | "line" | "around" | "view";

interface AttackSkill extends SkillInfo {
  target: AttackTarget;
  /** Zero means the skill deals no damage. */
  multiplier: number;
  bonus: number;
  /** Turns the monsters that are hit lose. */
  stun?: number;
}

interface SelfSkill extends SkillInfo {
  target: "self";
  healing?: { min: number; max: number };
  /** Damage absorbed over the next SHIELD_TURNS turns. */
  shield?: number;
  curesPoison?: boolean;
}

export const SHIELD_TURNS = 8;

export type SkillKind =
  | "powerStrike"
  | "whirlwind"
  | "stunningBlow"
  | "shieldWall"
  | "fireball"
  | "frostBolt"
  | "lightning"
  | "magicShield"
  | "arrow"
  | "piercingArrow"
  | "sneakAttack"
  | "smokeBomb"
  | "blessing"
  | "purify"
  | "holyLight"
  | "divineShield";

export const SKILLS: Record<SkillKind, AttackSkill | SelfSkill> = {
  powerStrike: {
    name: "Kraftslag",
    description: "Slår et monster ved siden av deg med dobbel skade.",
    cooldown: 4,
    glow: "255, 242, 168",
    target: "adjacent",
    multiplier: 2,
    bonus: 0,
  },
  whirlwind: {
    name: "Virvelslag",
    description: "Treffer alle monstre rett ved siden av deg med vanlig skade pluss 1.",
    cooldown: 5,
    glow: "204, 210, 224",
    target: "around",
    multiplier: 1,
    bonus: 1,
  },
  stunningBlow: {
    name: "Bedøvende slag",
    description: "Slår et monster ved siden av deg med vanlig skade og lammer det i 3 runder.",
    cooldown: 8,
    glow: "110, 170, 255",
    target: "adjacent",
    multiplier: 1,
    bonus: 0,
    stun: 3,
  },
  shieldWall: {
    name: "Skjoldmur",
    description: `Stopper opptil 6 skade i ${SHIELD_TURNS} runder.`,
    cooldown: 20,
    glow: "110, 170, 255",
    target: "self",
    shield: 6,
  },
  fireball: {
    name: "Ildkule",
    description: "Treffer det første monsteret i en retning med dobbel skade pluss 4.",
    cooldown: 8,
    glow: "255, 110, 60",
    target: "sight",
    multiplier: 2,
    bonus: 4,
  },
  frostBolt: {
    name: "Frostkule",
    description: "Treffer det første monsteret i en retning med vanlig skade og lammer det i 3 runder.",
    cooldown: 7,
    glow: "110, 170, 255",
    target: "sight",
    multiplier: 1,
    bonus: 0,
    stun: 3,
  },
  lightning: {
    name: "Lynstråle",
    description: "Treffer alle monstre i en retning med vanlig skade pluss 2.",
    cooldown: 7,
    glow: "255, 242, 168",
    target: "line",
    multiplier: 1,
    bonus: 2,
  },
  magicShield: {
    name: "Magisk skjold",
    description: `Stopper opptil 8 skade i ${SHIELD_TURNS} runder.`,
    cooldown: 20,
    glow: "166, 140, 240",
    target: "self",
    shield: 8,
  },
  arrow: {
    name: "Pil og bue",
    description: "Skyter en pil mot det første monsteret i en retning.",
    cooldown: 1,
    glow: "204, 210, 224",
    target: "sight",
    multiplier: 1,
    bonus: 0,
  },
  piercingArrow: {
    name: "Spydpil",
    description: "Går gjennom alle monstre i en retning med vanlig skade pluss 1.",
    cooldown: 6,
    glow: "234, 180, 46",
    target: "line",
    multiplier: 1,
    bonus: 1,
  },
  sneakAttack: {
    name: "Snikangrep",
    description: "Stikker et monster ved siden av deg med tredobbel skade.",
    cooldown: 8,
    glow: "121, 191, 85",
    target: "adjacent",
    multiplier: 3,
    bonus: 0,
  },
  smokeBomb: {
    name: "Røykbombe",
    description: "Lammer alle monstre du ser, i 4 runder.",
    cooldown: 16,
    glow: "150, 150, 165",
    target: "view",
    multiplier: 0,
    bonus: 0,
    stun: 4,
  },
  blessing: {
    name: "Velsignelse",
    description: "Gir deg 4 til 6 helse.",
    cooldown: 8,
    glow: "255, 242, 168",
    target: "self",
    healing: { min: 4, max: 6 },
  },
  purify: {
    name: "Renselse",
    description: "Fjerner gift og gir deg 3 helse.",
    cooldown: 15,
    glow: "110, 170, 255",
    target: "self",
    healing: { min: 3, max: 3 },
    curesPoison: true,
  },
  holyLight: {
    name: "Hellig lys",
    description: "Treffer alle monstre du ser, med vanlig skade pluss 1.",
    cooldown: 7,
    glow: "255, 242, 168",
    target: "view",
    multiplier: 1,
    bonus: 1,
  },
  divineShield: {
    name: "Hellig skjold",
    description: `Stopper opptil 8 skade i ${SHIELD_TURNS} runder.`,
    cooldown: 20,
    glow: "234, 180, 46",
    target: "self",
    shield: 8,
  },
};

export interface Bonuses {
  damage: number;
  /** Added to monster hits, like damageTaken on the class. */
  damageTaken: number;
  /** Added to trap damage, but a trap always costs at least one health. */
  trapDamage: number;
  maxHealth: number;
  healOnKill: number;
  potionHealing: number;
}

export interface TreeNode {
  name: string;
  description: string;
  /** A new skill for the skill bar. */
  skill?: SkillKind;
  bonus?: Partial<Bonuses>;
  /** Shortens the wait for a skill. */
  faster?: { skill: SkillKind; turns: number };
}

/** Nodes in a branch must be learned in order. */
export interface Branch {
  name: string;
  nodes: TreeNode[];
}

const newSkill = (skill: SkillKind): TreeNode => ({
  name: SKILLS[skill].name,
  description: SKILLS[skill].description,
  skill,
});

const stronger = (name: string): TreeNode => ({ name, description: "Angrep +1.", bonus: { damage: 1 } });

const tougher = (name: string, maxHealth: number): TreeNode => ({
  name,
  description: `Maks liv +${maxHealth}, og du får like mye helse.`,
  bonus: { maxHealth },
});

const armored = (name: string): TreeNode => ({
  name,
  description: "Treff fra monstre gjør 1 mindre skade, men minst 1.",
  bonus: { damageTaken: -1 },
});

const bloodthirsty = (name: string): TreeNode => ({
  name,
  description: "Du får 1 helse for hvert monster du beseirer.",
  bonus: { healOnKill: 1 },
});

const faster = (name: string, skill: SkillKind, turns: number): TreeNode => ({
  name,
  description: `${SKILLS[skill].name} blir klar ${turns} ${turns === 1 ? "runde" : "runder"} raskere.`,
  faster: { skill, turns },
});

export type HeroClass = "warrior" | "mage" | "thief" | "priest";

interface ClassInfo {
  name: string;
  deals: string;
  takes: string;
  damage: { min: number; max: number };
  /** Added to every monster hit the hero takes. A hit always costs at least one health. */
  damageTaken: number;
  skill: SkillKind;
  tree: Branch[];
}

export const CLASSES: Record<HeroClass, ClassInfo> = {
  warrior: {
    name: "Kriger",
    deals: "middels",
    takes: "minst",
    damage: { min: 2, max: 4 },
    damageTaken: -1,
    skill: "powerStrike",
    tree: [
      {
        name: "Angrep",
        nodes: [stronger("Tung hånd"), newSkill("whirlwind"), faster("Trent arm", "powerStrike", 2)],
      },
      { name: "Forsvar", nodes: [tougher("Seig", 5), newSkill("shieldWall"), tougher("Jernhelse", 10)] },
      {
        name: "Kamplyst",
        nodes: [newSkill("stunningBlow"), bloodthirsty("Blodtørst"), stronger("Veteran")],
      },
    ],
  },
  mage: {
    name: "Trollmann",
    deals: "mest",
    takes: "mest",
    damage: { min: 3, max: 6 },
    damageTaken: 1,
    skill: "fireball",
    tree: [
      {
        name: "Ild",
        nodes: [faster("Hissig flamme", "fireball", 2), stronger("Dyp magi"), faster("Ildmester", "fireball", 3)],
      },
      { name: "Storm", nodes: [newSkill("frostBolt"), newSkill("lightning"), stronger("Stormkraft")] },
      { name: "Vern", nodes: [tougher("Robust", 5), newSkill("magicShield"), armored("Runevern")] },
    ],
  },
  thief: {
    name: "Tyv",
    deals: "middels",
    takes: "middels",
    damage: { min: 2, max: 4 },
    damageTaken: 0,
    skill: "arrow",
    tree: [
      {
        name: "Bueskytter",
        nodes: [faster("Rask trekking", "arrow", 1), newSkill("piercingArrow"), stronger("Skarpe piler")],
      },
      {
        name: "Skygge",
        nodes: [newSkill("sneakAttack"), newSkill("smokeBomb"), stronger("Dødelig presisjon")],
      },
      {
        name: "Overlevelse",
        nodes: [
          {
            name: "Fellekjenner",
            description: "Feller gjør 3 mindre skade, men minst 1.",
            bonus: { trapDamage: -3 },
          },
          armored("Smidig"),
          bloodthirsty("Adrenalin"),
        ],
      },
    ],
  },
  priest: {
    name: "Prest",
    deals: "middels",
    takes: "mest",
    damage: { min: 2, max: 4 },
    damageTaken: 1,
    skill: "blessing",
    tree: [
      {
        name: "Helbredelse",
        nodes: [
          faster("Sterk tro", "blessing", 3),
          newSkill("purify"),
          { name: "Nåde", description: "Trylledrikker gir 4 mer helse.", bonus: { potionHealing: 4 } },
        ],
      },
      { name: "Lys", nodes: [stronger("Hellig vrede"), newSkill("holyLight"), stronger("Dommedag")] },
      { name: "Vern", nodes: [newSkill("divineShield"), armored("Englevern"), tougher("Standhaftig", 5)] },
    ],
  },
};
