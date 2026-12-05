import { PuzzleShapeId } from '../types/puzzle';
import { secureRandomInt } from './security';

// Standard 3x3 Rubik's Cube scrambler
export function generateCubeScramble(length = 20): string {
  const faces = ['U', 'D', 'L', 'R', 'F', 'B'];
  const modifiers = ['', "'", '2'];
  const scramble: string[] = [];

  let lastFace = -1;
  let secondLastFace = -1;

  for (let i = 0; i < length; i++) {
    let face: number;
    do {
      face = secureRandomInt(faces.length);
    } while (
      face === lastFace ||
      (face === secondLastFace && Math.floor(face / 2) === Math.floor(lastFace / 2))
    );

    const modifier = modifiers[secureRandomInt(modifiers.length)];
    scramble.push(faces[face] + modifier);

    secondLastFace = lastFace;
    lastFace = face;
  }

  return scramble.join(' ');
}

// Pyraminx scrambler: Official WCA vertex turns + tips (U, L, R, B, u, l, r, b)
export function generatePyraminxScramble(length = 12): string {
  const mainMoves = ['U', 'L', 'R', 'B'];
  const tips = ['u', 'l', 'r', 'b'];
  const modifiers = ['', "'"];
  const scramble: string[] = [];

  let lastMove = -1;
  for (let i = 0; i < length; i++) {
    let moveIdx: number;
    do {
      moveIdx = secureRandomInt(mainMoves.length);
    } while (moveIdx === lastMove);
    lastMove = moveIdx;

    const mod = modifiers[secureRandomInt(modifiers.length)];
    scramble.push(mainMoves[moveIdx] + mod);
  }

  // Randomly add tip turns (~60% chance per tip)
  tips.forEach((tip) => {
    if (secureRandomInt(10) >= 4) {
      const mod = modifiers[secureRandomInt(modifiers.length)];
      scramble.push(tip + mod);
    }
  });

  return scramble.join(' ');
}

// Skewb scrambler: Corner turns (U, L, R, B)
export function generateSkewbScramble(length = 11): string {
  const moves = ['U', 'L', 'R', 'B'];
  const modifiers = ['', "'"];
  const scramble: string[] = [];

  let lastMove = -1;
  for (let i = 0; i < length; i++) {
    let moveIdx: number;
    do {
      moveIdx = secureRandomInt(moves.length);
    } while (moveIdx === lastMove);
    lastMove = moveIdx;

    const mod = modifiers[secureRandomInt(modifiers.length)];
    scramble.push(moves[moveIdx] + mod);
  }

  return scramble.join(' ');
}

// Megaminx scrambler: Pochmann notation sequences (R++, R--, D++, D--, U, U')
export function generateMegaminxScramble(length = 20): string {
  const moves = ['R++', 'R--', 'D++', 'D--', 'U', "U'"];
  const scramble: string[] = [];

  let lastMove = '';
  for (let i = 0; i < length; i++) {
    let move: string;
    do {
      move = moves[secureRandomInt(moves.length)];
    } while (move === lastMove);
    lastMove = move;
    scramble.push(move);
  }

  return scramble.join(' ');
}

// Unified scramble generator based on shape ID
export function generateScrambleForShape(shape: PuzzleShapeId): string {
  switch (shape) {
    case 'cube3x3':
      return generateCubeScramble(20);
    case 'pyraminx':
      return generatePyraminxScramble(14);
    case 'megaminx':
      return generateMegaminxScramble(22);
    case 'skewb':
      return generateSkewbScramble(12);
    case 'mirror':
      return generateCubeScramble(20); // Mirror cube uses 3x3 layer cuts
    default:
      return generateCubeScramble(20);
  }
}

// Legacy aliases for backward compatibility
export const generateScramble = generateCubeScramble;

// Parses standard 3x3 notation like R U2 F' to engine moves
export function parseScramble(scrambleStr: string): { axis: 'x'|'y'|'z', slice: number, dir: 1|-1 }[] {
  const moves: { axis: 'x'|'y'|'z', slice: number, dir: 1|-1 }[] = [];
  const parts = scrambleStr.trim().split(/\s+/);

  for (const part of parts) {
    if (!part) continue;
    
    const face = part[0].toUpperCase();
    const modifier = part.length > 1 ? part[1] : '';
    
    let axis: 'x'|'y'|'z' = 'x';
    let slice = 0;
    let baseDir: 1|-1 = 1;

    switch (face) {
      case 'R': axis = 'x'; slice = 1; baseDir = -1; break;
      case 'L': axis = 'x'; slice = -1; baseDir = 1; break;
      case 'U': axis = 'y'; slice = 1; baseDir = -1; break;
      case 'D': axis = 'y'; slice = -1; baseDir = 1; break;
      case 'F': axis = 'z'; slice = 1; baseDir = -1; break;
      case 'B': axis = 'z'; slice = -1; baseDir = 1; break;
      default: continue;
    }

    let count = 1;
    let finalDir = baseDir;

    if (modifier === "'") {
      finalDir = (baseDir * -1) as 1|-1;
    } else if (modifier === '2') {
      count = 2;
    }

    for (let i = 0; i < count; i++) {
      moves.push({ axis, slice, dir: finalDir });
    }
  }

  return moves;
}
