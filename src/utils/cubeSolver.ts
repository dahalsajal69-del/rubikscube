import * as THREE from 'three';
import { CubieData, checkCubeSolved } from '../store';

export type MoveToken =
  | 'R'
  | "R'"
  | 'L'
  | "L'"
  | 'U'
  | "U'"
  | 'D'
  | "D'"
  | 'F'
  | "F'"
  | 'B'
  | "B'";

export interface AtomicMove {
  token: MoveToken;
  axis: 'x' | 'y' | 'z';
  slice: number;
  dir: 1 | -1;
}

export interface TutorialPlan {
  stageIndex: number; // 1..7
  totalStages: number; // 7
  stageId:
    | 'white-cross'
    | 'white-corners'
    | 'middle-layer'
    | 'yellow-cross'
    | 'align-yellow-cross'
    | 'position-yellow-corners'
    | 'orient-yellow-corners'
    | 'solved';
  stageTitle: string;
  objectiveText: string;
  patternName: string;
  moves: MoveToken[];
  currentIndex: number;
  targetCubieIds: number[];
}

export const MOVE_DEFS: Record<MoveToken, Omit<AtomicMove, 'token'>> = {
  R: { axis: 'x', slice: 1, dir: -1 },
  "R'": { axis: 'x', slice: 1, dir: 1 },
  L: { axis: 'x', slice: -1, dir: 1 },
  "L'": { axis: 'x', slice: -1, dir: -1 },
  U: { axis: 'y', slice: 1, dir: -1 },
  "U'": { axis: 'y', slice: 1, dir: 1 },
  D: { axis: 'y', slice: -1, dir: 1 },
  "D'": { axis: 'y', slice: -1, dir: -1 },
  F: { axis: 'z', slice: 1, dir: -1 },
  "F'": { axis: 'z', slice: 1, dir: 1 },
  B: { axis: 'z', slice: -1, dir: 1 },
  "B'": { axis: 'z', slice: -1, dir: -1 },
};

const ALL_MOVES: MoveToken[] = [
  'R',
  "R'",
  'L',
  "L'",
  'U',
  "U'",
  'D',
  "D'",
  'F',
  "F'",
  'B',
  "B'",
];

export function moveTokenFromParams(
  axis: 'x' | 'y' | 'z',
  slice: number,
  dir: 1 | -1
): MoveToken | null {
  for (const token of ALL_MOVES) {
    const def = MOVE_DEFS[token];
    if (def.axis === axis && def.slice === slice && def.dir === dir) {
      return token;
    }
  }
  return null;
}

function snapMatrix(matrix: THREE.Matrix4): THREE.Matrix4 {
  const el = matrix.elements;
  for (let i = 0; i < 16; i++) {
    el[i] = Math.round(el[i]);
  }
  return matrix;
}

const PRECOMPUTED_ROT_MATRICES: Record<MoveToken, THREE.Matrix4> = (() => {
  const map = {} as Record<MoveToken, THREE.Matrix4>;
  for (const token of ALL_MOVES) {
    const { axis, dir } = MOVE_DEFS[token];
    const angle = (dir * Math.PI) / 2;
    const m = new THREE.Matrix4();
    if (axis === 'x') m.makeRotationX(angle);
    if (axis === 'y') m.makeRotationY(angle);
    if (axis === 'z') m.makeRotationZ(angle);
    snapMatrix(m);
    map[token] = m;
  }
  return map;
})();

export function cloneCubies(cubies: CubieData[]): CubieData[] {
  return cubies.map((c) => ({
    id: c.id,
    matrix: c.matrix.clone(),
    initialPosition: c.initialPosition.clone(),
  }));
}

export function applyMoveToken(cubies: CubieData[], token: MoveToken): CubieData[] {
  const { axis, slice } = MOVE_DEFS[token];
  const rotMatrix = PRECOMPUTED_ROT_MATRICES[token];

  return cubies.map((c) => {
    const pos = new THREE.Vector3().setFromMatrixPosition(c.matrix);
    if (Math.round(pos[axis]) === slice) {
      const nextMat = c.matrix.clone().premultiply(rotMatrix);
      snapMatrix(nextMat);
      return {
        id: c.id,
        matrix: nextMat,
        initialPosition: c.initialPosition,
      };
    }
    return {
      id: c.id,
      matrix: c.matrix.clone(),
      initialPosition: c.initialPosition,
    };
  });
}

export function applyMoveSequence(cubies: CubieData[], tokens: MoveToken[]): CubieData[] {
  let state = cubies;
  for (const token of tokens) {
    state = applyMoveToken(state, token);
  }
  return state;
}

function getCubiePos(c: CubieData): [number, number, number] {
  const el = c.matrix.elements;
  return [Math.round(el[12]), Math.round(el[13]), Math.round(el[14])];
}

// Applies the rotation part of c.matrix to a cardinal unit vector (vx, vy, vz)
function getTransformedNormal(
  c: CubieData,
  vx: number,
  vy: number,
  vz: number
): [number, number, number] {
  const e = c.matrix.elements;
  return [
    Math.round(e[0] * vx + e[4] * vy + e[8] * vz),
    Math.round(e[1] * vx + e[5] * vy + e[9] * vz),
    Math.round(e[2] * vx + e[6] * vy + e[10] * vz),
  ];
}

// Finds which original local sticker normal of cubie c currently points in world direction (wx, wy, wz)
function getOriginalNormalAtWorldDir(
  c: CubieData,
  wx: number,
  wy: number,
  wz: number
): [number, number, number] {
  const e = c.matrix.elements;
  // Rotation matrix is orthogonal, so inverse = transpose
  return [
    Math.round(e[0] * wx + e[1] * wy + e[2] * wz),
    Math.round(e[4] * wx + e[5] * wy + e[6] * wz),
    Math.round(e[8] * wx + e[9] * wy + e[10] * wz),
  ];
}

function isIdentityRotation(c: CubieData): boolean {
  const e = c.matrix.elements;
  return (
    Math.round(e[0]) === 1 &&
    Math.round(e[5]) === 1 &&
    Math.round(e[10]) === 1
  );
}

function isAtHomePosition(c: CubieData): boolean {
  const [px, py, pz] = getCubiePos(c);
  return (
    px === Math.round(c.initialPosition.x) &&
    py === Math.round(c.initialPosition.y) &&
    pz === Math.round(c.initialPosition.z)
  );
}

function isCubieSolved(c: CubieData): boolean {
  const stickerCount =
    Math.abs(Math.round(c.initialPosition.x)) +
    Math.abs(Math.round(c.initialPosition.y)) +
    Math.abs(Math.round(c.initialPosition.z));
  if (stickerCount <= 1) {
    return isAtHomePosition(c);
  }
  return isAtHomePosition(c) && isIdentityRotation(c);
}

function findCubieByInitial(
  cubies: CubieData[],
  ix: number,
  iy: number,
  iz: number
): CubieData | undefined {
  return cubies.find(
    (c) =>
      Math.round(c.initialPosition.x) === ix &&
      Math.round(c.initialPosition.y) === iy &&
      Math.round(c.initialPosition.z) === iz
  );
}

function findCubieAtPos(
  cubies: CubieData[],
  px: number,
  py: number,
  pz: number
): CubieData | undefined {
  return cubies.find((c) => {
    const [cx, cy, cz] = getCubiePos(c);
    return cx === px && cy === py && cz === pz;
  });
}

function getCenterId(cubies: CubieData[], x: number, y: number, z: number): number[] {
  const center = findCubieByInitial(cubies, x, y, z);
  return center ? [center.id] : [];
}

// ============================================================================
// Stage 1: White Plus (+Y edges)
// ============================================================================
const WHITE_CROSS_COORDS: [number, number, number][] = [
  [0, 1, 1],
  [1, 1, 0],
  [0, 1, -1],
  [-1, 1, 0],
];

// Fast integer-encoded BFS for placing one White Cross edge while keeping previously solved cross edges intact
function findCrossEdgeMoves(
  cubies: CubieData[],
  solvedCoords: [number, number, number][],
  targetCoord: [number, number, number]
): MoveToken[] | null {
  const trackedCoords = [...solvedCoords, targetCoord];
  const trackedCubies = trackedCoords
    .map((coord) => findCubieByInitial(cubies, coord[0], coord[1], coord[2]))
    .filter((c): c is CubieData => Boolean(c));

  if (trackedCubies.length !== trackedCoords.length) return null;

  // Compact representation of just the tracked cubies (each entry: id, pos + whiteNormal)
  interface TrackedState {
    id: number;
    hx: number;
    hy: number;
    hz: number;
    px: number;
    py: number;
    pz: number;
    wx: number;
    wy: number;
    wz: number;
  }

  const initialTracked: TrackedState[] = trackedCubies.map((c) => {
    const [px, py, pz] = getCubiePos(c);
    const [wx, wy, wz] = getTransformedNormal(c, 0, 1, 0);
    return {
      id: c.id,
      hx: Math.round(c.initialPosition.x),
      hy: Math.round(c.initialPosition.y),
      hz: Math.round(c.initialPosition.z),
      px,
      py,
      pz,
      wx,
      wy,
      wz,
    };
  });

  const isGoal = (items: TrackedState[]) =>
    items.every(
      (item) =>
        item.px === item.hx &&
        item.py === item.hy &&
        item.pz === item.hz &&
        item.wx === 0 &&
        item.wy === 1 &&
        item.wz === 0
    );

  if (isGoal(initialTracked)) return [];

  const encode = (items: TrackedState[]) =>
    items
      .map((i) => `${i.px},${i.py},${i.pz}:${i.wx},${i.wy},${i.wz}`)
      .join('|');

  const rotateItem = (item: TrackedState, token: MoveToken): TrackedState => {
    const { axis, slice, dir } = MOVE_DEFS[token];
    const p = axis === 'x' ? item.px : axis === 'y' ? item.py : item.pz;
    if (p !== slice) return item;

    let { px, py, pz, wx, wy, wz } = item;
    if (axis === 'x') {
      if (dir === -1) {
        [py, pz] = [pz, -py];
        [wy, wz] = [wz, -wy];
      } else {
        [py, pz] = [-pz, py];
        [wy, wz] = [-wz, wy];
      }
    } else if (axis === 'y') {
      if (dir === -1) {
        [px, pz] = [-pz, px];
        [wx, wz] = [-wz, wx];
      } else {
        [px, pz] = [pz, -px];
        [wx, wz] = [wz, -wx];
      }
    } else {
      if (dir === -1) {
        [px, py] = [py, -px];
        [wx, wy] = [wy, -wx];
      } else {
        [px, py] = [-py, px];
        [wx, wy] = [-wy, wx];
      }
    }
    return { ...item, px, py, pz, wx, wy, wz };
  };

  const visited = new Set<string>([encode(initialTracked)]);
  const queue: { state: TrackedState[]; path: MoveToken[]; lastAxis: string; lastSlice: number }[] = [
    { state: initialTracked, path: [], lastAxis: '', lastSlice: 0 },
  ];

  // Prioritize up to depth 5 (covers almost all single-edge placements; fallback depth 6)
  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    if (current.path.length >= 6) continue;

    for (const token of ALL_MOVES) {
      const def = MOVE_DEFS[token];
      // Prune consecutive turns of the exact same face if they reverse or exceed 2
      if (current.path.length > 0) {
        const prevToken = current.path[current.path.length - 1];
        const prevDef = MOVE_DEFS[prevToken];
        if (def.axis === prevDef.axis && def.slice === prevDef.slice) {
          if (def.dir !== prevDef.dir) continue; // R followed by R'
          if (current.path.length > 1) {
            const prev2Def = MOVE_DEFS[current.path[current.path.length - 2]];
            if (prev2Def.axis === def.axis && prev2Def.slice === def.slice) continue; // R R R
          }
        }
      }

      const nextState = current.state.map((item) => rotateItem(item, token));
      const nextPath = [...current.path, token];
      if (isGoal(nextState)) {
        return nextPath;
      }

      const key = encode(nextState);
      if (!visited.has(key)) {
        visited.add(key);
        if (nextPath.length < 6) {
          queue.push({
            state: nextState,
            path: nextPath,
            lastAxis: def.axis,
            lastSlice: def.slice,
          });
        }
      }
    }
  }

  return null;
}

// ============================================================================
// Stage 2: White Corners (+Y corners)
// ============================================================================
const WHITE_CORNERS: {
  coord: [number, number, number];
  trigger: MoveToken[];
  label: string;
}[] = [
  { coord: [1, 1, 1], trigger: ["R'", "D'", 'R', 'D'], label: 'White-Green-Red' },
  { coord: [-1, 1, 1], trigger: ["F'", "D'", 'F', 'D'], label: 'White-Green-Orange' },
  { coord: [-1, 1, -1], trigger: ["L'", "D'", 'L', 'D'], label: 'White-Blue-Orange' },
  { coord: [1, 1, -1], trigger: ["B'", "D'", 'B', 'D'], label: 'White-Blue-Red' },
];

// Shortest D / D' / D D sequence to rotate (px, -1, pz) -> (tx, -1, tz)
function getDAlignmentMoves(
  px: number,
  pz: number,
  tx: number,
  tz: number
): MoveToken[] {
  if (px === tx && pz === tz) return [];
  // D (dir: +1): (x, z) -> (z, -x)
  if (pz === tx && -px === tz) return ['D'];
  // D' (dir: -1): (x, z) -> (-z, x)
  if (-pz === tx && px === tz) return ["D'"];
  return ['D', 'D'];
}

// ============================================================================
// Stage 3: Middle Layer Edges (y = 0)
// ============================================================================
// Verified against rotation matrices:
// Right/Left insertion formulas when front face is aligned in -Y
const MIDDLE_EDGE_FORMULAS: Record<
  string,
  {
    frontPos: [number, number, number];
    insertMoves: MoveToken[];
    directionLabel: string;
  }
> = {
  // Front = +Z (0,-1,1) -> Right (+X, 1,0,1)
  '0,1->1,0': {
    frontPos: [0, -1, 1],
    insertMoves: ["D'", "R'", 'D', 'R', 'D', 'F', "D'", "F'"],
    directionLabel: 'right',
  },
  // Front = +Z (0,-1,1) -> Left (-X, -1,0,1)
  '0,1->-1,0': {
    frontPos: [0, -1, 1],
    insertMoves: ['D', 'L', "D'", "L'", "D'", "F'", 'D', 'F'],
    directionLabel: 'left',
  },
  // Front = +X (1,-1,0) -> Right (-Z, 1,0,-1)
  '1,0->0,-1': {
    frontPos: [1, -1, 0],
    insertMoves: ["D'", "B'", 'D', 'B', 'D', 'R', "D'", "R'"],
    directionLabel: 'right',
  },
  // Front = +X (1,-1,0) -> Left (+Z, 1,0,1)
  '1,0->0,1': {
    frontPos: [1, -1, 0],
    insertMoves: ['D', 'F', "D'", "F'", "D'", "R'", 'D', 'R'],
    directionLabel: 'left',
  },
  // Front = -Z (0,-1,-1) -> Right (-X, -1,0,-1)
  '0,-1->-1,0': {
    frontPos: [0, -1, -1],
    insertMoves: ["D'", "L'", 'D', 'L', 'D', 'B', "D'", "B'"],
    directionLabel: 'right',
  },
  // Front = -Z (0,-1,-1) -> Left (+X, 1,0,-1)
  '0,-1->1,0': {
    frontPos: [0, -1, -1],
    insertMoves: ['D', 'R', "D'", "R'", "D'", "B'", 'D', 'B'],
    directionLabel: 'left',
  },
  // Front = -X (-1,-1,0) -> Right (+Z, -1,0,1)
  '-1,0->0,1': {
    frontPos: [-1, -1, 0],
    insertMoves: ["D'", "F'", 'D', 'F', 'D', 'L', "D'", "L'"],
    directionLabel: 'right',
  },
  // Front = -X (-1,-1,0) -> Left (-Z, -1,0,-1)
  '-1,0->0,-1': {
    frontPos: [-1, -1, 0],
    insertMoves: ['D', 'B', "D'", "B'", "D'", "L'", 'D', 'L'],
    directionLabel: 'left',
  },
};

const MIDDLE_SLOT_EXTRACTORS: Record<string, MoveToken[]> = {
  '1,1': ["D'", "R'", 'D', 'R', 'D', 'F', "D'", "F'"],
  '-1,1': ['D', 'L', "D'", "L'", "D'", "F'", 'D', 'F'],
  '-1,-1': ["D'", "L'", 'D', 'L', 'D', 'B', "D'", "B'"],
  '1,-1': ["D'", "B'", 'D', 'B', 'D', 'R', "D'", "R'"],
};

// ============================================================================
// Stage 4, 5, 6, 7 Helpers (Yellow Layer on -Y)
// ============================================================================
const YELLOW_EDGE_SLOTS: [number, number, number][] = [
  [0, -1, 1], // F
  [1, -1, 0], // R
  [0, -1, -1], // B
  [-1, -1, 0], // L
];

const YELLOW_CORNER_SLOTS: [number, number, number][] = [
  [1, -1, 1],
  [-1, -1, 1],
  [-1, -1, -1],
  [1, -1, -1],
];

function isYellowFacingDown(c: CubieData): boolean {
  const [, wy] = getTransformedNormal(c, 0, -1, 0);
  return wy === -1;
}

function getYellowCrossFlags(cubies: CubieData[]): [boolean, boolean, boolean, boolean] {
  return YELLOW_EDGE_SLOTS.map(([x, y, z]) => {
    const c = findCubieAtPos(cubies, x, y, z);
    return c ? isYellowFacingDown(c) : false;
  }) as [boolean, boolean, boolean, boolean];
}

// Rotations of F L D L' D' F' around Y for Yellow Cross:
const YELLOW_CROSS_FORMULAS: MoveToken[][] = [
  ['F', 'L', 'D', "L'", "D'", "F'"],
  ['R', 'F', 'D', "F'", "D'", "R'"],
  ['B', 'R', 'D', "R'", "D'", "B'"],
  ['L', 'B', 'D', "B'", "D'", "L'"],
];

// Rotations of L D L' D L D D L' around Y for aligning Yellow edges:
const YELLOW_SUNE_FORMULAS: MoveToken[][] = [
  ['L', 'D', "L'", 'D', 'L', 'D', 'D', "L'"],
  ['F', 'D', "F'", 'D', 'F', 'D', 'D', "F'"],
  ['R', 'D', "R'", 'D', 'R', 'D', 'D', "R'"],
  ['B', 'D', "B'", 'D', 'B', 'D', 'D', "B'"],
];

// Rotations of D L D' R' D L' D' R around Y for cycling 3 Yellow corners (keeps 1 corner fixed):
const YELLOW_NIKLAS_FORMULAS: MoveToken[][] = [
  ['D', 'L', "D'", "R'", 'D', "L'", "D'", 'R'],
  ['D', 'F', "D'", "B'", 'D', "F'", "D'", 'B'],
  ['D', 'R', "D'", "L'", 'D', "R'", "D'", 'L'],
  ['D', 'B', "D'", "F'", 'D', "B'", "D'", 'F'],
];

function countSolvedYellowCrossEdges(cubies: CubieData[]): number {
  return YELLOW_EDGE_SLOTS.filter(([x, y, z]) => {
    const c = findCubieByInitial(cubies, x, y, z);
    return c ? isCubieSolved(c) : false;
  }).length;
}

function countPositionedYellowCorners(cubies: CubieData[]): number {
  return YELLOW_CORNER_SLOTS.filter(([x, y, z]) => {
    const c = findCubieByInitial(cubies, x, y, z);
    return c ? isAtHomePosition(c) : false;
  }).length;
}

function isStage7Active(cubies: CubieData[]): boolean {
  // All cubies untouched by R or U (outside ix === 1 or iy === 1) must be solved
  const outsideRAndUSolved = cubies.every((c) => {
    const ix = Math.round(c.initialPosition.x);
    const iy = Math.round(c.initialPosition.y);
    if (iy === -1) return true;
    if (ix !== 1 && iy !== 1) {
      return isCubieSolved(c);
    }
    return true;
  });
  if (!outsideRAndUSolved) return false;

  // Case A: Under 0..3 D turns, all 4 Yellow edges are solved AND all 4 Yellow corners are in home slots
  let test = cubies;
  for (let d = 0; d < 4; d++) {
    if (
      countSolvedYellowCrossEdges(test) === 4 &&
      countPositionedYellowCorners(test) === 4
    ) {
      return true;
    }
    test = applyMoveToken(test, 'D');
  }

  // Case B: Mid-way through a 2x (R U R' U') corner twist: 3 Yellow corners are in -Y
  // and 1 Yellow corner is temporarily parked at (1, 1, 1)
  const at111 = findCubieAtPos(cubies, 1, 1, 1);
  if (at111 && Math.round(at111.initialPosition.y) === -1) {
    const afterOneMore = applyMoveSequence(cubies, ['R', 'U', "R'", "U'"]);
    let dTest = afterOneMore;
    for (let d = 0; d < 4; d++) {
      if (
        countSolvedYellowCrossEdges(dTest) === 4 &&
        countPositionedYellowCorners(dTest) === 4
      ) {
        return true;
      }
      dTest = applyMoveToken(dTest, 'D');
    }
  }

  return false;
}

function getStage7Plan(cubies: CubieData[]): TutorialPlan {
  const yellowCorners = YELLOW_CORNER_SLOTS.map(([x, y, z]) =>
    findCubieByInitial(cubies, x, y, z)
  ).filter((c): c is CubieData => Boolean(c));

  // If a Yellow corner is parked mid-cycle at (1, 1, 1), complete the second (R U R' U') pair
  const midCycleCorner = findCubieAtPos(cubies, 1, 1, 1);
  if (midCycleCorner && Math.round(midCycleCorner.initialPosition.y) === -1) {
    return {
      stageIndex: 7,
      totalStages: 7,
      stageId: 'orient-yellow-corners',
      stageTitle: 'Orient Final Corners',
      objectiveText:
        'Finish the second half of the 4-move pattern to drop the corner back into the bottom layer.',
      patternName: "Right-Hand Pattern (R U R' U')",
      moves: ['R', 'U', "R'", "U'"],
      currentIndex: 0,
      targetCubieIds: [midCycleCorner.id],
    };
  }

  const unorientedCorners = yellowCorners.filter((c) => !isYellowFacingDown(c));

  if (unorientedCorners.length === 0) {
    // All Yellow corners are oriented! Just align the D layer to finish the cube.
    let dCount = 0;
    let test = cubies;
    for (let i = 1; i <= 3; i++) {
      test = applyMoveToken(test, 'D');
      if (countPositionedYellowCorners(test) === 4 && checkCubeSolved(test)) {
        dCount = i;
        break;
      }
    }
    const alignMoves: MoveToken[] =
      dCount === 1 ? ['D'] : dCount === 2 ? ['D', 'D'] : dCount === 3 ? ["D'"] : ['D'];

    return {
      stageIndex: 7,
      totalStages: 7,
      stageId: 'orient-yellow-corners',
      stageTitle: 'Orient Final Corners',
      objectiveText: 'Align the bottom layer to lock the final solve into place.',
      patternName: 'Final Alignment',
      moves: alignMoves,
      currentIndex: 0,
      targetCubieIds: yellowCorners.map((c) => c.id),
    };
  }

  // Check if the corner currently at working slot (1, -1, 1) needs twisting
  const workingCorner = findCubieAtPos(cubies, 1, -1, 1);
  if (workingCorner && !isYellowFacingDown(workingCorner)) {
    return {
      stageIndex: 7,
      totalStages: 7,
      stageId: 'orient-yellow-corners',
      stageTitle: 'Orient Final Corners',
      objectiveText:
        'Keep repeating the 4-move pattern until the yellow sticker faces down. Do not worry if the top looks scrambled—it resolves when all corners finish!',
      patternName: "Right-Hand Pattern (R U R' U')",
      moves: ['R', 'U', "R'", "U'"],
      currentIndex: 0,
      targetCubieIds: [workingCorner.id],
    };
  }

  // Otherwise rotate D / D' to bring an unoriented corner into (1, -1, 1)
  const targetCorner = unorientedCorners[0];
  const [px, , pz] = getCubiePos(targetCorner);
  const alignMoves = getDAlignmentMoves(px, pz, 1, 1);

  return {
    stageIndex: 7,
    totalStages: 7,
    stageId: 'orient-yellow-corners',
    stageTitle: 'Orient Final Corners',
    objectiveText:
      'Turn the bottom layer to bring the next twisted corner into the front-right slot.',
    patternName: 'Bring Corner to Working Slot',
    moves: alignMoves.length > 0 ? alignMoves : ['D'],
    currentIndex: 0,
    targetCubieIds: [targetCorner.id],
  };
}

// ============================================================================
// Master Live Layer-by-Layer Planner
// ============================================================================
export function computeNextLBLPlan(cubies: CubieData[]): TutorialPlan {
  if (checkCubeSolved(cubies)) {
    return {
      stageIndex: 7,
      totalStages: 7,
      stageId: 'solved',
      stageTitle: 'Cube Solved',
      objectiveText: 'All six faces are complete.',
      patternName: 'Complete',
      moves: [],
      currentIndex: 0,
      targetCubieIds: [],
    };
  }

  // Check Stage 7 first so mid-twist states don't fall back to Stage 1
  if (isStage7Active(cubies)) {
    return getStage7Plan(cubies);
  }

  // -------------------------------------------------------------------------
  // STAGE 1: White Plus (+Y cross)
  // -------------------------------------------------------------------------
  const solvedCrossCoords: [number, number, number][] = [];
  let firstUnsolvedCross: [number, number, number] | null = null;

  for (const coord of WHITE_CROSS_COORDS) {
    const edge = findCubieByInitial(cubies, coord[0], coord[1], coord[2]);
    if (edge && isCubieSolved(edge)) {
      solvedCrossCoords.push(coord);
    } else if (!firstUnsolvedCross) {
      firstUnsolvedCross = coord;
    }
  }

  if (firstUnsolvedCross) {
    const targetEdge = findCubieByInitial(
      cubies,
      firstUnsolvedCross[0],
      firstUnsolvedCross[1],
      firstUnsolvedCross[2]
    );
    const bfsMoves = findCrossEdgeMoves(cubies, solvedCrossCoords, firstUnsolvedCross);
    const sideCenterIds = getCenterId(
      cubies,
      firstUnsolvedCross[0],
      0,
      firstUnsolvedCross[2]
    );
    const topCenterIds = getCenterId(cubies, 0, 1, 0);

    return {
      stageIndex: 1,
      totalStages: 7,
      stageId: 'white-cross',
      stageTitle: 'Form the White Plus',
      objectiveText:
        'Form a white plus on top by matching each white edge with its side center.',
      patternName: `Cross Edge ${solvedCrossCoords.length + 1} of 4`,
      moves: bfsMoves && bfsMoves.length > 0 ? bfsMoves : ['U'],
      currentIndex: 0,
      targetCubieIds: [
        ...(targetEdge ? [targetEdge.id] : []),
        ...sideCenterIds,
        ...topCenterIds,
      ],
    };
  }

  // -------------------------------------------------------------------------
  // STAGE 2: White Corners (+Y corners)
  // -------------------------------------------------------------------------
  for (let i = 0; i < WHITE_CORNERS.length; i++) {
    const def = WHITE_CORNERS[i];
    const corner = findCubieByInitial(cubies, def.coord[0], def.coord[1], def.coord[2]);
    if (!corner || isCubieSolved(corner)) continue;

    const [px, py, pz] = getCubiePos(corner);
    const [hx, , hz] = def.coord;

    // If corner is in bottom (-Y) layer
    if (py === -1) {
      if (px === hx && pz === hz) {
        return {
          stageIndex: 2,
          totalStages: 7,
          stageId: 'white-corners',
          stageTitle: 'Solve White Corners',
          objectiveText:
            'Repeat the 4-move corner pattern until the white sticker locks into the top layer.',
          patternName: `Corner Trigger (${def.trigger.join(' ')})`,
          moves: [...def.trigger],
          currentIndex: 0,
          targetCubieIds: [corner.id],
        };
      }

      const alignMoves = getDAlignmentMoves(px, pz, hx, hz);
      return {
        stageIndex: 2,
        totalStages: 7,
        stageId: 'white-corners',
        stageTitle: 'Solve White Corners',
        objectiveText:
          'Turn the bottom layer to position this white corner directly beneath its home corner slot.',
        patternName: 'Align Below Target Slot',
        moves: alignMoves,
        currentIndex: 0,
        targetCubieIds: [corner.id],
      };
    }

    // Corner is in top (+Y) layer in wrong slot or twisted: pop it down using that slot's trigger
    const currentSlotDef =
      WHITE_CORNERS.find((s) => s.coord[0] === px && s.coord[2] === pz) || def;

    return {
      stageIndex: 2,
      totalStages: 7,
      stageId: 'white-corners',
      stageTitle: 'Solve White Corners',
      objectiveText:
        'Pop this misplaced white corner down to the bottom layer so it can be inserted cleanly.',
      patternName: `Pop Corner (${currentSlotDef.trigger.join(' ')})`,
      moves: [...currentSlotDef.trigger],
      currentIndex: 0,
      targetCubieIds: [corner.id],
    };
  }

  // -------------------------------------------------------------------------
  // STAGE 3: Middle Layer Edges (y = 0)
  // -------------------------------------------------------------------------
  const MIDDLE_COORDS: [number, number, number][] = [
    [1, 0, 1],
    [-1, 0, 1],
    [-1, 0, -1],
    [1, 0, -1],
  ];

  const unsolvedMiddle = MIDDLE_COORDS.map((c) =>
    findCubieByInitial(cubies, c[0], c[1], c[2])
  ).filter((c): c is CubieData => Boolean(c) && !isCubieSolved(c));

  if (unsolvedMiddle.length > 0) {
    // Prefer an edge already sitting in the -Y layer
    const bottomMiddle = unsolvedMiddle.find((c) => getCubiePos(c)[1] === -1);

    if (bottomMiddle) {
      const [px, , pz] = getCubiePos(bottomMiddle);
      // Which sticker faces outward horizontally?
      const [fx, , fz] = getOriginalNormalAtWorldDir(bottomMiddle, px, 0, pz);
      // Which sticker faces down (-Y)? That determines Left vs Right target face!
      const [tx, , tz] = getOriginalNormalAtWorldDir(bottomMiddle, 0, -1, 0);

      const alignMoves = getDAlignmentMoves(px, pz, fx, fz);
      if (alignMoves.length > 0) {
        return {
          stageIndex: 3,
          totalStages: 7,
          stageId: 'middle-layer',
          stageTitle: 'Solve Middle Layer Edges',
          objectiveText:
            'Turn the bottom layer to match this edge with its side center before sliding it up.',
          patternName: 'Align Edge with Center',
          moves: alignMoves,
          currentIndex: 0,
          targetCubieIds: [bottomMiddle.id, ...getCenterId(cubies, fx, 0, fz)],
        };
      }

      const formulaKey = `${fx},${fz}->${tx},${tz}`;
      const formula = MIDDLE_EDGE_FORMULAS[formulaKey];
      if (formula) {
        return {
          stageIndex: 3,
          totalStages: 7,
          stageId: 'middle-layer',
          stageTitle: 'Solve Middle Layer Edges',
          objectiveText: `Use the 8-move edge insertion pattern to slide this piece ${formula.directionLabel} into the middle layer.`,
          patternName: `Insert Edge ${formula.directionLabel === 'right' ? 'Right' : 'Left'}`,
          moves: [...formula.insertMoves],
          currentIndex: 0,
          targetCubieIds: [bottomMiddle.id, ...getCenterId(cubies, fx, 0, fz)],
        };
      }
    }

    // All unsolved middle edges are trapped in the middle layer: extract the first one
    const trapped = unsolvedMiddle[0];
    const [tx, , tz] = getCubiePos(trapped);
    const extractMoves = MIDDLE_SLOT_EXTRACTORS[`${tx},${tz}`] || MIDDLE_SLOT_EXTRACTORS['1,1'];

    return {
      stageIndex: 3,
      totalStages: 7,
      stageId: 'middle-layer',
      stageTitle: 'Solve Middle Layer Edges',
      objectiveText:
        'This middle-layer edge is flipped or in the wrong slot. Use the insertion formula to pop it out to the bottom.',
      patternName: 'Extract Trapped Middle Edge',
      moves: [...extractMoves],
      currentIndex: 0,
      targetCubieIds: [trapped.id],
    };
  }

  // -------------------------------------------------------------------------
  // STAGE 4: Yellow Plus (-Y cross orientation)
  // -------------------------------------------------------------------------
  const yellowFlags = getYellowCrossFlags(cubies); // [F, R, B, L]
  const yellowCount = yellowFlags.filter(Boolean).length;

  if (yellowCount < 4) {
    // Pick whichever rotation of F L D L' D' F' maximizes oriented yellow edges or converts dot -> L -> line -> cross
    let chosenMoves = YELLOW_CROSS_FORMULAS[0];
    let bestScore = -1;

    for (const formula of YELLOW_CROSS_FORMULAS) {
      const after = applyMoveSequence(cubies, formula);
      const nextFlags = getYellowCrossFlags(after);
      const nextCount = nextFlags.filter(Boolean).length;

      // Prefer reaching 4 (cross), or reaching a clean Line (2 opposite) / L-shape
      let score = nextCount * 10;
      if (nextCount === 4) score += 100;
      if (nextCount === 2 && nextFlags[0] === nextFlags[2]) score += 5; // Line
      if (score > bestScore) {
        bestScore = score;
        chosenMoves = formula;
      }
    }

    const yellowEdgeIds = YELLOW_EDGE_SLOTS.map(([x, y, z]) => findCubieAtPos(cubies, x, y, z))
      .filter((c): c is CubieData => Boolean(c))
      .map((c) => c.id);

    return {
      stageIndex: 4,
      totalStages: 7,
      stageId: 'yellow-cross',
      stageTitle: 'Form the Yellow Plus',
      objectiveText:
        yellowCount === 0
          ? 'Apply the 6-move pattern to turn the yellow dot into an L-shape, line, and finally a yellow plus.'
          : 'Apply the 6-move yellow cross pattern to flip the remaining edges onto the yellow face.',
      patternName: `Yellow Plus (${chosenMoves.join(' ')})`,
      moves: [...chosenMoves],
      currentIndex: 0,
      targetCubieIds: [...yellowEdgeIds, ...getCenterId(cubies, 0, -1, 0)],
    };
  }

  // -------------------------------------------------------------------------
  // STAGE 5: Align Yellow Plus Edges
  // -------------------------------------------------------------------------
  const solvedYellowEdges = countSolvedYellowCrossEdges(cubies);
  if (solvedYellowEdges < 4) {
    // Check if a D / D' / D2 turn directly solves all 4 edges!
    for (const dSeq of [['D'], ["D'"], ['D', 'D']] as MoveToken[][]) {
      const test = applyMoveSequence(cubies, dSeq);
      if (countSolvedYellowCrossEdges(test) === 4) {
        return {
          stageIndex: 5,
          totalStages: 7,
          stageId: 'align-yellow-cross',
          stageTitle: 'Align Yellow Plus Edges',
          objectiveText: 'Rotate the bottom layer so all four yellow edges match their side centers.',
          patternName: 'Align Yellow Plus',
          moves: dSeq,
          currentIndex: 0,
          targetCubieIds: YELLOW_EDGE_SLOTS.map(([x, y, z]) => findCubieAtPos(cubies, x, y, z))
            .filter((c): c is CubieData => Boolean(c))
            .map((c) => c.id),
        };
      }
    }

    // Check if we can align 2 edges via D first, or find which Sune rotation yields >= 2 or 4 after alignment
    let bestSune: MoveToken[] = YELLOW_SUNE_FORMULAS[0];
    let bestScore = -1;

    for (const formula of YELLOW_SUNE_FORMULAS) {
      const after = applyMoveSequence(cubies, formula);
      // Max matching edges under any D rotation
      let maxMatches = countSolvedYellowCrossEdges(after);
      let dTest = after;
      for (let d = 0; d < 3; d++) {
        dTest = applyMoveToken(dTest, 'D');
        maxMatches = Math.max(maxMatches, countSolvedYellowCrossEdges(dTest));
      }
      if (maxMatches > bestScore) {
        bestScore = maxMatches;
        bestSune = formula;
      }
    }

    // If current state doesn't already have >= 2 aligned edges, check if a single D/D' yields a 1-Sune solve!
    let chosenMoves = bestSune;
    if (bestScore < 4) {
      for (const preD of [[], ['D'], ["D'"], ['D', 'D']] as MoveToken[][]) {
        const preState = applyMoveSequence(cubies, preD);
        for (const formula of YELLOW_SUNE_FORMULAS) {
          const after = applyMoveSequence(preState, formula);
          let dTest = after;
          for (let d = 0; d < 4; d++) {
            if (countSolvedYellowCrossEdges(dTest) === 4) {
              chosenMoves = preD.length > 0 ? preD : formula;
              bestScore = 4;
              break;
            }
            dTest = applyMoveToken(dTest, 'D');
          }
          if (bestScore === 4) break;
        }
        if (bestScore === 4) break;
      }
    }

    return {
      stageIndex: 5,
      totalStages: 7,
      stageId: 'align-yellow-cross',
      stageTitle: 'Align Yellow Plus Edges',
      objectiveText:
        'Cycle the yellow edges with the Sune pattern until all four match their side centers.',
      patternName: `Edge Cycle (${chosenMoves.join(' ')})`,
      moves: [...chosenMoves],
      currentIndex: 0,
      targetCubieIds: YELLOW_EDGE_SLOTS.map(([x, y, z]) => findCubieAtPos(cubies, x, y, z))
        .filter((c): c is CubieData => Boolean(c))
        .map((c) => c.id),
    };
  }

  // -------------------------------------------------------------------------
  // STAGE 6: Position Yellow Corners
  // -------------------------------------------------------------------------
  const positionedCorners = countPositionedYellowCorners(cubies);
  if (positionedCorners < 4) {
    // Pick the Niklas rotation that keeps any already-positioned corner fixed and increases positioned corners
    let chosenNiklas = YELLOW_NIKLAS_FORMULAS[0];
    let bestCount = -1;

    for (const formula of YELLOW_NIKLAS_FORMULAS) {
      const after = applyMoveSequence(cubies, formula);
      const count = countPositionedYellowCorners(after);
      if (count > bestCount) {
        bestCount = count;
        chosenNiklas = formula;
      }
    }

    const cornerIds = YELLOW_CORNER_SLOTS.map(([x, y, z]) => findCubieAtPos(cubies, x, y, z))
      .filter((c): c is CubieData => Boolean(c))
      .map((c) => c.id);

    return {
      stageIndex: 6,
      totalStages: 7,
      stageId: 'position-yellow-corners',
      stageTitle: 'Position Yellow Corners',
      objectiveText:
        positionedCorners === 0
          ? 'Cycle the corners with this 8-move pattern until at least one corner lands in its matching spot.'
          : 'Keep the matching corner fixed while cycling the remaining three corners into their home slots.',
      patternName: `Corner Cycle (${chosenNiklas.join(' ')})`,
      moves: [...chosenNiklas],
      currentIndex: 0,
      targetCubieIds: cornerIds,
    };
  }

  // -------------------------------------------------------------------------
  // STAGE 7: Orient Final Corners
  // -------------------------------------------------------------------------
  return getStage7Plan(cubies);
}
