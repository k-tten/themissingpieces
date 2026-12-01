const ROOM_NAME_STORAGE_KEY = "themissingpieces:last-room-name";

let lastRoomName = "";
let canPersistRoomName = true;

try {
    lastRoomName = window.localStorage.getItem(ROOM_NAME_STORAGE_KEY) ?? "";
} catch (error) {
    canPersistRoomName = false;
    console.warn("Could not load the saved room name:", error);
}

export function getLastRoomName(): string {
    return lastRoomName;
}

export function rememberRoomName(value: string): void {
    const name = value.trim();
    if (!name) {
        return;
    }

    lastRoomName = name;
    if (!canPersistRoomName) {
        return;
    }

    try {
        window.localStorage.setItem(ROOM_NAME_STORAGE_KEY, name);
    } catch (error) {
        canPersistRoomName = false;
        console.warn("Could not save the room name:", error);
    }
}
