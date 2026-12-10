import { useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import {
  SOCKET_EVENTS,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from "@ipl-quiz/shared";

export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

export type MatchSocketAuth =
  | { role: "admin"; matchId: string }
  | { role: "player"; rejoinToken: string; matchId: string }
  | { role: "projector"; matchCode: string; matchId?: string };

export type TypedMatchSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function useMatchSocket(auth: MatchSocketAuth | null) {
  const [socket, setSocket] = useState<TypedMatchSocket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [connectError, setConnectError] = useState<string | null>(null);

  const authKey = auth ? JSON.stringify(auth) : "";

  useEffect(() => {
    if (!authKey) {
      setStatus("disconnected");
      return;
    }

    const parsedAuth = JSON.parse(authKey) as MatchSocketAuth;
    setStatus("connecting");
    setConnectError(null);

    const s: TypedMatchSocket = io({
      autoConnect: true,
      withCredentials: true,
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      auth: parsedAuth,
    });

    setSocket(s);

    s.on("connect", () => {
      setStatus("connected");
      setConnectError(null);
    });

    s.io.on("reconnect_attempt", () => {
      setStatus("reconnecting");
    });

    s.io.on("reconnect", () => {
      setStatus("connected");
      if (parsedAuth.matchId) {
        s.emit(SOCKET_EVENTS.MATCH_RESYNC, { matchId: parsedAuth.matchId });
      }
    });

    s.on("disconnect", () => {
      setStatus("reconnecting");
    });

    s.on("connect_error", (err) => {
      setConnectError(err.message);
      setStatus("reconnecting");
    });

    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, [authKey]);

  return { socket, status, connectError };
}
