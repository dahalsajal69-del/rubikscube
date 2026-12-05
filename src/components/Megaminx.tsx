import React, { useRef, useMemo, useState, useEffect } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useStore } from '../store';
import { useGameStore } from '../stores/gameStore';
import { createSkinMaterials } from '../utils/skinMaterials';
import { playTwistSound } from '../utils/sound';
import { gestureLock } from '../utils/gestureLock';

const SWIPE_THRESHOLD_PX = 14;

// Golden Ratio
const PHI = (1 + Math.sqrt(5)) / 2;

// 12 Face Normals of a regular dodecahedron
const RAW_NORMALS: [number, number, number][] = [
  [0, 1, PHI],   // 0
  [0, 1, -PHI],  // 1
  [0, -1, PHI],  // 2
  [0, -1, -PHI], // 3
  [1, PHI, 0],   // 4
  [1, -PHI, 0],  // 5
  [-1, PHI, 0],  // 6
  [-1, -PHI, 0], // 7
  [PHI, 0, 1],   // 8
  [PHI, 0, -1],  // 9
  [-PHI, 0, 1],  // 10
  [-PHI, 0, -1], // 11
];

const FACE_NORMALS = RAW_NORMALS.map((n) => new THREE.Vector3(...n).normalize());
const FACE_DIST = 1.65;

interface MegaFacetDef {
  id: number;
  faceIndex: number;
  type: 'center' | 'edge' | 'corner';
  initialCentroid: THREE.Vector3;
  bodyGeometry: THREE.BufferGeometry;
  stickerGeometry: THREE.BufferGeometry;
}

function createExtrudedPolygonBuffers(
  polyPts: THREE.Vector3[],
  normal: THREE.Vector3,
  depth: number,
  stickerScale: number
): { bodyGeometry: THREE.BufferGeometry; stickerGeometry: THREE.BufferGeometry; centroid: THREE.Vector3 } {
  const center = new THREE.Vector3();
  polyPts.forEach((p) => center.add(p));
  center.divideScalar(polyPts.length);

  // Shrink slightly for bevel gap
  const outerPts = polyPts.map((p) => center.clone().lerp(p, 0.94));
  const innerPts = outerPts.map((p) => p.clone().addScaledVector(normal, -depth));

  const bodyPos: number[] = [];
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    bodyPos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  // Fan triangulation for outer & inner caps
  for (let i = 1; i < outerPts.length - 1; i++) {
    pushTri(outerPts[0], outerPts[i], outerPts[i + 1]);
    pushTri(innerPts[0], innerPts[i + 1], innerPts[i]);
  }
  // Side walls
  for (let i = 0; i < outerPts.length; i++) {
    const next = (i + 1) % outerPts.length;
    pushTri(outerPts[i], innerPts[i], outerPts[next]);
    pushTri(outerPts[next], innerPts[i], innerPts[next]);
  }

  const bodyGeometry = new THREE.BufferGeometry();
  bodyGeometry.setAttribute('position', new THREE.Float32BufferAttribute(bodyPos, 3));
  bodyGeometry.computeVertexNormals();

  // Sticker polygon slightly raised above outer surface
  const stPts = polyPts.map((p) => center.clone().lerp(p, stickerScale).addScaledVector(normal, 0.014));
  const stPos: number[] = [];
  for (let i = 1; i < stPts.length - 1; i++) {
    stPos.push(
      stPts[0].x, stPts[0].y, stPts[0].z,
      stPts[i].x, stPts[i].y, stPts[i].z,
      stPts[i + 1].x, stPts[i + 1].y, stPts[i + 1].z
    );
  }
  const stickerGeometry = new THREE.BufferGeometry();
  stickerGeometry.setAttribute('position', new THREE.Float32BufferAttribute(stPos, 3));
  stickerGeometry.computeVertexNormals();

  return { bodyGeometry, stickerGeometry, centroid: center };
}

function buildMegaminxDefs(): MegaFacetDef[] {
  const defs: MegaFacetDef[] = [];
  let id = 0;

  const R_OUTER = 1.05; // Outer pentagon radius on each face
  const R_INNER = 0.44; // Inner center pentagon radius

  FACE_NORMALS.forEach((norm, fIdx) => {
    const faceOrigin = norm.clone().multiplyScalar(FACE_DIST);
    const refUp = Math.abs(norm.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(refUp, norm).normalize();
    const v = new THREE.Vector3().crossVectors(norm, u).normalize();

    const ptOnFace = (radius: number, angleIdx: number) => {
      const theta = (angleIdx * 2 * Math.PI) / 5;
      return faceOrigin
        .clone()
        .addScaledVector(u, Math.cos(theta) * radius)
        .addScaledVector(v, Math.sin(theta) * radius);
    };

    // 5 Inner pentagon vertices C0..C4 and 5 Outer pentagon vertices V0..V4
    const C = [0, 1, 2, 3, 4].map((i) => ptOnFace(R_INNER, i));
    const V = [0, 1, 2, 3, 4].map((i) => ptOnFace(R_OUTER, i));

    // Midpoints along outer edges and rays from C to outer edges
    // For each edge i -> (i+1)%5, split outer edge at 1/3 and 2/3 so corners are kites and edges are quadrilaterals!
    const E1 = [0, 1, 2, 3, 4].map((i) => V[i].clone().lerp(V[(i + 1) % 5], 0.3));
    const E2 = [0, 1, 2, 3, 4].map((i) => V[i].clone().lerp(V[(i + 1) % 5], 0.7));

    // 1. Pentagonal Center Piece (C0, C1, C2, C3, C4)
    const centerBuffers = createExtrudedPolygonBuffers(C, norm, 0.28, 0.85);
    defs.push({
      id: id++,
      faceIndex: fIdx,
      type: 'center',
      initialCentroid: centerBuffers.centroid,
      bodyGeometry: centerBuffers.bodyGeometry,
      stickerGeometry: centerBuffers.stickerGeometry,
    });

    // 2. Five Edge Facets: Quad [C[i], E1[i], E2[i], C[(i+1)%5]]
    for (let i = 0; i < 5; i++) {
      const next = (i + 1) % 5;
      const edgePoly = [C[i], E1[i], E2[i], C[next]];
      const edgeBuffers = createExtrudedPolygonBuffers(edgePoly, norm, 0.28, 0.82);
      defs.push({
        id: id++,
        faceIndex: fIdx,
        type: 'edge',
        initialCentroid: edgeBuffers.centroid,
        bodyGeometry: edgeBuffers.bodyGeometry,
        stickerGeometry: edgeBuffers.stickerGeometry,
      });
    }

    // 3. Five Corner Kite Facets: Quad [C[i], E2[(i+4)%5], V[i], E1[i]]
    for (let i = 0; i < 5; i++) {
      const prev = (i + 4) % 5;
      const cornerPoly = [C[i], E2[prev], V[i], E1[i]];
      const cornerBuffers = createExtrudedPolygonBuffers(cornerPoly, norm, 0.28, 0.82);
      defs.push({
        id: id++,
        faceIndex: fIdx,
        type: 'corner',
        initialCentroid: cornerBuffers.centroid,
        bodyGeometry: cornerBuffers.bodyGeometry,
        stickerGeometry: cornerBuffers.stickerGeometry,
      });
    }
  });

  return defs;
}

function checkMegaminxSolved(matrices: THREE.Matrix4[]): boolean {
  if (matrices.length === 0) return true;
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

export function Megaminx() {
  const { camera } = useThree();
  const recordMove = useStore((state) => state.recordMove);
  const setSolved = useStore((state) => state.setSolved);
  const isScrambling = useStore((state) => state.isScrambling);
  const currentScramble = useStore((state) => state.currentScramble);
  const resetSignal = useStore((state) => state.resetSignal);
  const currentSkinId = useGameStore((state) => state.currentSkin);

  const pieceDefs = useMemo(() => buildMegaminxDefs(), []);
  const { materials12, coreMaterial } = useMemo(() => createSkinMaterials(currentSkinId), [currentSkinId]);

  const coreDodecaGeo = useMemo(() => new THREE.DodecahedronGeometry(1.62, 0), []);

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

  const scrambleQueueRef = useRef<{ faceIdx: number; dir: 1 | -1 }[]>([]);

  const executeTurn = (faceIdx: number, dir: 1 | -1) => {
    if (activeTurn.current) return;

    const normal = FACE_NORMALS[faceIdx];
    const targetAngle = dir * ((2 * Math.PI) / 5); // 72 degrees

    const affected: number[] = [];
    pieceDefs.forEach((def, idx) => {
      const currentCentroid = def.initialCentroid.clone().applyMatrix4(matricesRef.current[idx]);
      if (currentCentroid.dot(normal) > 1.05) {
        affected.push(def.id);
      }
    });

    activeTurn.current = {
      axis: normal,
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
      const duration = scrambling ? 0.08 : 0.22;
      turn.progress = Math.min(turn.progress + delta / duration, 1.0);

      const ease = 1 - Math.pow(1 - turn.progress, 4);
      turn.angle = turn.targetAngle * ease;

      if (turn.progress >= 1.0) {
        playTwistSound(340);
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
            executeTurn(nextMove.faceIdx, nextMove.dir);
          } else if (checkMegaminxSolved(nextMatrices)) {
            scrambleQueueRef.current.push(
              { faceIdx: 0, dir: 1 },
              { faceIdx: 4, dir: -1 },
              { faceIdx: 8, dir: 1 }
            );
            const nextMove = scrambleQueueRef.current.shift()!;
            executeTurn(nextMove.faceIdx, nextMove.dir);
          } else {
            useStore.getState().markScrambleVerified();
          }
        } else {
          recordMove();
          const st = useStore.getState();
          if (st.scrambleVerified && st.moveCount > 0 && checkMegaminxSolved(nextMatrices)) {
            setSolved(true);
          }
        }
      }
    } else if (useStore.getState().isScrambling && scrambleQueueRef.current.length > 0) {
      const nextMove = scrambleQueueRef.current.shift()!;
      executeTurn(nextMove.faceIdx, nextMove.dir);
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

  // Enqueue deterministic Megaminx scramble across all 12 faces
  useEffect(() => {
    if (isScrambling && currentScramble) {
      const fresh = pieceDefs.map(() => new THREE.Matrix4().identity());
      setMatrices(fresh);
      matricesRef.current = fresh;
      activeTurn.current = null;

      const moves = currentScramble.split(' ').filter(Boolean);
      const tokenFaceOffset: Record<string, number> = {
        'R++': 8,
        'R--': 9,
        'D++': 5,
        'D--': 7,
        U: 4,
        "U'": 6,
      };

      const queued: { faceIdx: number; dir: 1 | -1 }[] = [];
      let lastFace = -1;

      moves.forEach((move, step) => {
        const baseOffset = tokenFaceOffset[move] ?? 0;
        let faceIdx = (baseOffset + step * 7) % 12;
        if (faceIdx === lastFace) {
          faceIdx = (faceIdx + 5) % 12;
        }
        lastFace = faceIdx;

        const dir: 1 | -1 = move.includes('++') || move === 'U' ? 1 : -1;
        const turns = move.includes('++') || move.includes('--') ? 2 : 1;
        for (let t = 0; t < turns; t++) {
          queued.push({ faceIdx, dir });
        }
      });

      if (queued.length === 0) {
        queued.push({ faceIdx: 0, dir: 1 }, { faceIdx: 4, dir: -1 });
      }

      scrambleQueueRef.current = queued;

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

    if (cleanupWindowListenersRef.current) {
      cleanupWindowListenersRef.current();
      cleanupWindowListenersRef.current = null;
    }

    const pointerId: number = e.pointerId;
    dragRef.current = {
      pointerId,
      startPos: new THREE.Vector2(e.clientX, e.clientY),
      pieceId: currentObj.userData.id,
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

      let bestFaceIdx = 0;
      let maxDot = -Infinity;
      FACE_NORMALS.forEach((norm, idx) => {
        const d = currentCentroid.dot(norm);
        if (d > maxDot) {
          maxDot = d;
          bestFaceIdx = idx;
        }
      });

      const faceNormal = FACE_NORMALS[bestFaceIdx];
      const faceCenter = faceNormal.clone().multiplyScalar(FACE_DIST);
      const radialVec = currentCentroid.clone().sub(faceCenter);

      let dir: 1 | -1 = delta.x >= 0 ? -1 : 1;
      if (radialVec.lengthSq() > 0.01) {
        const tangent3D = new THREE.Vector3().crossVectors(faceNormal, radialVec).normalize();
        const origin2D = currentCentroid.clone().project(camera);
        const end2D = currentCentroid.clone().add(tangent3D).project(camera);
        const projTangent = new THREE.Vector2(end2D.x - origin2D.x, end2D.y - origin2D.y).normalize();
        const normalizedDelta = new THREE.Vector2(delta.x, -delta.y).normalize();
        dir = projTangent.dot(normalizedDelta) >= 0 ? 1 : -1;
      }

      executeTurn(bestFaceIdx, dir);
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
      {/* Solid inner dodecahedron core so no gaps show during 72° turns */}
      <mesh geometry={coreDodecaGeo} material={coreMaterial} />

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
          <mesh geometry={def.stickerGeometry} material={materials12[def.faceIndex]} />
        </group>
      ))}
    </group>
  );
}
