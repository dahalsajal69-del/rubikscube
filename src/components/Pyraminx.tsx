import React, { useRef, useMemo, useState, useEffect } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useStore } from '../store';
import { useGameStore } from '../stores/gameStore';
import { createSkinMaterials } from '../utils/skinMaterials';
import { playTwistSound } from '../utils/sound';
import { gestureLock } from '../utils/gestureLock';

const SWIPE_THRESHOLD_PX = 14;

// Regular tetrahedron vertices at radius R = 2.05
const R = 2.05;
const V0 = new THREE.Vector3(0, 1, 0).multiplyScalar(R); // Top (U)
const V1 = new THREE.Vector3(-Math.sqrt(6) / 3, -1 / 3, Math.sqrt(2) / 3).multiplyScalar(R); // Left (L)
const V2 = new THREE.Vector3(Math.sqrt(6) / 3, -1 / 3, Math.sqrt(2) / 3).multiplyScalar(R); // Right (R)
const V3 = new THREE.Vector3(0, -1 / 3, -2 * Math.sqrt(2) / 3).multiplyScalar(R); // Back (B)

const VERTICES = [V0, V1, V2, V3];
const VERTEX_AXES = VERTICES.map((v) => v.clone().normalize());

// The 4 faces of the tetrahedron (each opposite to vertex fIdx, oriented CCW from outside):
// Face 0 (opposite V3 - Front): [0, 1, 2]
// Face 1 (opposite V1 - Right-Back): [0, 2, 3]
// Face 2 (opposite V2 - Left-Back): [0, 3, 1]
// Face 3 (opposite V0 - Bottom): [1, 3, 2]
const FACE_TRIANGLES: { verts: [number, number, number]; colorIdx: number }[] = [
  { verts: [0, 1, 2], colorIdx: 0 }, // Red
  { verts: [0, 2, 3], colorIdx: 3 }, // Yellow
  { verts: [0, 3, 1], colorIdx: 5 }, // Blue
  { verts: [1, 3, 2], colorIdx: 4 }, // Green
];

interface StickerFacet {
  p1: THREE.Vector3;
  p2: THREE.Vector3;
  p3: THREE.Vector3;
  normal: THREE.Vector3;
  colorIdx: number;
}

interface PyraPieceDef {
  id: number;
  type: 'tip' | 'center' | 'edge';
  vertexIdx?: number;
  edgePair?: [number, number];
  initialCentroid: THREE.Vector3;
  stickers: StickerFacet[];
  bodyGeometry: THREE.BufferGeometry;
  stickerGeometries: { geo: THREE.BufferGeometry; colorIdx: number }[];
}

// Helper: shrinks a triangle slightly toward its centroid for clean sticker / bevel gaps
function shrinkTriangle(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  factor: number,
  normalOffset = 0
): [THREE.Vector3, THREE.Vector3, THREE.Vector3] {
  const center = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3);
  const normal = new THREE.Vector3()
    .subVectors(b, a)
    .cross(new THREE.Vector3().subVectors(c, a))
    .normalize();
  const offset = normal.multiplyScalar(normalOffset);

  return [
    center.clone().lerp(a, factor).add(offset),
    center.clone().lerp(b, factor).add(offset),
    center.clone().lerp(c, factor).add(offset),
  ];
}

// Builds a solid pyramidal/wedge BufferGeometry from outer sticker triangles and an inner core apex
function createPieceBodyGeometry(stickers: StickerFacet[], innerApex: THREE.Vector3): THREE.BufferGeometry {
  const positions: number[] = [];

  const pushTri = (v1: THREE.Vector3, v2: THREE.Vector3, v3: THREE.Vector3) => {
    positions.push(v1.x, v1.y, v1.z, v2.x, v2.y, v2.z, v3.x, v3.y, v3.z);
  };

  stickers.forEach((s) => {
    const [a, b, c] = shrinkTriangle(s.p1, s.p2, s.p3, 0.96, 0);
    // Outer cap
    pushTri(a, b, c);
    // Side walls to innerApex
    pushTri(a, innerApex, b);
    pushTri(b, innerApex, c);
    pushTri(c, innerApex, a);
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function createStickerGeometry(s: StickerFacet): THREE.BufferGeometry {
  const [a, b, c] = shrinkTriangle(s.p1, s.p2, s.p3, 0.84, 0.015);
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildPyraminxPieceDefs(): PyraPieceDef[] {
  // Map of piece key -> list of sticker facets
  const stickerMap = new Map<string, StickerFacet[]>();
  const addSticker = (key: string, facet: StickerFacet) => {
    if (!stickerMap.has(key)) stickerMap.set(key, []);
    stickerMap.get(key)!.push(facet);
  };

  // Subdivide each of the 4 tetrahedral faces into 9 equilateral sub-triangles
  FACE_TRIANGLES.forEach(({ verts: [iA, iB, iC], colorIdx }) => {
    const A = VERTICES[iA];
    const B = VERTICES[iB];
    const C = VERTICES[iC];

    const normal = new THREE.Vector3()
      .subVectors(B, A)
      .cross(new THREE.Vector3().subVectors(C, A))
      .normalize();

    // Grid point helper P(u, v) = A + (u/3)*(B - A) + (v/3)*(C - A) for u >= 0, v >= 0, u+v <= 3
    const pt = (u: number, v: number) => {
      return A.clone()
        .add(B.clone().sub(A).multiplyScalar(u / 3))
        .add(C.clone().sub(A).multiplyScalar(v / 3));
    };

    // 1. Three Corner Tips:
    // Tip iA: (0,0)-(1,0)-(0,1)
    addSticker(`tip-${iA}`, { p1: pt(0, 0), p2: pt(1, 0), p3: pt(0, 1), normal, colorIdx });
    // Tip iB: (2,0)-(3,0)-(2,1)
    addSticker(`tip-${iB}`, { p1: pt(2, 0), p2: pt(3, 0), p3: pt(2, 1), normal, colorIdx });
    // Tip iC: (0,2)-(1,2)-(0,3)
    addSticker(`tip-${iC}`, { p1: pt(0, 2), p2: pt(1, 2), p3: pt(0, 3), normal, colorIdx });

    // 2. Three Axial Centers (inverted inner triangles):
    // Center iA: (1,0)-(1,1)-(0,1)
    addSticker(`center-${iA}`, { p1: pt(1, 0), p2: pt(1, 1), p3: pt(0, 1), normal, colorIdx });
    // Center iB: (2,0)-(2,1)-(1,1)
    addSticker(`center-${iB}`, { p1: pt(2, 0), p2: pt(2, 1), p3: pt(1, 1), normal, colorIdx });
    // Center iC: (1,1)-(1,2)-(0,2)
    addSticker(`center-${iC}`, { p1: pt(1, 1), p2: pt(1, 2), p3: pt(0, 2), normal, colorIdx });

    // 3. Three Edges:
    const edgeKey = (x: number, y: number) => `edge-${Math.min(x, y)}-${Math.max(x, y)}`;
    // Edge AB: (1,0)-(2,0)-(1,1)
    addSticker(edgeKey(iA, iB), { p1: pt(1, 0), p2: pt(2, 0), p3: pt(1, 1), normal, colorIdx });
    // Edge BC: (1,1)-(2,1)-(1,2)
    addSticker(edgeKey(iB, iC), { p1: pt(1, 1), p2: pt(2, 1), p3: pt(1, 2), normal, colorIdx });
    // Edge CA: (0,1)-(1,1)-(0,2)
    addSticker(edgeKey(iC, iA), { p1: pt(0, 1), p2: pt(1, 1), p3: pt(0, 2), normal, colorIdx });
  });

  const defs: PyraPieceDef[] = [];
  let id = 0;

  // Build 4 Tips
  for (let v = 0; v < 4; v++) {
    const stickers = stickerMap.get(`tip-${v}`) || [];
    const innerApex = VERTICES[v].clone().multiplyScalar(0.66);
    const centroid = VERTICES[v].clone().multiplyScalar(0.78);
    defs.push({
      id: id++,
      type: 'tip',
      vertexIdx: v,
      initialCentroid: centroid,
      stickers,
      bodyGeometry: createPieceBodyGeometry(stickers, innerApex),
      stickerGeometries: stickers.map((s) => ({ geo: createStickerGeometry(s), colorIdx: s.colorIdx })),
    });
  }

  // Build 4 Axial Centers
  for (let v = 0; v < 4; v++) {
    const stickers = stickerMap.get(`center-${v}`) || [];
    const innerApex = VERTICES[v].clone().multiplyScalar(0.18);
    const centroid = VERTICES[v].clone().multiplyScalar(0.42);
    defs.push({
      id: id++,
      type: 'center',
      vertexIdx: v,
      initialCentroid: centroid,
      stickers,
      bodyGeometry: createPieceBodyGeometry(stickers, innerApex),
      stickerGeometries: stickers.map((s) => ({ geo: createStickerGeometry(s), colorIdx: s.colorIdx })),
    });
  }

  // Build 6 Edges
  const pairs: [number, number][] = [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
    [2, 3],
  ];
  pairs.forEach(([a, b]) => {
    const stickers = stickerMap.get(`edge-${a}-${b}`) || [];
    const mid = VERTICES[a].clone().add(VERTICES[b]).multiplyScalar(0.15);
    const centroid = VERTICES[a].clone().add(VERTICES[b]).multiplyScalar(0.33);
    defs.push({
      id: id++,
      type: 'edge',
      edgePair: [a, b],
      initialCentroid: centroid,
      stickers,
      bodyGeometry: createPieceBodyGeometry(stickers, mid),
      stickerGeometries: stickers.map((s) => ({ geo: createStickerGeometry(s), colorIdx: s.colorIdx })),
    });
  });

  return defs;
}

function checkPyraminxSolved(matrices: THREE.Matrix4[]): boolean {
  if (matrices.length === 0) return true;
  // In a Pyraminx, all 4 axial centers and tips/edges share the exact same global orientation when solved.
  const refRot = new THREE.Matrix4().extractRotation(matrices[0]);
  const invRef = refRot.clone().invert();

  for (let i = 0; i < matrices.length; i++) {
    const rel = new THREE.Matrix4().extractRotation(matrices[i]).premultiply(invRef);
    // Check if rel is close to identity matrix (trace = 3)
    const e = rel.elements;
    const trace = e[0] + e[5] + e[10];
    if (trace < 2.95) return false;
  }
  return true;
}

export function Pyraminx() {
  const { camera } = useThree();
  const recordMove = useStore((state) => state.recordMove);
  const setSolved = useStore((state) => state.setSolved);
  const isScrambling = useStore((state) => state.isScrambling);
  const currentScramble = useStore((state) => state.currentScramble);
  const resetSignal = useStore((state) => state.resetSignal);
  const currentSkinId = useGameStore((state) => state.currentSkin);

  const pieceDefs = useMemo(() => buildPyraminxPieceDefs(), []);
  const { materials6, coreMaterial } = useMemo(() => createSkinMaterials(currentSkinId), [currentSkinId]);

  const [matrices, setMatrices] = useState<THREE.Matrix4[]>(() =>
    pieceDefs.map(() => new THREE.Matrix4().identity())
  );
  const matricesRef = useRef(matrices);
  matricesRef.current = matrices;

  const groupRefs = useRef<(THREE.Group | null)[]>([]);

  // Reset matrices on store resetSignal
  useEffect(() => {
    if (!useStore.getState().isScrambling && useStore.getState().moveCount === 0) {
      activeTurn.current = null;
      scrambleQueueRef.current = [];
      const fresh = pieceDefs.map(() => new THREE.Matrix4().identity());
      setMatrices(fresh);
      matricesRef.current = fresh;
    }
  }, [resetSignal, pieceDefs]);

  const activeTurn = useRef<{
    axis: THREE.Vector3;
    angle: number;
    targetAngle: number;
    progress: number;
    affectedIds: number[];
  } | null>(null);

  const scrambleQueueRef = useRef<{ vertexIdx: number; dir: 1 | -1; tipOnly: boolean }[]>([]);

  const executeTurn = (vertexIdx: number, dir: 1 | -1, tipOnly = false) => {
    if (activeTurn.current) return;

    const axis = VERTEX_AXES[vertexIdx];
    const targetAngle = dir * ((2 * Math.PI) / 3); // 120 degrees

    // Determine which pieces are in this cut plane based on their current transformed centroid
    const threshold = tipOnly ? 1.15 : 0.15;
    const affected: number[] = [];

    pieceDefs.forEach((def, idx) => {
      const currentCentroid = def.initialCentroid.clone().applyMatrix4(matricesRef.current[idx]);
      if (currentCentroid.dot(axis) > threshold) {
        affected.push(def.id);
      }
    });

    activeTurn.current = {
      axis,
      angle: 0,
      targetAngle,
      progress: 0,
      affectedIds: affected,
    };
  };

  useFrame((_, delta) => {
    const turn = activeTurn.current;
    if (turn) {
      const scrambling = useStore.getState().isScrambling;
      const duration = scrambling ? 0.11 : 0.24;
      turn.progress = Math.min(turn.progress + delta / duration, 1.0);

      const ease = 1 - Math.pow(1 - turn.progress, 4);
      turn.angle = turn.targetAngle * ease;

      if (turn.progress >= 1.0) {
        playTwistSound(350);
        const rotMat = new THREE.Matrix4().makeRotationAxis(turn.axis, turn.targetAngle);

        const nextMatrices = matricesRef.current.map((m, idx) => {
          if (turn.affectedIds.includes(idx)) {
            return m.clone().premultiply(rotMat);
          }
          return m;
        });

        activeTurn.current = null;
        matricesRef.current = nextMatrices;
        setMatrices(nextMatrices);

        if (useStore.getState().isScrambling) {
          if (scrambleQueueRef.current.length > 0) {
            const nextMove = scrambleQueueRef.current.shift()!;
            executeTurn(nextMove.vertexIdx, nextMove.dir, nextMove.tipOnly);
          } else if (checkPyraminxSolved(nextMatrices)) {
            scrambleQueueRef.current.push(
              { vertexIdx: 0, dir: 1, tipOnly: false },
              { vertexIdx: 1, dir: -1, tipOnly: false }
            );
            const nextMove = scrambleQueueRef.current.shift()!;
            executeTurn(nextMove.vertexIdx, nextMove.dir, nextMove.tipOnly);
          } else {
            useStore.getState().markScrambleVerified();
          }
        } else {
          recordMove();
          const st = useStore.getState();
          if (st.scrambleVerified && st.moveCount > 0 && checkPyraminxSolved(nextMatrices)) {
            setSolved(true);
          }
        }
      }
    } else if (useStore.getState().isScrambling && scrambleQueueRef.current.length > 0) {
      const nextMove = scrambleQueueRef.current.shift()!;
      executeTurn(nextMove.vertexIdx, nextMove.dir, nextMove.tipOnly);
    }

    // Apply current + active turn matrices to each piece's Group
    const currentTurn = activeTurn.current;
    const liveRot = currentTurn
      ? new THREE.Matrix4().makeRotationAxis(currentTurn.axis, currentTurn.angle)
      : null;

    pieceDefs.forEach((def, idx) => {
      const grp = groupRefs.current[idx];
      if (!grp) return;
      const baseMat = matricesRef.current[idx];
      if (liveRot && currentTurn!.affectedIds.includes(def.id)) {
        grp.matrix.copy(baseMat).premultiply(liveRot);
      } else {
        grp.matrix.copy(baseMat);
      }
    });
  });

  // Enqueue deterministic scramble sequence
  useEffect(() => {
    if (isScrambling && currentScramble) {
      const fresh = pieceDefs.map(() => new THREE.Matrix4().identity());
      setMatrices(fresh);
      matricesRef.current = fresh;
      activeTurn.current = null;

      const moves = currentScramble.split(' ').filter(Boolean);
      const letterMap: Record<string, number> = {
        U: 0,
        u: 0,
        L: 1,
        l: 1,
        R: 2,
        r: 2,
        B: 3,
        b: 3,
      };

      scrambleQueueRef.current = moves.map((notation) => {
        const baseLetter = notation[0];
        const isPrime = notation.includes("'");
        const dir: 1 | -1 = isPrime ? 1 : -1;
        const tipOnly = baseLetter === baseLetter.toLowerCase();
        const vertexIdx = letterMap[baseLetter] ?? 0;
        return { vertexIdx, dir, tipOnly };
      });

      if (scrambleQueueRef.current.length === 0) {
        scrambleQueueRef.current = [
          { vertexIdx: 0, dir: 1, tipOnly: false },
          { vertexIdx: 1, dir: -1, tipOnly: false },
        ];
      }

      return () => {
        scrambleQueueRef.current = [];
      };
    } else {
      scrambleQueueRef.current = [];
    }
  }, [isScrambling, currentScramble, pieceDefs]);

  const dragRef = useRef<{
    pointerId: number;
    startPos: THREE.Vector2;
    pieceId: number;
    worldNormal: THREE.Vector3;
    active: boolean;
  } | null>(null);

  const cleanupWindowListenersRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const unsubMultiTouch = gestureLock.onMultiTouchCancel(() => {
      if (dragRef.current) {
        dragRef.current.active = false;
        dragRef.current = null;
      }
      if (cleanupWindowListenersRef.current) {
        cleanupWindowListenersRef.current();
        cleanupWindowListenersRef.current = null;
      }
    });

    return () => {
      unsubMultiTouch();
      if (cleanupWindowListenersRef.current) {
        cleanupWindowListenersRef.current();
        cleanupWindowListenersRef.current = null;
      }
    };
  }, []);

  const handlePointerDown = (e: any) => {
    if (gestureLock.getActivePointerCount() >= 2) return;

    const state = useStore.getState();
    const canFreePlay = !state.activeScrambleId && !state.isScrambling && !state.lastSolveSummary;
    const canVerifiedTurn = state.scrambleVerified && !state.isSolved && !state.isScrambling;
    if (activeTurn.current || (!canFreePlay && !canVerifiedTurn)) return;

    e.stopPropagation();

    let currentObj = e.object;
    while (currentObj && typeof currentObj.userData?.id !== 'number') {
      currentObj = currentObj.parent;
    }
    if (!currentObj) return;

    const normalMatrix = new THREE.Matrix3().getNormalMatrix(e.object.matrixWorld);
    const worldNormal = (e.face?.normal || new THREE.Vector3(0, 1, 0))
      .clone()
      .applyMatrix3(normalMatrix)
      .normalize();

    if (cleanupWindowListenersRef.current) {
      cleanupWindowListenersRef.current();
      cleanupWindowListenersRef.current = null;
    }

    const pointerId: number = e.pointerId;
    dragRef.current = {
      pointerId,
      startPos: new THREE.Vector2(e.clientX, e.clientY),
      pieceId: currentObj.userData.id,
      worldNormal,
      active: true,
    };

    const onWindowMove = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || !drag.active || ev.pointerId !== drag.pointerId) return;
      if (gestureLock.getActivePointerCount() >= 2) {
        drag.active = false;
        dragRef.current = null;
        cleanup();
        return;
      }

      const delta = new THREE.Vector2(ev.clientX, ev.clientY).sub(drag.startPos);
      if (delta.length() <= SWIPE_THRESHOLD_PX) return;

      drag.active = false;

      const def = pieceDefs[drag.pieceId];
      if (!def) return;

      const currentCentroid = def.initialCentroid.clone().applyMatrix4(matricesRef.current[drag.pieceId]);
      const normalizedDelta = new THREE.Vector2(delta.x, -delta.y).normalize();

      // If it's a tip, rotate that tip around its current vertex axis
      if (def.type === 'tip') {
        let bestVertex = 0;
        let maxDot = -Infinity;
        VERTEX_AXES.forEach((ax, idx) => {
          const d = currentCentroid.dot(ax);
          if (d > maxDot) {
            maxDot = d;
            bestVertex = idx;
          }
        });

        const axis = VERTEX_AXES[bestVertex];
        const tangent = new THREE.Vector3().crossVectors(axis, drag.worldNormal).normalize();
        const origin2D = currentCentroid.clone().project(camera);
        const end2D = currentCentroid.clone().add(tangent).project(camera);
        const projTangent = new THREE.Vector2(end2D.x - origin2D.x, end2D.y - origin2D.y).normalize();
        const dir: 1 | -1 = projTangent.dot(normalizedDelta) >= 0 ? 1 : -1;

        executeTurn(bestVertex, dir, true);
        return;
      }

      // Otherwise find which of the 4 vertex axes this piece belongs to and correlates best with the drag
      let bestVertex = 0;
      let bestScore = -1;
      let bestDir: 1 | -1 = 1;

      VERTEX_AXES.forEach((axis, idx) => {
        if (currentCentroid.dot(axis) <= 0.15) return;

        const tangent = new THREE.Vector3().crossVectors(axis, drag.worldNormal);
        if (tangent.lengthSq() < 0.01) return;
        tangent.normalize();

        const origin2D = currentCentroid.clone().project(camera);
        const end2D = currentCentroid.clone().add(tangent).project(camera);
        const projTangent = new THREE.Vector2(end2D.x - origin2D.x, end2D.y - origin2D.y).normalize();

        const score = Math.abs(projTangent.dot(normalizedDelta));
        if (score > bestScore) {
          bestScore = score;
          bestVertex = idx;
          bestDir = projTangent.dot(normalizedDelta) >= 0 ? 1 : -1;
        }
      });

      executeTurn(bestVertex, bestDir, false);
    };

    const onWindowUp = (ev: PointerEvent) => {
      if (dragRef.current && ev.pointerId === dragRef.current.pointerId) {
        dragRef.current.active = false;
        dragRef.current = null;
        cleanup();
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
      if (cleanupWindowListenersRef.current === cleanup) {
        cleanupWindowListenersRef.current = null;
      }
    };

    cleanupWindowListenersRef.current = cleanup;
    window.addEventListener('pointermove', onWindowMove, { passive: true });
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
  };

  return (
    <group onPointerDown={handlePointerDown}>
      {pieceDefs.map((def, idx) => (
        <group
          key={def.id}
          ref={(el) => {
            groupRefs.current[idx] = el;
          }}
          matrixAutoUpdate={false}
          userData={{ id: def.id }}
        >
          <mesh geometry={def.bodyGeometry} material={coreMaterial} />
          {def.stickerGeometries.map((st, sIdx) => (
            <mesh key={sIdx} geometry={st.geo} material={materials6[st.colorIdx]} />
          ))}
        </group>
      ))}
    </group>
  );
}
