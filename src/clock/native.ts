import TcpSocket from "react-native-tcp-socket";
import { Connector, RawSocket } from "./tcp";

/** Opens the clock's TCP port with react-native-tcp-socket (a native module: needs a development build, not Expo Go). */
export const nativeConnector: Connector = (host, port, timeoutMs) =>
  new Promise<RawSocket>((resolve, reject) => {
    let settled = false;
    const socket = TcpSocket.createConnection({ host, port, connectTimeout: timeoutMs }, () => {
      settled = true;
      resolve(socket as unknown as RawSocket);
    });
    socket.on("error", (e: Error) => {
      if (!settled) {
        settled = true;
        reject(e);
      }
    });
  });
