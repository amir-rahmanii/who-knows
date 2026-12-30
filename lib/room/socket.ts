import ReconnectingWebSocket from "reconnecting-websocket";

export function createRoomSocket(url: string, onMessage: (event: MessageEvent) => void) {
  const socket = new ReconnectingWebSocket(url, [], {
    maxRetries: Infinity,
    minReconnectionDelay: 500,
    maxReconnectionDelay: 10_000,
  });
  socket.addEventListener("message", onMessage);
  return socket;
}
