import type { DataConnection, Peer } from "peerjs";
import type { HostedRoomSession } from "./room-types";

export function waitForPeerId(peer: Peer): Promise<string> {
    return new Promise((resolve, reject) => {
        const timeout = window.setTimeout(() => {
            reject(new Error("PeerJS did not connect in time. Please try again."));
        }, 15000);

        peer.on("open", (id) => {
            window.clearTimeout(timeout);
            resolve(id);
        });
        peer.on("error", (error) => {
            window.clearTimeout(timeout);
            reject(error);
        });
    });
}

export function respondToJoin(
    connection: DataConnection,
    accepted: boolean,
    message: string,
): void {
    connection.send({ type: "join-response", accepted, message });
    if (!accepted) {
        window.setTimeout(() => connection.close(), 250);
    }
}

export function broadcastRoomEvent(
    session: HostedRoomSession,
    event: Record<string, unknown>,
    excludePeerId?: string,
): void {
    for (const [peerId, connection] of session.connections) {
        if (peerId === excludePeerId) {
            continue;
        }

        const result = connection.send(event);
        if (result instanceof Promise) {
            void result.catch((error: unknown) => {
                console.error("Could not send room event to a player:", error);
            });
        }
    }
}
