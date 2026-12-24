import * as Location from "expo-location";

export interface UserLocation {
  lat: number;
  lng: number;
  accuracyM?: number | null;
}

/** Asks for foreground location permission (once) and returns the current position, or null if unavailable. */
export async function getCurrentLocation(): Promise<UserLocation | null> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== "granted") return null;
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracyM: position.coords.accuracy ?? null,
    };
  } catch {
    return null;
  }
}
