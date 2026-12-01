import type { User } from "firebase/auth";
import type { DatabaseReference } from "firebase/database";
import type { DataConnection, Peer } from "peerjs";

export interface RoomRecord {
    name: string;
    description?: string;
    image?: string;
    pieceColumns?: number;
    pieceRows?: number;
    ownerUid: string;
    ownerName: string;
    peerId: string;
    maxPlayers: number;
    playerCount: number;
    players?: Record<string, string>;
    passwordProtected?: boolean;
    referenceImage?: boolean;
    status: "open" | "full";
    started?: boolean;
    completed?: boolean;
    createdAt: number;
}

export interface LobbyRoom extends RoomRecord {
    id: string;
    description: string;
    players: Record<string, string>;
    passwordProtected: boolean;
    referenceImage: boolean;
    started: boolean;
    completed: boolean;
}
export interface HostedRoomSession {
    peer: Peer;
    roomName: string;
    ownerName: string;
    password: string;
    maxPlayers: number;
    roomRef: DatabaseReference;
    connections: Map<string, DataConnection>;
    playerNames: Map<string, string>;
    status: "open" | "full";
    started: boolean;
    completed: boolean;
    closing: boolean;
    members: Set<string>;
    gameState?: unknown;
}

export interface JoinedRoomSession {
    peer: Peer;
    connection: DataConnection;
    room: LobbyRoom;
    playerNames: string[];
}

export interface RoomCardState {
    currentUser: User | null;
    hostedRooms: ReadonlyMap<string, HostedRoomSession>;
    joinedRoom: JoinedRoomSession | null;
    showAllPlayers: boolean;
}

export interface RoomCardActions {
    closeRoom: (roomId: string) => void;
    startRoom: (roomId: string) => void;
    leaveRoom: () => void;
    joinRoom: (room: LobbyRoom) => void;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

export function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isRoomRecord(value: unknown): value is RoomRecord {
    if (!isRecord(value)) {
        return false;
    }

    const playersAreValid =
        value.players === undefined ||
        (isRecord(value.players) &&
            Object.values(value.players).every((name) => typeof name === "string"));

    return (
        typeof value.name === "string" &&
        (value.description === undefined || typeof value.description === "string") &&
        (value.image === undefined || typeof value.image === "string") &&
        typeof value.ownerUid === "string" &&
        typeof value.ownerName === "string" &&
        typeof value.peerId === "string" &&
        typeof value.maxPlayers === "number" &&
        typeof value.playerCount === "number" &&
        playersAreValid &&
        (value.passwordProtected === undefined ||
            typeof value.passwordProtected === "boolean") &&
        (value.referenceImage === undefined || typeof value.referenceImage === "boolean") &&
        (value.status === "open" || value.status === "full") &&
        (value.started === undefined || typeof value.started === "boolean") &&
        (value.completed === undefined || typeof value.completed === "boolean") &&
        typeof value.createdAt === "number"
    );
}

export function readRooms(value: unknown): LobbyRoom[] {
    if (!isRecord(value)) {
        return [];
    }

    return Object.entries(value)
        .filter((entry): entry is [string, RoomRecord] => isRoomRecord(entry[1]))
        .map(([id, room]) => ({
            id,
            ...room,
            description: room.description ?? "",
            players: room.players ?? { host: room.ownerName },
            passwordProtected: room.passwordProtected ?? false,
            referenceImage: room.referenceImage ?? false,
            started: room.started ?? false,
            completed: room.completed ?? false,
        }))
        .sort((first, second) => second.createdAt - first.createdAt);
}
