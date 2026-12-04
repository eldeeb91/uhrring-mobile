import { PermissionsAndroid, Platform } from "react-native";
import { BleError, BleManager, Device, State, Subscription } from "react-native-ble-plx";
import { fromBase64, toBase64 } from "./base64";
import { BleConnection, BleOpener, RX_UUID, SERVICE_UUID, TX_UUID, pieceFor } from "./ble";

export interface FoundClock {
  /** The platform's identifier of the clock (a MAC address on Android, a per phone UUID on iOS). */
  id: string;
  name: string;
  rssi: number;
}

const CONNECT_MS = 20000;
const PAIR_MS = 60000; // a person may have to confirm the pairing the first time
let manager: BleManager | null = null;
const ble = (): BleManager => (manager ??= new BleManager());

async function allowed(): Promise<void> {
  if (Platform.OS !== "android") return;
  const sdk = Number(Platform.Version);
  const wanted =
    sdk >= 31
      ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const result = await PermissionsAndroid.requestMultiple(wanted);
  if (wanted.some((p) => result[p] !== PermissionsAndroid.RESULTS.GRANTED)) {
    throw new Error("Bluetooth permission was not given (Settings > Apps > UhrRing > Permissions)");
  }
}

async function poweredOn(): Promise<void> {
  const m = ble();
  const wait = (): Promise<State> =>
    new Promise((resolve) => {
      let sub: Subscription | undefined;
      let done = false;
      const finish = (s: State) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        sub?.remove();
        resolve(s);
      };
      const timer = setTimeout(() => finish(State.Unknown), 4000);
      sub = m.onStateChange((s) => {
        if (s !== State.Unknown && s !== State.Resetting) finish(s);
      }, true);
      if (done) sub.remove(); // the current state was reported before the subscription existed
    });
  const state = await wait();
  if (state === State.PoweredOn) return;
  if (state === State.Unauthorized) throw new Error("Bluetooth is not allowed for UhrRing (Settings > Privacy & Security > Bluetooth)");
  if (state === State.PoweredOff) throw new Error("Bluetooth is switched off");
  if (state === State.Unsupported) throw new Error("this phone has no Bluetooth LE");
  throw new Error("Bluetooth is not ready");
}

/** Clocks in Bluetooth range, strongest first. */
export async function scanClocks(scanMs = 6000): Promise<FoundClock[]> {
  await allowed();
  await poweredOn();
  const m = ble();
  const found = new Map<string, FoundClock>();
  await new Promise<void>((resolve, reject) => {
    const stop = () => {
      void m.stopDeviceScan();
      resolve();
    };
    const timer = setTimeout(stop, scanMs);
    void m.startDeviceScan([SERVICE_UUID], { allowDuplicates: false }, (error, device) => {
      if (error) {
        clearTimeout(timer);
        void m.stopDeviceScan();
        reject(new Error(error.message));
        return;
      }
      if (device) {
        found.set(device.id, { id: device.id, name: device.localName ?? device.name ?? "UhrRing", rssi: device.rssi ?? -100 });
      }
    });
  });
  return [...found.values()].sort((a, b) => b.rssi - a.rssi);
}

/** The error with what the platform said, so a failure can be understood from the screen alone. */
function describe(e: unknown): string {
  const b = e as Partial<BleError> | undefined;
  const parts = [b?.message ?? String(e)];
  if (b?.reason) parts.push(b.reason);
  const codes = [b?.errorCode != null && `ble ${b.errorCode}`, b?.attErrorCode != null && `att ${b.attErrorCode}`, b?.iosErrorCode != null && `ios ${b.iosErrorCode}`, b?.androidErrorCode != null && `android ${b.androidErrorCode}`].filter(Boolean);
  return codes.length ? `${parts.join(": ")} [${codes.join(", ")}]` : parts.join(": ");
}

/** The clock's characteristic needs an encrypted link: the first write is refused until the phone has paired (the system asks). */
function needsPairing(e: unknown): boolean {
  const b = e as Partial<BleError> | undefined;
  const code = b?.attErrorCode ?? b?.iosErrorCode ?? b?.androidErrorCode;
  if (code === 5 || code === 8 || code === 15) return true; // insufficient authentication, authorization, encryption
  return /insufficient|encrypt|authenticat|authoriz|pair/i.test(`${b?.message ?? ""} ${b?.reason ?? ""}`);
}

const PAIR_RETRY_MS = 1500;
const PAIR_TRIES = Math.ceil(PAIR_MS / PAIR_RETRY_MS);
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Opens the clock's GATT service with react-native-ble-plx (a native module: needs a real build, not Expo Go). */
export const bleOpener: BleOpener = async (deviceId, onData, onLost) => {
  await allowed();
  await poweredOn();
  const m = ble();
  const subs: Subscription[] = [];
  let finished = false;
  let wrote = false;
  const lost = (reason: string) => {
    if (!finished) {
      finished = true;
      onLost(reason);
    }
  };
  const release = () => {
    subs.forEach((s) => s.remove());
    subs.length = 0;
    void m.cancelDeviceConnection(deviceId).catch(() => undefined);
  };

  const open = async (): Promise<BleConnection> => {
    const device: Device = await m.connectToDevice(deviceId, { requestMTU: 247 });
    subs.push(m.onDeviceDisconnected(deviceId, () => lost("the clock went out of Bluetooth range or closed the connection")));
    await device.discoverAllServicesAndCharacteristics();
    // The clock's RX characteristic needs an encrypted link: the phone pairs ("Just Works", maybe one prompt) at the first write.
    subs.push(
      m.monitorCharacteristicForDevice(deviceId, SERVICE_UUID, TX_UUID, (error, characteristic) => {
        if (error) lost(describe(error));
        else if (characteristic?.value) onData(fromBase64(characteristic.value));
      }),
    );
    const mtu = (await m.requestMTUForDevice(deviceId, 247).catch(() => device)).mtu;
    return {
      piece: pieceFor(mtu),
      write: async (data, withResponse) => {
        const value = toBase64(data);
        for (let attempt = 1; ; attempt++) {
          try {
            if (withResponse) await m.writeCharacteristicWithResponseForDevice(deviceId, SERVICE_UUID, RX_UUID, value);
            else await m.writeCharacteristicWithoutResponseForDevice(deviceId, SERVICE_UUID, RX_UUID, value);
            wrote = true;
            return;
          } catch (e) {
            // Pairing happens while the first write is refused: wait for the person to accept it, then write again. A
            // first write that fails for an unnamed reason gets a few tries too (the phone's error text is not always clear).
            const limit = needsPairing(e) ? PAIR_TRIES : wrote ? 1 : 6;
            if (finished || attempt >= limit) throw new Error(describe(e));
            await pause(PAIR_RETRY_MS);
          }
        }
      },
      close: () => {
        finished = true;
        release();
      },
    };
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("no answer from the clock (in range? if the phone asked to pair, accept it)")), CONNECT_MS + PAIR_MS);
  });
  try {
    return await Promise.race([open(), expired]);
  } catch (e) {
    finished = true;
    release();
    throw new Error(describe(e));
  } finally {
    clearTimeout(timer);
  }
};
