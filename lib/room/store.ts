import { create } from "zustand";
import type { LobbySnapshot } from "@/lib/room/commands";

type RoomStore = {
  snapshot: LobbySnapshot | null;
  connection: "connecting" | "connected" | "degraded";
  setSnapshot: (snapshot: LobbySnapshot) => void;
  setConnection: (connection: RoomStore["connection"]) => void;
  clear: () => void;
};

export const useRoomStore = create<RoomStore>((set) => ({
  snapshot: null,
  connection: "connecting",
  setSnapshot: (snapshot) =>
    set((state) => (state.snapshot && state.snapshot.revision > snapshot.revision ? state : { snapshot })),
  setConnection: (connection) => set({ connection }),
  clear: () => set({ snapshot: null, connection: "connecting" }),
}));
