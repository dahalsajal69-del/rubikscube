import { create } from 'zustand';

export type AppScreen = 'play' | 'stats' | 'shop' | 'settings';

const SCREEN_ORDER: Record<AppScreen, number> = {
  play: 0,
  stats: 1,
  shop: 2,
  settings: 3,
};

interface AppState {
  currentScreen: AppScreen;
  previousScreen: AppScreen | null;
  direction: number;
  setScreen: (screen: AppScreen) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  currentScreen: 'play',
  previousScreen: null,
  direction: 1,
  setScreen: (screen) => {
    const { currentScreen } = get();
    if (currentScreen === screen) return;
    const dir = SCREEN_ORDER[screen] >= SCREEN_ORDER[currentScreen] ? 1 : -1;
    set({
      previousScreen: currentScreen,
      currentScreen: screen,
      direction: dir,
    });
  },
}));
