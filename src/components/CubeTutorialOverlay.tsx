import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useStore } from '../store';
import { useTutorialStore } from '../stores/tutorialStore';
import { MOVE_DEFS } from '../utils/cubeSolver';

const ARC_RADIUS = 1.08;
const ARC_HALF_SWEEP = 0.92; // radians (~105 deg total sweep)

function buildCurvedArrowGeometries(dir: 1 | -1) {
  const points: THREE.Vector3[] = [];
  const steps = 28;
  const startTheta = -dir * ARC_HALF_SWEEP;
  const endTheta = dir * (ARC_HALF_SWEEP - 0.16);

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const theta = startTheta + (endTheta - startTheta) * t;
    points.push(new THREE.Vector3(Math.cos(theta) * ARC_RADIUS, Math.sin(theta) * ARC_RADIUS, 0));
  }

  const curve = new THREE.CatmullRomCurve3(points);
  const tubeGeom = new THREE.TubeGeometry(curve, 32, 0.055, 12, false);
  const coneGeom = new THREE.ConeGeometry(0.145, 0.34, 16);

  const tipTheta = dir * ARC_HALF_SWEEP;
  const tipPos = new THREE.Vector3(
    Math.cos(tipTheta) * ARC_RADIUS,
    Math.sin(tipTheta) * ARC_RADIUS,
    0
  );
  // Tangent along increasing/decreasing theta: dir * (-sin, cos, 0)
  const tangent = new THREE.Vector3(
    -Math.sin(tipTheta) * dir,
    Math.cos(tipTheta) * dir,
    0
  ).normalize();
  const coneQuat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    tangent
  );

  return { tubeGeom, coneGeom, tipPos, coneQuat };
}

export function CubeTutorialOverlay() {
  const activePlan = useTutorialStore((s) => s.activePlan);
  const tutorialEnabled = useTutorialStore((s) => s.tutorialEnabledForSolve);
  const isSolved = useStore((s) => s.isSolved);
  const isScrambling = useStore((s) => s.isScrambling);
  const scrambleVerified = useStore((s) => s.scrambleVerified);
  const activeRotation = useStore((s) => s.activeRotation);

  const { camera } = useThree();
  const rootGroupRef = useRef<THREE.Group>(null);
  const spinnerRef = useRef<THREE.Group>(null);

  const nextToken =
    tutorialEnabled && scrambleVerified && !isSolved && !isScrambling && activePlan
      ? activePlan.moves[activePlan.currentIndex]
      : null;

  const moveDef = nextToken ? MOVE_DEFS[nextToken] : null;

  // Prebuild reusable geometries for CW (+1) and CCW (-1) arcs in local XY plane (Z = axis)
  const arrowCW = useMemo(() => buildCurvedArrowGeometries(1), []);
  const arrowCCW = useMemo(() => buildCurvedArrowGeometries(-1), []);
  const sliceBoxEdges = useMemo(
    () => new THREE.EdgesGeometry(new THREE.BoxGeometry(3.06, 3.06, 1.02)),
    []
  );
  const ringGeom = useMemo(() => new THREE.RingGeometry(1.01, 1.14, 48), []);

  useEffect(() => {
    return () => {
      arrowCW.tubeGeom.dispose();
      arrowCW.coneGeom.dispose();
      arrowCCW.tubeGeom.dispose();
      arrowCCW.coneGeom.dispose();
      sliceBoxEdges.dispose();
      ringGeom.dispose();
    };
  }, [arrowCW, arrowCCW, sliceBoxEdges, ringGeom]);

  // Basis quaternion mapping local Z -> axisVec and local (X,Y) -> (uVec, vVec) with u × v = axisVec
  const basisInfo = useMemo(() => {
    if (!moveDef) return null;
    const { axis, slice, dir } = moveDef;
    const axisVec = new THREE.Vector3(
      axis === 'x' ? 1 : 0,
      axis === 'y' ? 1 : 0,
      axis === 'z' ? 1 : 0
    );
    const uVec =
      axis === 'x'
        ? new THREE.Vector3(0, 1, 0)
        : axis === 'y'
        ? new THREE.Vector3(0, 0, 1)
        : new THREE.Vector3(1, 0, 0);
    const vVec =
      axis === 'x'
        ? new THREE.Vector3(0, 0, 1)
        : axis === 'y'
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(0, 1, 0);

    const basisMat = new THREE.Matrix4().makeBasis(uVec, vVec, axisVec);
    const basisQuat = new THREE.Quaternion().setFromRotationMatrix(basisMat);

    return {
      axisVec,
      uVec,
      vVec,
      basisQuat,
      slicePos: axisVec.clone().multiplyScalar(slice),
      faceCenterPos: axisVec.clone().multiplyScalar(slice * 1.66),
      dir,
    };
  }, [moveDef]);

  const currentAngleRef = useRef(0);

  useFrame((state, delta) => {
    if (!basisInfo || !spinnerRef.current || !rootGroupRef.current) return;

    const camU = camera.position.dot(basisInfo.uVec);
    const camV = camera.position.dot(basisInfo.vVec);
    const targetAngle = Math.atan2(camV, camU);

    // Smooth shortest-path angular interpolation toward camera-facing side of the slice
    let diff = targetAngle - currentAngleRef.current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    currentAngleRef.current += diff * (1 - Math.exp(-10 * delta));

    const pulse = 1 + Math.sin(state.clock.elapsedTime * 4.2) * 0.04;
    spinnerRef.current.rotation.z = currentAngleRef.current;
    spinnerRef.current.scale.setScalar(pulse);
  });

  if (!basisInfo || !nextToken || activeRotation) return null;

  const activeArrow = basisInfo.dir === 1 ? arrowCW : arrowCCW;

  return (
    <group ref={rootGroupRef}>
      {/* Glowing frame around the active turning slice */}
      <lineSegments
        position={basisInfo.slicePos}
        quaternion={basisInfo.basisQuat}
        geometry={sliceBoxEdges}
        raycast={() => null}
      >
        <lineBasicMaterial color="#818cf8" transparent opacity={0.65} />
      </lineSegments>

      {/* Subtle guide ring & curved 3D directional turn arrow outside the turning face */}
      <group position={basisInfo.faceCenterPos} quaternion={basisInfo.basisQuat}>
        <mesh geometry={ringGeom} raycast={() => null}>
          <meshBasicMaterial
            color="#6366f1"
            transparent
            opacity={0.14}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>

        <group ref={spinnerRef}>
          <mesh geometry={activeArrow.tubeGeom} raycast={() => null}>
            <meshStandardMaterial
              color="#f59e0b"
              emissive="#f59e0b"
              emissiveIntensity={0.85}
              roughness={0.25}
              metalness={0.15}
            />
          </mesh>
          <mesh
            geometry={activeArrow.coneGeom}
            position={activeArrow.tipPos}
            quaternion={activeArrow.coneQuat}
            raycast={() => null}
          >
            <meshStandardMaterial
              color="#fbbf24"
              emissive="#f59e0b"
              emissiveIntensity={0.95}
              roughness={0.2}
              metalness={0.15}
            />
          </mesh>
        </group>
      </group>
    </group>
  );
}
