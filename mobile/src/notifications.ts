import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import { api } from "./api/endpoints";

/** Push is the only notification channel (no email/SMS). Registration is best-effort and offline-safe. */
export function configureNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function registerForPush(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "افتراضى",
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    if (!Device.isDevice) return false;
    let permissions = await Notifications.getPermissionsAsync();
    if (permissions.status !== "granted")
      permissions = await Notifications.requestPermissionsAsync();
    if (permissions.status !== "granted") return false;
    const token = await Notifications.getExpoPushTokenAsync();
    if (!token?.data) return false;
    await api.registerDevice(Platform.OS, token.data);
    return true;
  } catch {
    // No Expo project id configured or offline: the app keeps working; push registers on a later login.
    return false;
  }
}
