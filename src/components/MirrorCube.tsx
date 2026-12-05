import React, { useRef, useMemo, useEffect } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { useStore, CubieData } from '../store';
import { useGameStore } from '../stores/gameStore';
import { createSkinMaterials } from '../utils/skinMaterials';
import { playTwistSound } from '../utils/sound';
import { gestureLock } from '../utils/gestureLock';

const SWIPE_THRESHOLD_PX = 14;

// Asymmetric layer dimensions for Mirror Cube
const LAYER_SIZES = {
  x: { [-1]: 0.62, [0]: 0.96, [1]: 1.38 },
  y: { [-1]: 0.58, [0]: 0.96, [1]: 1.42 },
  z: { [-1]: 0.68, [0]: 0.96, [1]: 1.32 },
};

function getPieceDimensions(ix: number, iy: number, iz: number): [number, number, number] {
  const sx = (LAYER_SIZES.x as any)[ix] || 0.96;
  const sy = (LAYER_SIZES.y as any)[iy] || 0.96;
  const sz = (LAYER_SIZES.z as any)[iz] || 0.96;
  return [sx - 0.04, sy - 0.04, sz - 0.04];
}

function getPieceOffset(ix: number, iy: number, iz: number): [number, number, number] {
  const cx = ix === -1 ? -1.17 : ix === 0 ? -0.38 : 0.79;
  const cy = iy === -1 ? -1.19 : iy === 0 ? -0.42 : 0.77;
  const cz = iz === -1 ? -1.14 : czHelper(iz);
  return [cx, cy, cz];
}

function czHelper(iz: number) {
  return iz === 0 ? -0.32 : 0.82;
}

function MirrorCubie({ data }: { data: CubieData }) {
  const groupRef = useRef<THREE.Group>(null);
  const { initialPosition } = data;
  const currentSkinId = useGameStore((state) => state.currentSkin);

  const [sx, sy, sz] = useMemo(() => {
    return getPieceDimensions(initialPosition.x, initialPosition.y, initialPosition.z);
  }, [initialPosition]);

  const [cx, cy, cz] = useMemo(() => {
    return getPieceOffset(initialPosition.x, initialPosition.y, initialPosition.z);
  }, [initialPosition]);

  const { mirrorCoreMaterial, mirrorPlateMaterial } = useMemo(() => {
    return createSkinMaterials(currentSkinId);
  }, [currentSkinId]);

  useFrame(() => {
    if (!groupRef.current) return;
    const activeRotation = useStore.getState().activeRotation;
    const currentMatrix = data.matrix.clone();

    if (activeRotation) {
      const pos = new THREE.Vector3().setFromMatrixPosition(currentMatrix);
      if (Math.round(pos[activeRotation.axis]) === activeRotation.slice) {
        const rotMatrix = new THREE.Matrix4();
        if (activeRotation.axis === 'x') rotMatrix.makeRotationX(activeRotation.angle);
        if (activeRotation.axis === 'y') rotMatrix.makeRotationY(activeRotation.angle);
        if (activeRotation.axis === 'z') rotMatrix.makeRotationZ(activeRotation.angle);
        currentMatrix.premultiply(rotMatrix);
      }
    }

    groupRef.current.matrix.copy(currentMatrix);
  });

  return (
    <group ref={groupRef} matrixAutoUpdate={false} userData={{ id: data.id }}>
      <group position={[cx - initialPosition.x, cy - initialPosition.y, cz - initialPosition.z]}>
        <RoundedBox args={[sx, sy, sz]} radius={0.035} smoothness={4} material={mirrorCoreMaterial}>
          {initialPosition.x === 1 && (
            <RoundedBox
              args={[0.02, sy * 0.88, sz * 0.88]}
              radius={0.01}
              smoothness={2}
              position={[sx / 2 + 0.005, 0, 0]}
              material={mirrorPlateMaterial}
            />
          )}
          {initialPosition.x === -1 && (
            <RoundedBox
              args={[0.02, sy * 0.88, sz * 0.88]}
              radius={0.01}
              smoothness={2}
              position={[-sx / 2 - 0.005, 0, 0]}
              material={mirrorPlateMaterial}
            />
          )}
          {initialPosition.y === 1 && (
            <RoundedBox
              args={[sx * 0.88, 0.02, sz * 0.88]}
              radius={0.01}
              smoothness={2}
              position={[0, sy / 2 + 0.005, 0]}
              material={mirrorPlateMaterial}
            />
          )}
          {initialPosition.y === -1 && (
            <RoundedBox
              args={[sx * 0.88, 0.02, sz * 0.88]}
              radius={0.01}
              smoothness={2}
              position={[0, -sy / 2 - 0.005, 0]}
              material={mirrorPlateMaterial}
            />
          )}
          {initialPosition.z === 1 && (
            <RoundedBox
              args={[sx * 0.88, sy * 0.88, 0.02]}
              radius={0.01}
              smoothness={2}
              position={[0, 0, sz / 2 + 0.005]}
              material={mirrorPlateMaterial}
            />
          )}
          {initialPosition.z === -1 && (
            <RoundedBox
              args={[sx * 0.88, sy * 0.88, 0.02]}
              radius={0.01}
              smoothness={2}
              position={[0, 0, -sz / 2 - 0.005]}
              material={mirrorPlateMaterial}
            />
          )}
        </RoundedBox>
      </group>
    </group>
  );
}

export function MirrorCube() {
  const cubies = useStore((state) => state.cubies);
  const startRotation = useStore((state) => state.startRotation);
  const updateRotationAngle = useStore((state) => state.updateRotationAngle);
  const finalizeRotation = useStore((state) => state.finalizeRotation);

  const { camera } = useThree();
  const animState = useRef({ active: false, time: 0, currentMoveId: '' });

  useFrame((_, delta) => {
    const activeRotation = useStore.getState().activeRotation;
    if (activeRotation) {
      const moveId = `${activeRotation.axis}-${activeRotation.slice}-${activeRotation.targetAngle}`;
      if (!animState.current.active || animState.current.currentMoveId !== moveId) {
        animState.current.active = true;
        animState.current.time = 0;
        animState.current.currentMoveId = moveId;
      }

      const isScrambling = useStore.getState().isScrambling;
      const duration = isScrambling ? 0.14 : 0.24;
      animState.current.time += delta;
      const progress = Math.min(animState.current.time / duration, 1.0);

      const easeProgress = isScrambling
        ? progress < 0.5
          ? 4 * progress * progress * progress
          : 1 - Math.pow(-2 * progress + 2, 3) / 2
        : 1 - Math.pow(1 - progress, 4);

      const newAngle = activeRotation.targetAngle * easeProgress;

      if (progress >= 1.0) {
        animState.current.active = false;
        updateRotationAngle(activeRotation.targetAngle);
        playTwistSound(330);
        finalizeRotation();
        if (useStore.getState().isScrambling) {
          useStore.getState().processQueue();
        }
      } else {
        updateRotationAngle(newAngle);
      }
    } else {
      animState.current.active = false;
    }
  });

  const dragRef = useRef<{
    pointerId: number;
    startPos: THREE.Vector2;
    normal: THREE.Vector3;
    cubieId: number;
    cubiePos: THREE.Vector3;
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
    if (state.activeRotation || (!canFreePlay && !canVerifiedTurn)) return;

    e.stopPropagation();

    let currentObj = e.object;
    while (currentObj && typeof currentObj.userData?.id !== 'number') {
      currentObj = currentObj.parent;
    }
    if (!currentObj) return;

    const cubieId = currentObj.userData.id;
    const cubieData = useStore.getState().cubies.find((c) => c.id === cubieId);
    if (!cubieData) return;

    const normalMatrix = new THREE.Matrix3().getNormalMatrix(e.object.matrixWorld);
    const worldNormal = (e.face?.normal || new THREE.Vector3(0, 1, 0))
      .clone()
      .applyMatrix3(normalMatrix)
      .normalize()
      .round();

    if (cleanupWindowListenersRef.current) {
      cleanupWindowListenersRef.current();
      cleanupWindowListenersRef.current = null;
    }

    const pointerId: number = e.pointerId;
    dragRef.current = {
      pointerId,
      startPos: new THREE.Vector2(e.clientX, e.clientY),
      normal: worldNormal,
      cubieId,
      cubiePos: new THREE.Vector3().setFromMatrixPosition(cubieData.matrix).round(),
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

      const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
      let bestAxis = '';
      let bestScore = -1;
      let direction = 1;

      axes.forEach((axis, index) => {
        if (Math.abs(axis.dot(drag.normal)) > 0.5) return;
        const origin = drag.cubiePos.clone().project(camera);
        const endpoint = drag.cubiePos.clone().add(axis).project(camera);
        const projected2D = new THREE.Vector2(endpoint.x - origin.x, endpoint.y - origin.y).normalize();
        const normalizedDelta = new THREE.Vector2(delta.x, -delta.y).normalize();
        const dot = projected2D.dot(normalizedDelta);

        if (Math.abs(dot) > bestScore) {
          bestScore = Math.abs(dot);
          bestAxis = ['x', 'y', 'z'][index];
          direction = Math.sign(dot);
        }
      });

      if (bestAxis) {
        const moveAxisVec = new THREE.Vector3();
        if (bestAxis === 'x') moveAxisVec.set(1, 0, 0);
        if (bestAxis === 'y') moveAxisVec.set(0, 1, 0);
        if (bestAxis === 'z') moveAxisVec.set(0, 0, 1);

        const rotAxisVec = drag.normal.clone().cross(moveAxisVec).round();
        let rotAxis: 'x' | 'y' | 'z' = 'x';
        let rotDir = 1;

        if (rotAxisVec.x !== 0) {
          rotAxis = 'x';
          rotDir = rotAxisVec.x;
        } else if (rotAxisVec.y !== 0) {
          rotAxis = 'y';
          rotDir = rotAxisVec.y;
        } else if (rotAxisVec.z !== 0) {
          rotAxis = 'z';
          rotDir = rotAxisVec.z;
        }

        rotDir *= direction;

        let slice = 0;
        if (rotAxis === 'x') slice = drag.cubiePos.x;
        if (rotAxis === 'y') slice = drag.cubiePos.y;
        if (rotAxis === 'z') slice = drag.cubiePos.z;

        startRotation(rotAxis, slice, rotDir as 1 | -1);
      }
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
      {cubies.map((cubie) => (
        <MirrorCubie key={cubie.id} data={cubie} />
      ))}
    </group>
  );
}
