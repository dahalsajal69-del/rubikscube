import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import { useGameStore } from '../stores/gameStore';

export async function requestNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    console.log("Local notifications are only fully supported on native platforms.");
    return true; // Mock true for web preview
  }
  
  try {
    const permStatus = await LocalNotifications.requestPermissions();
    return permStatus.display === 'granted';
  } catch (error) {
    console.error("Error requesting notification permissions:", error);
    return false;
  }
}

export async function scheduleRandomNotification() {
  const { settings } = useGameStore.getState();
  
  if (!settings.notificationsEnabled) {
    if (Capacitor.isNativePlatform()) {
      await LocalNotifications.cancel({ notifications: [{ id: 1 }] });
    }
    return;
  }

  if (!Capacitor.isNativePlatform()) {
    console.log("Mock scheduling notification for web.");
    return;
  }

  try {
    const permStatus = await LocalNotifications.checkPermissions();
    if (permStatus.display !== 'granted') return;

    // Clear existing notifications
    await LocalNotifications.cancel({ notifications: [{ id: 1 }] });

    // Schedule a new one for 1 to 24 hours from now
    const randomHours = Math.floor(Math.random() * 24) + 1;
    const scheduleTime = new Date(Date.now() + randomHours * 60 * 60 * 1000);
    
    const messages = [
      "Your cube is waiting! Come beat your best time ⏱️",
      "Ready for a quick solve? 🧩",
      "Don't lose your streak, solve a puzzle today!",
      "Can you beat your high score? Try now!"
    ];
    const randomMessage = messages[Math.floor(Math.random() * messages.length)];

    await LocalNotifications.schedule({
      notifications: [
        {
          title: "Rubik's Cube",
          body: randomMessage,
          id: 1,
          schedule: { at: scheduleTime },
          sound: undefined,
          attachments: null,
          actionTypeId: "",
          extra: null
        }
      ]
    });
  } catch (error) {
    console.error("Failed to schedule notification:", error);
  }
}
