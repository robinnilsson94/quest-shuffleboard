/**
 * Mått i meter, kg och sekunder. Källa: Table Shuffleboard Tournament Rules (shuffleboardfederation.com), se docs/physics.md.
 * Spelplanens mitt är origo, y = 0 är ytan. Man skjuter från +Z mot -Z.
 */
const INCH = 0.0254;

export const GRAVITY = 9.81;
export const PUCK = { radius: (2.3125 * INCH) / 2, height: 0.75 * INCH, mass: 0.34 } as const;

export const BOARD_WIDTH = 20 * INCH;
export const BOARD_THICKNESS = 3 * INCH;
/** Rännans fria bredd och sargens tjocklek ger ihop reglernas 5,5 tum per sida. */
export const GUTTER_SIDE = 0.11;
export const GUTTER_END = 0.17;
export const WALL = 0.03;
/** Rännans botten under spelytan. */
export const GUTTER_DEPTH = 0.105;
/** Sargen bakom poängänden sticker upp och fångar hårda skott. */
export const BACKSTOP = 0.06;
export const SURFACE_HEIGHT = 0.8;

/** Skålning från kant till mitt. Riktiga bord ställs in svagt konkava. */
export const CONCAVITY = 0.00025;

export interface TableSpec {
  /** Spelytans längd. */
  length: number;
  /** Bordets yttermått, som man säger det i butiken. */
  label: string;
  /** Foul-linjens avstånd från poängänden. */
  foul: number;
}

const table = (outerFeet: number, label: string): TableSpec => {
  const length = outerFeet * 12 * INCH - 2 * (GUTTER_END + WALL);
  // Sex fot på fullstora bord. På korta bord hamnar linjen strax före mitten.
  return { length, label, foul: Math.min(72 * INCH, length * 0.42) };
};

export const TABLES: readonly TableSpec[] = [
  table(9, '2,7 m'), table(12, '3,7 m'), table(16, '4,9 m'), table(22, '6,7 m'),
];

export const THREE_LINE = 6 * INCH;
export const TWO_LINE = 12 * INCH;

/** Glidfriktion mellan puck och vaxad yta. */
export const WAX = { 'långsamt': 0.045, normalt: 0.032, snabbt: 0.018 } as const;
export type Wax = keyof typeof WAX;

/** Undersidan av sargen, och benens lägen (mitt) och halva bredd. */
export const CABINET_BOTTOM = -0.24;
export const LEG = 0.055;
export function legs({ length }: Pick<TableSpec, 'length'>): { x: number; z: number }[] {
  const pairs = length > 5 ? 4 : length > 3.5 ? 3 : 2;
  const inset = length / 2 + GUTTER_END + WALL - 0.3;
  const x = BOARD_WIDTH / 2 + GUTTER_SIDE + WALL - 0.09;
  return Array.from({ length: pairs * 2 }, (_, i) => ({ x: i % 2 ? x : -x, z: -inset + (2 * inset * (i >> 1)) / (pairs - 1) }));
}
