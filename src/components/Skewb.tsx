import React, { useRef, useMemo, useState, useEffect } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useStore } from '../store';
import { useGameStore } from '../stores/gameStore';
import { createSkinMaterials } from '../utils/skinMaterials';
import { playTwistSound } from '../utils/sound';
import { gestureLock } from '../utils/gestureLock';

const SWIPE_THRESHOLD_PX = 14;

// Skewb cube half-size S = 1.38
const S = 1.38;

// 8 Corner vectors of the cube (used for piece placement and diagonal rotation axes)
const CORNER_SIGNS: [number, number, number][] = [
  [1, 1, 1],   // 0: UFR
  [-1, 1, 1],  // 1: UFL
  [1, -1, 1],  // 2: DFR
  [-1, -1, 1], // 3: DFL
  [1, 1, -1],  // 4: UBR
  [-1, 1, -1], // 5: UBL
  [1, -1, -1], // 6: DBR
  [-1, -1, -1],// 7: DBL
];

const CORNER_AXES = CORNER_SIGNS.map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize());

// 6 Cube faces: +X (0), -X (1), +Y (2), -Y (3), +Z (4), -Z (5)
const CUBE_FACES: {
  axis: 'x' | 'y' | 'z';
  sign: 1 | -1;
  colorIdx: number;
  normal: THREE.Vector3;
}[] = [
  { axis: 'x', sign: 1, colorIdx: 0, normal: new THREE.Vector3(1, 0, 0) },
  { axis: 'x', sign: -1, colorIdx: 1, normal: new THREE.Vector3(-1, 0, 0) },
  { axis: 'y', sign: 1, colorIdx: 2, normal: new THREE.Vector3(0, 1, 0) },
  { axis: 'y', sign: -1, colorIdx: 3, normal: new THREE.Vector3(0, -1, 0) },
  { axis: 'z', sign: 1, colorIdx: 4, normal: new THREE.Vector3(0, 0, 1) },
  { axis: 'z', sign: -1, colorIdx: 5, normal: new THREE.Vector3(0, 0, -1) },
];

interface SkewbPieceDef {
  id: number;
  type: 'center' | 'corner';
  initialCentroid: THREE.Vector3;
  bodyGeometry: THREE.BufferGeometry;
  stickers: { geo: THREE.BufferGeometry; colorIdx: number }[];
}

function shrinkPolygon(pts: THREE.Vector3[], factor: number, normal: THREE.Vector3, offset: number): THREE.Vector3[] {
  const center = new THREE.Vector3();
  pts.forEach((p) => center.add(p));
  center.divideScalar(pts.length);
  const shift = normal.clone().multiplyScalar(offset);
  return pts.map((p) => center.clone().lerp(p, factor).add(shift));
}

function buildSkewbPieceDefs(): SkewbPieceDef[] {
  const defs: SkewbPieceDef[] = [];
  let id = 0;

  // 1. Build 6 Diamond Center Pieces (one on each of the 6 cube faces)
  // On each face, the diamond connects the 4 edge midpoints of that square face.
  CUBE_FACES.forEach((face) => {
    const n = face.normal;
    // Find two orthogonal tangent axes u, v so (u x v) = n
    const u =
      face.axis === 'x'
        ? new THREE.Vector3(0, 1, 0)
        : face.axis === 'y'
        ? new THREE.Vector3(0, 0, 1)
        : new THREE.Vector3(1, 0, 0);
    const v = new THREE.Vector3().crossVectors(n, u).normalize();

    const faceCenter = n.clone().multiplyScalar(S);
    // 4 edge midpoints in CCW order around n
    const m0 = faceCenter.clone().add(u.clone().multiplyScalar(S));
    const m1 = faceCenter.clone().add(v.clone().multiplyScalar(S));
    const m2 = faceCenter.clone().add(u.clone().multiplyScalar(-S));
    const m3 = faceCenter.clone().add(v.clone().multiplyScalar(-S));

    const outerPts = shrinkPolygon([m0, m1, m2, m3], 0.96, n, 0);
    const innerApex = n.clone().multiplyScalar(0.15);

    const bodyPos: number[] = [];
    const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
      bodyPos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    };

    // Outer quad (2 triangles)
    pushTri(outerPts[0], outerPts[1], outerPts[2]);
    pushTri(outerPts[0], outerPts[2], outerPts[3]);
    // 4 side walls to innerApex
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      pushTri(outerPts[i], innerApex, outerPts[next]);
    }

    const bodyGeometry = new THREE.BufferGeometry();
    bodyGeometry.setAttribute('position', new THREE.Float32BufferAttribute(bodyPos, 3));
    bodyGeometry.computeVertexNormals();

    // Diamond sticker
    const stPts = shrinkPolygon([m0, m1, m2, m3], 0.85, n, 0.015);
    const stPos: number[] = [];
    stPos.push(
      stPts[0].x, stPts[0].y, stPts[0].z,
      stPts[1].x, stPts[1].y, stPts[1].z,
      stPts[2].x, stPts[2].y, stPts[2].z,
      stPts[0].x, stPts[0].y, stPts[0].z,
      stPts[2].x, stPts[2].y, stPts[2].z,
      stPts[3].x, stPts[3].y, stPts[3].z
    );
    const stGeo = new THREE.BufferGeometry();
    stGeo.setAttribute('position', new THREE.Float32BufferAttribute(stPos, 3));
    stGeo.computeVertexNormals();

    defs.push({
      id: id++,
      type: 'center',
      initialCentroid: n.clone().multiplyScalar(S * 0.75),
      bodyGeometry,
      stickers: [{ geo: stGeo, colorIdx: face.colorIdx }],
    });
  });

  // 2. Build 8 Three-Stickered Corner Pieces
  // Each corner (sx, sy, sz) has 3 right-triangle faces on the 3 cube faces meeting at that corner.
  CORNER_SIGNS.forEach(([sx, sy, sz]) => {
    const cornerPt = new THREE.Vector3(sx * S, sy * S, sz * S);
    const innerApex = new THREE.Vector3(sx * 0.25, sy * 0.25, sz * 0.25);

    // The 3 edge midpoints adjacent to this corner:
    const midX = new THREE.Vector3(0, sy * S, sz * S);
    const midY = new THREE.Vector3(sx * S, 0, sz * S);
    const midZ = new THREE.Vector3(sx * S, sy * S, 0);

    // The 3 triangular faces on the X, Y, Z planes:
    const triSpecs: { pts: [THREE.Vector3, THREE.Vector3, THREE.Vector3]; normal: THREE.Vector3; colorIdx: number }[] = [
      {
        // X-face (normal = (sx, 0, 0))
        pts: sx > 0 ? [cornerPt, midZ, midY] : [cornerPt, midY, midZ],
        normal: new THREE.Vector3(sx, 0, 0),
        colorIdx: sx > 0 ? 0 : 1,
      },
      {
        // Y-face (normal = (0, sy, 0))
        pts: sy > 0 ? [cornerPt, midX, midZ] : [cornerPt, midZ, midX],
        normal: new THREE.Vector3(0, sy, 0),
        colorIdx: sy > 0 ? 2 : 3,
      },
      {
        // Z-face (normal = (0, 0, sz))
        pts: sz > 0 ? [cornerPt, midY, midX] : [cornerPt, midX, midY],
        normal: new THREE.Vector3(0, 0, sz),
        colorIdx: sz > 0 ? 4 : 5,
      },
    ];

    const bodyPos: number[] = [];
    const stickers: { geo: THREE.BufferGeometry; colorIdx: number }[] = [];

    const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
      bodyPos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    };

    triSpecs.forEach((spec) => {
      const [p0, p1, p2] = shrinkPolygon(spec.pts, 0.96, spec.normal, 0);
      pushTri(p0, p1, p2);
      pushTri(p0, innerApex, p1);
      pushTri(p1, innerApex, p2);
      pushTri(p2, innerApex, p0);

      const [s0, s1, s2] = shrinkPolygon(spec.pts, 0.82, spec.normal, 0.015);
      const stGeo = new THREE.BufferGeometry();
      stGeo.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([s0.x, s0.y, s0.z, s1.x, s1.y, s1.z, s2.x, s2.y, s2.z], 3)
      );
      stGeo.computeVertexNormals();
      stickers.push({ geo: stGeo, colorIdx: spec.colorIdx });
    });

    const bodyGeometry = new THREE.BufferGeometry();
    bodyGeometry.setAttribute('position', new THREE.Float32BufferAttribute(bodyPos, 3));
    bodyGeometry.computeVertexNormals();

    defs.push({
      id: id++,
      type: 'corner',
      initialCentroid: new THREE.Vector3(sx * S * 0.65, sy * S * 0.65, sz * S * 0.65),
      bodyGeometry,
      stickers,
    });
  });

  return defs;
}

function checkSkewbSolved(matrices: THREE.Matrix4[]): boolean {
  if (matrices.length === 0) return true;
  // A Skewb is solved when all 14 pieces share the same global rotation matrix.
  const refRot = new THREE.Matrix4().extractRotation(matrices[0]);
  const invRef = refRot.clone().invert();

  for (let i = 1; i < matrices.length; i++) {
    const rel = new THREE.Matrix4().extractRotation(matrices[i]).premultiply(invRef);
    const e = rel.elements;
    const trace = e[0] + e[5] + e[10];
    if (trace < 2.95) return false;
  }
  return true;
}

export function Skewb() {
  const { camera } = useThree();
  const recordMove = useStore((state) => state.recordMove);
  const setSolved = useStore((state) => state.setSolved);
  const isScrambling = useStore((state) => state.isScrambling);
  const currentScramble = useStore((state) => state.currentScramble);
  const resetSignal = useStore((state) => state.resetSignal);
  const currentSkinId = useGameStore((state) => state.currentSkin);

  const pieceDefs = useMemo(() => buildSkewbPieceDefs(), []);
  const { materials6, coreMaterial } = useMemo(() => createSkinMaterials(currentSkinId), [currentSkinId]);

  const [matrices, setMatrices] = useState<THREE.Matrix4[]>(() =>
    pieceDefs.map(() => new THREE.Matrix4().identity())
  );
  const matricesRef = useRef(matrices);
  matricesRef.current = matrices;

  const groupRefs = useRef<(THREE.Group | null)[]>([]);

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

  const scrambleQueueRef = useRef<{ cornerIdx: number; dir: 1 | -1 }[]>([]);

  const executeTurn = (cornerAxisIdx: number, dir: 1 | -1) => {
    if (activeTurn.current) return;

    const axis = CORNER_AXES[cornerAxisIdx];
    const targetAngle = dir * ((2 * Math.PI) / 3); // 120 degrees

    // Deep-cut plane passes through origin: all pieces with dot(centroid, axis) > 0 rotate together
    const affected: number[] = [];
    pieceDefs.forEach((def, idx) => {
      const currentCentroid = def.initialCentroid.clone().applyMatrix4(matricesRef.current[idx]);
      if (currentCentroid.dot(axis) > 0.01) {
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
        playTwistSound(285);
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
            executeTurn(nextMove.cornerIdx, nextMove.dir);
          } else if (checkSkewbSolved(nextMatrices)) {
            scrambleQueueRef.current.push(
              { cornerIdx: 0, dir: 1 },
              { cornerIdx: 1, dir: -1 }
            );
            const nextMove = scrambleQueueRef.current.shift()!;
            executeTurn(nextMove.cornerIdx, nextMove.dir);
          } else {
            useStore.getState().markScrambleVerified();
          }
        } else {
          recordMove();
          const st = useStore.getState();
          if (st.scrambleVerified && st.moveCount > 0 && checkSkewbSolved(nextMatrices)) {
            setSolved(true);
          }
        }
      }
    } else if (useStore.getState().isScrambling && scrambleQueueRef.current.length > 0) {
      const nextMove = scrambleQueueRef.current.shift()!;
      executeTurn(nextMove.cornerIdx, nextMove.dir);
    }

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

  // Enqueue deterministic Skewb scramble
  useEffect(() => {
    if (isScrambling && currentScramble) {
      const fresh = pieceDefs.map(() => new THREE.Matrix4().identity());
      setMatrices(fresh);
      matricesRef.current = fresh;
      activeTurn.current = null;

      const moves = currentScramble.split(' ').filter(Boolean);
      const moveCornerMap: Record<string, number> = {
        U: 0, // UFR
        L: 1, // UFL
        R: 2, // DFR
        B: 4, // UBR
      };

      scrambleQueueRef.current = moves.map((notation) => {
        const letter = notation[0];
        const isPrime = notation.includes("'");
        const dir: 1 | -1 = isPrime ? 1 : -1;
        const cornerIdx = moveCornerMap[letter] ?? 0;
        return { cornerIdx, dir };
      });

      if (scrambleQueueRef.current.length === 0) {
        scrambleQueueRef.current = [
          { cornerIdx: 0, dir: 1 },
          { cornerIdx: 1, dir: -1 },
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

      const candidateIndices = [0, 1, 2, 4];
      let bestCornerIdx = 0;
      let bestScore = -1;
      let bestDir: 1 | -1 = 1;

      candidateIndices.forEach((cIdx) => {
        const axis = CORNER_AXES[cIdx];
        const sideSign = currentCentroid.dot(axis) >= 0 ? 1 : -1;

        const tangent = new THREE.Vector3().crossVectors(axis, drag.worldNormal);
        if (tangent.lengthSq() < 0.01) return;
        tangent.normalize();

        const origin2D = currentCentroid.clone().project(camera);
        const end2D = currentCentroid.clone().add(tangent).project(camera);
        const projTangent = new THREE.Vector2(end2D.x - origin2D.x, end2D.y - origin2D.y).normalize();

        const dot = projTangent.dot(normalizedDelta);
        const score = Math.abs(dot);
        if (score > bestScore) {
          bestScore = score;
          if (sideSign > 0) {
            bestCornerIdx = cIdx;
            bestDir = dot >= 0 ? 1 : -1;
          } else {
            const oppIdx = CORNER_AXES.findIndex((a) => a.dot(axis) < -0.99);
            bestCornerIdx = oppIdx >= 0 ? oppIdx : cIdx;
            bestDir = dot >= 0 ? -1 : 1;
          }
        }
      });

      executeTurn(bestCornerIdx, bestDir);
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
          {def.stickers.map((st, sIdx) => (
            <mesh key={sIdx} geometry={st.geo} material={materials6[st.colorIdx]} />
          ))}
        </group>
      ))}
    </group>
  );
}
