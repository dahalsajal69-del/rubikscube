import * as THREE from 'three';

export interface SkinPaletteConfig {
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  transmission?: number;
  thickness?: number;
  ior?: number;
  colors6: string[]; // +X (R), -X (L), +Y (U), -Y (D), +Z (F), -Z (B)
  colors12: string[]; // 12 distinct colors for Megaminx
  coreColor: string;
  mirrorColor: string;
  mirrorPlateColor: string;
}

export const SKIN_CONFIGS: Record<string, SkinPaletteConfig> = {
  skin_classic: {
    metalness: 0.08,
    roughness: 0.18,
    clearcoat: 0.65,
    clearcoatRoughness: 0.1,
    colors6: ['#ef4444', '#f97316', '#f8fafc', '#eab308', '#22c55e', '#3b82f6'],
    colors12: [
      '#f8fafc', // White
      '#ef4444', // Red
      '#3b82f6', // Blue
      '#eab308', // Yellow
      '#a855f7', // Purple
      '#22c55e', // Green
      '#f97316', // Orange
      '#06b6d4', // Cyan
      '#ec4899', // Pink
      '#6366f1', // Indigo
      '#84cc16', // Lime
      '#f43f5e', // Rose
    ],
    coreColor: '#141417',
    mirrorColor: '#cbd5e1',
    mirrorPlateColor: '#f1f5f9',
  },
  skin_dark: {
    metalness: 0.35,
    roughness: 0.32,
    clearcoat: 0.25,
    clearcoatRoughness: 0.3,
    colors6: ['#b91c1c', '#c2410c', '#94a3b8', '#a16207', '#15803d', '#1d4ed8'],
    colors12: [
      '#cbd5e1', '#b91c1c', '#1d4ed8', '#a16207', '#7e22ce', '#15803d',
      '#c2410c', '#0e7490', '#be185d', '#4338ca', '#4d7c0f', '#9f1239',
    ],
    coreColor: '#070709',
    mirrorColor: '#475569',
    mirrorPlateColor: '#64748b',
  },
  skin_neon: {
    metalness: 0.75,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    colors6: ['#ff0055', '#ff8800', '#00f5ff', '#d4ff00', '#00ff66', '#3b44ff'],
    colors12: [
      '#00f5ff', '#ff0055', '#3b44ff', '#d4ff00', '#b829ff', '#00ff66',
      '#ff8800', '#00ffcc', '#ff1493', '#7b61ff', '#7fff00', '#ff3366',
    ],
    coreColor: '#090414',
    mirrorColor: '#38bdf8',
    mirrorPlateColor: '#7dd3fc',
  },
  skin_metallic: {
    metalness: 0.95,
    roughness: 0.16,
    clearcoat: 0.5,
    clearcoatRoughness: 0.15,
    colors6: ['#dc2626', '#ea580c', '#e2e8f0', '#eab308', '#16a34a', '#2563eb'],
    colors12: [
      '#e2e8f0', '#dc2626', '#2563eb', '#eab308', '#9333ea', '#16a34a',
      '#ea580c', '#0891b2', '#db2777', '#4f46e5', '#65a30d', '#e11d48',
    ],
    coreColor: '#222226',
    mirrorColor: '#fbbf24',
    mirrorPlateColor: '#fde68a',
  },
  skin_glass: {
    metalness: 0.1,
    roughness: 0.06,
    transmission: 0.85,
    thickness: 0.5,
    ior: 1.48,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    colors6: ['#ff3b30', '#ff9500', '#ffffff', '#ffcc00', '#4cd964', '#007aff'],
    colors12: [
      '#ffffff', '#ff3b30', '#007aff', '#ffcc00', '#af52de', '#4cd964',
      '#ff9500', '#5ac8fa', '#ff2d55', '#5856d6', '#34c759', '#ff375f',
    ],
    coreColor: '#27272a',
    mirrorColor: '#bae6fd',
    mirrorPlateColor: '#e0f2fe',
  },
};

export function createSkinMaterials(skinId: string) {
  const config = SKIN_CONFIGS[skinId] || SKIN_CONFIGS.skin_classic;

  const makeMat = (color: string, isCore = false) => {
    const params: THREE.MeshPhysicalMaterialParameters = {
      color,
      metalness: isCore ? Math.min(config.metalness, 0.3) : config.metalness,
      roughness: isCore ? Math.max(config.roughness, 0.35) : config.roughness,
      clearcoat: config.clearcoat,
      clearcoatRoughness: config.clearcoatRoughness,
    };

    if (config.transmission && !isCore) {
      params.transmission = config.transmission;
      params.thickness = config.thickness;
      params.ior = config.ior;
      params.transparent = true;
    }

    return new THREE.MeshPhysicalMaterial(params);
  };

  return {
    config,
    materials6: config.colors6.map(c => makeMat(c)),
    materials12: config.colors12.map(c => makeMat(c)),
    coreMaterial: makeMat(config.coreColor, true),
    mirrorCoreMaterial: new THREE.MeshPhysicalMaterial({
      color: config.mirrorColor,
      metalness: 0.96,
      roughness: 0.16,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      reflectivity: 1.0,
    }),
    mirrorPlateMaterial: new THREE.MeshPhysicalMaterial({
      color: config.mirrorPlateColor,
      metalness: 0.99,
      roughness: 0.07,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0,
    }),
  };
}
