export type PuzzleShapeId = 'cube3x3' | 'pyraminx' | 'megaminx' | 'skewb' | 'mirror';

export interface PuzzleShapeDefinition {
  id: PuzzleShapeId;
  name: string;
  category: string;
  description: string;
  price: number;
  cameraDistance: number;
  minDistance: number;
  maxDistance: number;
  scrambleLength: number;
}

export const PUZZLE_SHAPES: Record<PuzzleShapeId, PuzzleShapeDefinition> = {
  cube3x3: {
    id: 'cube3x3',
    name: "Classic 3x3",
    category: "Cubic",
    description: "The timeless 6-color 3x3x3 twisty puzzle with orthogonal face turns.",
    price: 0,
    cameraDistance: 11,
    minDistance: 7.5,
    maxDistance: 16.5,
    scrambleLength: 20,
  },
  pyraminx: {
    id: 'pyraminx',
    name: "Pyraminx",
    category: "Tetrahedral",
    description: "Regular tetrahedron with 4 triangular faces, rotating tips, and vertex-layer cuts.",
    price: 150,
    cameraDistance: 10,
    minDistance: 6.5,
    maxDistance: 15,
    scrambleLength: 14,
  },
  megaminx: {
    id: 'megaminx',
    name: "Megaminx",
    category: "Dodecahedral",
    description: "12-sided dodecahedron with 12 distinct vibrant pentagonal faces and 72° turns.",
    price: 600,
    cameraDistance: 14,
    minDistance: 9,
    maxDistance: 22,
    scrambleLength: 25,
  },
  skewb: {
    id: 'skewb',
    name: "Skewb",
    category: "Corner-Turning",
    description: "Deep-cut cubic puzzle where cuts pass through the center along 4 body diagonals.",
    price: 250,
    cameraDistance: 11,
    minDistance: 7.5,
    maxDistance: 16.5,
    scrambleLength: 12,
  },
  mirror: {
    id: 'mirror',
    name: "Mirror Cube",
    category: "Shape-Mod",
    description: "Asymmetric 3x3 blocks with uniform brushed platinum mirror plates. Solves purely by shape.",
    price: 400,
    cameraDistance: 12,
    minDistance: 8,
    maxDistance: 18,
    scrambleLength: 20,
  },
};
