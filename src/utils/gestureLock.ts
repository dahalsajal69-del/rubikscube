import * as THREE from 'three';

type CancelCallback = () => void;

class PuzzleGestureLock {
  private puzzleGroup: THREE.Group | null = null;
  private orbitControls: { enabled: boolean } | null = null;
  private lockedPointerId: number | null = null;
  private activePointers = new Set<number>();
  private multiTouchCancelCallbacks = new Set<CancelCallback>();

  setPuzzleGroup(group: THREE.Group | null) {
    this.puzzleGroup = group;
  }

  getPuzzleGroup(): THREE.Group | null {
    return this.puzzleGroup;
  }

  setOrbitControls(controls: { enabled: boolean } | null) {
    this.orbitControls = controls;
  }

  getOrbitControls(): { enabled: boolean } | null {
    return this.orbitControls;
  }

  getLockedPointerId(): number | null {
    return this.lockedPointerId;
  }

  getActivePointerCount(): number {
    return this.activePointers.size;
  }

  isLockedToPuzzle(): boolean {
    return this.lockedPointerId !== null;
  }

  registerPointerDown(pointerId: number): number {
    this.activePointers.add(pointerId);
    return this.activePointers.size;
  }

  registerPointerEnd(pointerId: number): number {
    this.activePointers.delete(pointerId);
    return this.activePointers.size;
  }

  lockForPuzzle(pointerId: number) {
    this.lockedPointerId = pointerId;
    if (this.orbitControls) {
      this.orbitControls.enabled = false;
    }
  }

  releaseForPuzzle(pointerId: number, allowOrbitAfter: boolean): boolean {
    if (this.lockedPointerId !== pointerId) {
      return false;
    }
    this.lockedPointerId = null;
    if (this.orbitControls) {
      this.orbitControls.enabled = allowOrbitAfter;
    }
    return true;
  }

  forceReleaseForMultiTouch(allowOrbitAfter: boolean) {
    this.lockedPointerId = null;
    if (this.orbitControls) {
      this.orbitControls.enabled = allowOrbitAfter;
    }
    this.multiTouchCancelCallbacks.forEach((cb) => {
      try {
        cb();
      } catch {}
    });
  }

  resetAll(allowOrbitAfter: boolean) {
    this.activePointers.clear();
    this.lockedPointerId = null;
    if (this.orbitControls) {
      this.orbitControls.enabled = allowOrbitAfter;
    }
  }

  onMultiTouchCancel(cb: CancelCallback): () => void {
    this.multiTouchCancelCallbacks.add(cb);
    return () => {
      this.multiTouchCancelCallbacks.delete(cb);
    };
  }
}

export const gestureLock = new PuzzleGestureLock();
