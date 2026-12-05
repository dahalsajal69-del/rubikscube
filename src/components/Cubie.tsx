import React, { useRef, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { useStore, CubieData } from '../store';
import { useGameStore } from '../stores/gameStore';
import { useTutorialStore } from '../stores/tutorialStore';
import { createSkinMaterials } from '../utils/skinMaterials';

const SHARED_HIGHLIGHT_EDGES = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.015, 1.015, 1.015));

export function Cubie({ data }: { data: CubieData }) {
  const groupRef = useRef<THREE.Group>(null);
  const highlightMatRef = useRef<THREE.LineBasicMaterial>(null);
  const { initialPosition } = data;
  const currentSkinId = useGameStore((state) => state.currentSkin);
  const currentShape = useGameStore((state) => state.currentShape);

  const isTutorialEnabled = useTutorialStore((s) => s.tutorialEnabledForSolve);
  const isTargetPiece = useTutorialStore((s) =>
    Boolean(s.activePlan?.targetCubieIds.includes(data.id))
  );
  const isSolved = useStore((s) => s.isSolved);
  const isScrambling = useStore((s) => s.isScrambling);
  const scrambleVerified = useStore((s) => s.scrambleVerified);

  const showHighlight =
    currentShape === 'cube3x3' &&
    isTutorialEnabled &&
    isTargetPiece &&
    scrambleVerified &&
    !isScrambling &&
    !isSolved;

  const { materials6, coreMaterial } = useMemo(() => {
    return createSkinMaterials(currentSkinId);
  }, [currentSkinId]);

  useFrame((state) => {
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

    if (highlightMatRef.current) {
      highlightMatRef.current.opacity = 0.68 + Math.sin(state.clock.elapsedTime * 5) * 0.25;
    }
  });

  return (
    <group ref={groupRef} matrixAutoUpdate={false} userData={{ id: data.id }}>
      {/* Core Plastic */}
      <RoundedBox args={[0.96, 0.96, 0.96]} radius={0.07} smoothness={4} material={coreMaterial} />

      {/* Tutorial Target Cubie Glowing Outline */}
      {showHighlight && (
        <lineSegments geometry={SHARED_HIGHLIGHT_EDGES} raycast={() => null}>
          <lineBasicMaterial
            ref={highlightMatRef}
            color="#fbbf24"
            transparent
            opacity={0.85}
          />
        </lineSegments>
      )}

      {/* Outer Beveled Stickers */}
      {initialPosition.x === 1 && (
        <RoundedBox
          args={[0.025, 0.83, 0.83]}
          radius={0.05}
          smoothness={4}
          position={[0.48, 0, 0]}
          material={materials6[0]}
        />
      )}
      {initialPosition.x === -1 && (
        <RoundedBox
          args={[0.025, 0.83, 0.83]}
          radius={0.05}
          smoothness={4}
          position={[-0.48, 0, 0]}
          material={materials6[1]}
        />
      )}
      {initialPosition.y === 1 && (
        <RoundedBox
          args={[0.83, 0.025, 0.83]}
          radius={0.05}
          smoothness={4}
          position={[0, 0.48, 0]}
          material={materials6[2]}
        />
      )}
      {initialPosition.y === -1 && (
        <RoundedBox
          args={[0.83, 0.025, 0.83]}
          radius={0.05}
          smoothness={4}
          position={[0, -0.48, 0]}
          material={materials6[3]}
        />
      )}
      {initialPosition.z === 1 && (
        <RoundedBox
          args={[0.83, 0.83, 0.025]}
          radius={0.05}
          smoothness={4}
          position={[0, 0, 0.48]}
          material={materials6[4]}
        />
      )}
      {initialPosition.z === -1 && (
        <RoundedBox
          args={[0.83, 0.83, 0.025]}
          radius={0.05}
          smoothness={4}
          position={[0, 0, -0.48]}
          material={materials6[5]}
        />
      )}
    </group>
  );
}
