/* eslint-disable @typescript-eslint/no-var-requires */
// Keep test logs quiet and give WatermelonDB's LokiJS adapter the globals it expects in Node.
jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({
    remove: jest.fn(),
  })),
  getExpoPushTokenAsync: jest.fn(async () => ({
    data: "ExponentPushToken[test]",
  })),
  getPermissionsAsync: jest.fn(async () => ({ status: "granted" })),
  requestPermissionsAsync: jest.fn(async () => ({ status: "granted" })),
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

if (typeof globalThis.WebSocket === "undefined") {
  // LokiJS optionally uses WebSocket for incremental IndexedDB; Node 22+ ships one, older runners do not.
  globalThis.WebSocket = class {} as unknown as typeof WebSocket;
}

process.env.EXPO_PUBLIC_API_URL =
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:5080/api/v1";
