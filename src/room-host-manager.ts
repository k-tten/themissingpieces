import {
    remove,
    ref,
    update,
    type DatabaseReference,
} from "firebase/database";
import { database } from "./firebase";
import type { NotificationKind } from "./notifications";
import {
    broadcastRoomEvent,
    respondToJoin,
} from "./peer-room-utils";
import { isRecord, type HostedRoomSession } from "./room-types";

// Elapsed time on the host's clock, so joiners can align their timers to it.
function elapsedSince(state: unknown): number | undefined {
    if (isRecord(state) && typeof state.startedAt === "number") {
        return Math.max(0, Date.now() - state.startedAt);
    }
    return undefined;
}
import { applyPieceUpdate, parsePieceUpdate, type PieceUpdate } from "./game-board";
import type { Peer } from "peerjs";

interface RoomHostCallbacks {
    showMessage: (message: string, kind?: "info" | "error") => void;
    notify: (message: string, kind?: NotificationKind) => void;
    render: () => void;
    onCursor: (id: string, name: string, x: number, y: number) => void;
    onCursorLeave: (id: string) => void;
    onPieceUpdate: (update: PieceUpdate) => void;
}

export interface RoomHostManager {
    readonly hostedRooms: Map<string, HostedRoomSession>;
    registerHostedRoom(
        roomId: string,
        peer: Peer,
        roomName: string,
        ownerName: string,
        password: string,
        maxPlayers: number,
        roomRef: DatabaseReference,
    ): void;
    startRoom(roomId: string): Promise<boolean>;
    completeRoom(roomId: string, elapsedMs: number, elapsedText: string): Promise<void>;
    deleteHostedRoom(roomId: string): Promise<void>;
    closeRoom(roomId: string): Promise<void>;
    setGameState(roomId: string, state: unknown): void;
    sendHostCursor(roomId: string, x: number, y: number): void;
    updatePiece(roomId: string, update: PieceUpdate): void;
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "An unexpected error occurred.";
}

export function createRoomHostManager(
    callbacks: RoomHostCallbacks,
): RoomHostManager {
    const hostedRooms = new Map<string, HostedRoomSession>();

    function updateHostedRoom(session: HostedRoomSession): void {
        const previousStatus = session.status;
        const playerCount = session.playerNames.size + 1;
        session.status = playerCount >= session.maxPlayers ? "full" : "open";

        const players: Record<string, string> = { host: session.ownerName };
        for (const [peerId, playerName] of session.playerNames) {
            players[`player_${peerId}`] = playerName;
        }

        void update(session.roomRef, {
            playerCount,
            players,
            status: session.status,
        }).catch((error: unknown) => {
            const message = `Could not update room details: ${errorMessage(error)}`;
            callbacks.showMessage(message, "error");
            callbacks.notify(message, "error");
        });

        if (previousStatus !== "full" && session.status === "full") {
            const message = `"${session.roomName}" is full.`;
            callbacks.notify(message, "success");
            broadcastRoomEvent(session, { type: "room-notification", message });
        } else if (previousStatus === "full" && session.status === "open") {
            const message = `"${session.roomName}" has an open spot again.`;
            callbacks.notify(message);
            broadcastRoomEvent(session, { type: "room-notification", message });
        }
    }

    function registerHostedRoom(
        roomId: string,
        peer: Peer,
        roomName: string,
        ownerName: string,
        password: string,
        maxPlayers: number,
        roomRef: DatabaseReference,
    ): void {
        const session: HostedRoomSession = {
            peer,
            roomName,
            ownerName,
            password,
            maxPlayers,
            roomRef,
            connections: new Map(),
            playerNames: new Map(),
            status: "open",
            started: false,
            completed: false,
            closing: false,
            members: new Set(),
        };
        hostedRooms.set(roomId, session);

        peer.on("connection", (connection) => {
            let accepted = false;
            connection.on("data", (data) => {
                if (session.closing) {
                    return;
                }
                if (accepted) {
                    if (isRecord(data) && data.type === "piece-update") {
                        const update = parsePieceUpdate(data.piece);
                        if (update && session.started && applyPieceUpdate(session.gameState, update)) {
                            broadcastRoomEvent(
                                session,
                                { type: "piece-update", piece: update },
                                connection.peer,
                            );
                            callbacks.onPieceUpdate(update);
                        }
                        return;
                    }
                    if (
                        isRecord(data) &&
                        data.type === "cursor" &&
                        typeof data.x === "number" &&
                        typeof data.y === "number" &&
                        Number.isFinite(data.x) &&
                        Number.isFinite(data.y)
                    ) {
                        const name = session.playerNames.get(connection.peer) || "Player";
                        broadcastRoomEvent(
                            session,
                            { type: "cursor", id: connection.peer, name, x: data.x, y: data.y },
                            connection.peer,
                        );
                        callbacks.onCursor(connection.peer, name, data.x, data.y);
                    }
                    return;
                }

                if (
                    !isRecord(data) ||
                    data.type !== "join-request" ||
                    data.roomId !== roomId
                ) {
                    respondToJoin(connection, false, "Invalid join request.");
                    return;
                }

                const playerUid =
                    typeof data.playerUid === "string" ? data.playerUid : "";
                const isReturningMember = playerUid !== "" && session.members.has(playerUid);

                if (session.started && !isReturningMember) {
                    respondToJoin(connection, false, "This game has already started.");
                    return;
                }

                if (session.password && data.password !== session.password) {
                    respondToJoin(connection, false, "That room password is incorrect.");
                    return;
                }

                if (session.connections.has(connection.peer)) {
                    respondToJoin(connection, false, "You are already connected to this room.");
                    return;
                }

                if (!isReturningMember && session.connections.size + 1 >= session.maxPlayers) {
                    respondToJoin(connection, false, "This room is full.");
                    return;
                }

                if (playerUid) {
                    session.members.add(playerUid);
                }
                accepted = true;
                session.connections.set(connection.peer, connection);
                const playerName =
                    typeof data.playerName === "string" && data.playerName.trim()
                        ? data.playerName.trim().slice(0, 50)
                        : "Guest";
                session.playerNames.set(connection.peer, playerName);
                const playerNames = [session.ownerName, ...session.playerNames.values()];
                connection.send({
                    type: "join-response",
                    accepted: true,
                    message: "Joined.",
                    players: playerNames,
                });
                const message = `${playerName} joined "${session.roomName}".`;
                callbacks.notify(message);
                broadcastRoomEvent(
                    session,
                    { type: "room-notification", message },
                    connection.peer,
                );
                broadcastRoomEvent(session, { type: "room-players", players: playerNames });
                if (session.started && session.gameState) {
                    connection.send({
                        type: "game-state",
                        state: session.gameState,
                        elapsedMs: elapsedSince(session.gameState),
                    });
                }
                updateHostedRoom(session);
                callbacks.render();
            });

            connection.on("close", () => {
                if (
                    !accepted ||
                    session.closing ||
                    session.connections.get(connection.peer) !== connection
                ) {
                    return;
                }

                session.connections.delete(connection.peer);
                broadcastRoomEvent(session, { type: "cursor-leave", id: connection.peer });
                callbacks.onCursorLeave(connection.peer);
                const playerName = session.playerNames.get(connection.peer) || "A player";
                session.playerNames.delete(connection.peer);
                const message = `${playerName} left "${session.roomName}".`;
                callbacks.notify(message);
                broadcastRoomEvent(session, { type: "room-notification", message });
                broadcastRoomEvent(session, {
                    type: "room-players",
                    players: [session.ownerName, ...session.playerNames.values()],
                });
                updateHostedRoom(session);
                callbacks.render();
            });
        });
    }

    async function startRoom(roomId: string): Promise<boolean> {
        const session = hostedRooms.get(roomId);
        if (!session || session.started) {
            return false;
        }

        session.started = true;
        try {
            await update(session.roomRef, { started: true });
            const message = `"${session.roomName}" has started.`;
            callbacks.notify(message, "success");
            broadcastRoomEvent(session, { type: "room-started", message });
            return true;
        } catch (error) {
            session.started = false;
            callbacks.notify(`Could not start the room: ${errorMessage(error)}`, "error");
            return false;
        }
    }

    async function completeRoom(roomId: string, elapsedMs: number, elapsedText: string): Promise<void> {
        const session = hostedRooms.get(roomId);
        if (!session || !session.started || session.completed) {
            return;
        }
        session.completed = true;
        try {
            await update(session.roomRef, { completed: true });
            const message = `"${session.roomName}" is complete! Time: ${elapsedText}`;
            callbacks.notify(message, "success");
            broadcastRoomEvent(session, { type: "room-completed", message, elapsedMs });
        } catch (error) {
            session.completed = false;
            callbacks.notify(`Could not complete the room: ${errorMessage(error)}`, "error");
        }
    }

    async function deleteHostedRoom(roomId: string): Promise<void> {
        const roomRef = ref(database, `rooms/${roomId}`);
        const session = hostedRooms.get(roomId);
        if (session) {
            session.closing = true;
        }

        try {
            await remove(roomRef);
            session?.peer.destroy();
            hostedRooms.delete(roomId);
            callbacks.render();
        } catch (error) {
            if (session) {
                session.closing = false;
            }
            throw error;
        }
    }

    async function closeRoom(roomId: string): Promise<void> {
        // peer.destroy() emits "disconnected", which re-enters here for a room already removed.
        const session = hostedRooms.get(roomId);
        if (!session || session.closing) {
            return;
        }

        try {
            await deleteHostedRoom(roomId);
            callbacks.showMessage("Your room has been closed.");
            callbacks.notify("Your room has been closed.");
        } catch (error) {
            const message = `Could not close the room: ${errorMessage(error)}`;
            callbacks.showMessage(message, "error");
            callbacks.notify(message, "error");
        }
    }

    function setGameState(roomId: string, state: unknown): void {
        const session = hostedRooms.get(roomId);
        if (!session) {
            return;
        }
        session.gameState = state;
        broadcastRoomEvent(session, {
            type: "game-state",
            state,
            elapsedMs: elapsedSince(state),
        });
    }

    function sendHostCursor(roomId: string, x: number, y: number): void {
        const session = hostedRooms.get(roomId);
        if (!session) {
            return;
        }
        broadcastRoomEvent(session, {
            type: "cursor",
            id: "host",
            name: session.ownerName,
            x,
            y,
        });
    }

    function updatePiece(roomId: string, update: PieceUpdate): void {
        const session = hostedRooms.get(roomId);
        if (session && applyPieceUpdate(session.gameState, update)) {
            broadcastRoomEvent(session, { type: "piece-update", piece: update });
        }
    }

    return {
        hostedRooms,
        registerHostedRoom,
        startRoom,
        completeRoom,
        deleteHostedRoom,
        closeRoom,
        setGameState,
        sendHostCursor,
        updatePiece,
    };
}
