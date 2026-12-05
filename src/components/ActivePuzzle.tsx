import React from 'react';
import { useStore } from '../store';
import { useGameStore } from '../stores/gameStore';
import { Cube } from './Cube';
import { Pyraminx } from './Pyraminx';
import { Megaminx } from './Megaminx';
import { Skewb } from './Skewb';
import { MirrorCube } from './MirrorCube';

export function ActivePuzzle() {
  const currentShape = useGameStore(state => state.currentShape);

  switch (currentShape) {
    case 'pyraminx':
      return <Pyraminx />;
    case 'megaminx':
      return <Megaminx />;
    case 'skewb':
      return <Skewb />;
    case 'mirror':
      return <MirrorCube />;
    case 'cube3x3':
    default:
      return <Cube />;
  }
}
