import {
    onAuthStateChanged,
    signInWithPopup,
    signOut,
    type User,
} from "firebase/auth";
import {
    onDisconnect,
    onValue,
    push,
    remove,
    serverTimestamp,
    set,
    type DatabaseReference,
} from "firebase/database";
import { Peer, type DataConnection } from "peerjs";
import { auth, googleProvider, roomsRef } from "./firebase";
import { createStatusUi } from "./notifications";
import {
    applyPieceUpdate,
    createGameBoard,
    parsePieceUpdate,
    parsePuzzleState,
    parseScale,
    scramblePuzzle,
    type PuzzleState,
} from "./game-board";
import { launchConfetti } from "./confetti";
import { playSound } from "./sounds";

document.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).closest("button, .room-card")) {
        playSound("click");
    }
});
import { waitForPeerId } from "./peer-room-utils";
import { renderRoomCards } from "./room-cards";
import { getLastRoomName, rememberRoomName } from "./room-name-preferences";
import { createRoomHostManager, type RoomHostManager } from "./room-host-manager";
import {
    isRecord,
    isStringArray,
    readRooms,
    type JoinedRoomSession,
    type LobbyRoom,
} from "./room-types";

function requireElement<T extends HTMLElement>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (!element) {
        throw new Error(`Missing required page element: ${selector}`);
    }
    return element;
}

const signInButton = requireElement<HTMLButtonElement>("#sign-in-button");
const signOutButton = requireElement<HTMLButtonElement>("#sign-out-button");
const createRoomButton = requireElement<HTMLButtonElement>("#create-room-button");
const signedInUser = requireElement<HTMLSpanElement>("#signed-in-user");
const roomGrid = requireElement<HTMLDivElement>("#room-grid");
const roomCount = requireElement<HTMLSpanElement>("#room-count");
const appMessage = requireElement<HTMLParagraphElement>("#app-message");
const toastStack = requireElement<HTMLDivElement>("#toast-stack");
const { showMessage, notify } = createStatusUi(appMessage, toastStack);
const createRoomDialog = requireElement<HTMLDialogElement>("#create-room-dialog");
const createRoomForm = requireElement<HTMLFormElement>("#create-room-form");
const roomNameInput = requireElement<HTMLInputElement>("#room-name");
const roomDescriptionInput = requireElement<HTMLTextAreaElement>("#room-description");
const roomImageInput = requireElement<HTMLInputElement>("#room-image");
const imagePreview = requireElement<HTMLImageElement>("#image-preview-img");
const imagePreviewEmpty = requireElement<HTMLSpanElement>("#image-preview-empty");
const puzzleColumnsInput = requireElement<HTMLInputElement>("#puzzle-columns");
const puzzleRowsInput = requireElement<HTMLInputElement>("#puzzle-rows");
const puzzleTotal = requireElement<HTMLParagraphElement>("#puzzle-total");

function updatePuzzleTotal(): void {
    const total = Number(puzzleColumnsInput.value) * Number(puzzleRowsInput.value);
    puzzleTotal.textContent = Number.isFinite(total) ? `${total} pieces` : "";
}

function clearImagePreview(): void {
    if (imagePreview.src.startsWith("blob:")) {
        URL.revokeObjectURL(imagePreview.src);
    }
    imagePreview.removeAttribute("src");
    imagePreview.hidden = true;
    imagePreviewEmpty.hidden = false;
}

roomImageInput.addEventListener("change", () => {
    clearImagePreview();
    const file = roomImageInput.files?.[0];
    if (file?.type.startsWith("image/")) {
        imagePreview.src = URL.createObjectURL(file);
        imagePreview.hidden = false;
        imagePreviewEmpty.hidden = true;
    }
});
puzzleColumnsInput.addEventListener("input", updatePuzzleTotal);
puzzleRowsInput.addEventListener("input", updatePuzzleTotal);
createRoomForm.addEventListener("reset", () => {
    clearImagePreview();
    window.setTimeout(updatePuzzleTotal);
});
const roomPasswordInput = requireElement<HTMLInputElement>("#room-password");
const roomReferenceImageInput = requireElement<HTMLInputElement>("#room-reference-image");
const roomCapacityInput = requireElement<HTMLSelectElement>("#room-capacity");
const formError = requireElement<HTMLParagraphElement>("#form-error");
const submitCreateRoomButton = requireElement<HTMLButtonElement>("#submit-create-room");
const cancelCreateRoomButton = requireElement<HTMLButtonElement>("#cancel-create-room");
const joinRoomDialog = requireElement<HTMLDialogElement>("#join-room-dialog");
const joinRoomForm = requireElement<HTMLFormElement>("#join-room-form");
const joinRoomHeading = requireElement<HTMLHeadingElement>("#join-room-heading");
const joinRoomDescription = requireElement<HTMLParagraphElement>("#join-room-description");
const joinRoomPasswordLabel = requireElement<HTMLLabelElement>("#join-room-password-label");
const joinRoomPasswordInput = requireElement<HTMLInputElement>("#join-room-password");
const joinRoomError = requireElement<HTMLParagraphElement>("#join-room-error");
const cancelJoinRoomButton = requireElement<HTMLButtonElement>("#cancel-join-room");
const submitJoinRoomButton = requireElement<HTMLButtonElement>("#submit-join-room");
const leaveRoomWarning = requireElement<HTMLDialogElement>("#leave-room-warning");
const leaveRoomWarningMessage = requireElement<HTMLParagraphElement>(
    "#leave-room-warning-message",
);
const cancelLeaveRoomButton = requireElement<HTMLButtonElement>("#cancel-leave-room");
const confirmLeaveRoomButton = requireElement<HTMLButtonElement>("#confirm-leave-room");
const lobbySection = requireElement<HTMLElement>("#lobby");
const gameView = requireElement<HTMLElement>("#game-view");
const gameTitle = requireElement<HTMLHeadingElement>("#game-title");
const gameTimer = requireElement<HTMLElement>("#game-timer");

function formatElapsed(ms: number): string {
    const tenths = Math.max(0, Math.floor(ms / 100));
    const minutes = Math.floor(tenths / 600);
    const seconds = (tenths % 600) / 10;
    return `${minutes}:${seconds.toFixed(1).padStart(4, "0")}`;
}

let timerInterval: number | undefined;

const referenceButton = requireElement<HTMLButtonElement>("#reference-button");
const referencePopup = requireElement<HTMLElement>("#reference-popup");
const referencePopupImage = requireElement<HTMLImageElement>("#reference-popup-img");
let referencePinned = false;

function updateReferencePopup(hovering: boolean): void {
    referencePopup.hidden = !(referencePinned || hovering);
}

function setReferenceImage(src: string | null): void {
    referencePinned = false;
    referenceButton.setAttribute("aria-pressed", "false");
    referenceButton.hidden = !src;
    referencePopup.hidden = true;
    if (src) {
        referencePopupImage.src = src;
    } else {
        referencePopupImage.removeAttribute("src");
    }
}

referenceButton.addEventListener("mouseenter", () => updateReferencePopup(true));
referenceButton.addEventListener("mouseleave", () => updateReferencePopup(false));
referenceButton.addEventListener("click", () => {
    referencePinned = !referencePinned;
    referenceButton.setAttribute("aria-pressed", String(referencePinned));
    updateReferencePopup(referenceButton.matches(":hover"));
});

function updateTimer(): void {
    const puzzle = currentPuzzle;
    if (!puzzle || puzzle.startedAt === undefined) {
        gameTimer.textContent = formatElapsed(0);
        return;
    }
    gameTimer.textContent = formatElapsed(puzzle.completedMs ?? Date.now() - puzzle.startedAt);
    if (puzzle.completedMs !== undefined) {
        stopTimer();
    }
}

function stopTimer(): void {
    if (timerInterval !== undefined) {
        window.clearInterval(timerInterval);
        timerInterval = undefined;
    }
}

function startTimer(): void {
    stopTimer();
    updateTimer();
    if (currentPuzzle && currentPuzzle.completedMs === undefined) {
        timerInterval = window.setInterval(updateTimer, 100);
    }
}
const gameStage = requireElement<HTMLElement>("#game-stage");
const gamePieces = requireElement<HTMLElement>("#game-pieces");
const gameCursors = requireElement<HTMLElement>("#game-cursors");

let activeGameRoomId: string | null = null;
let currentPuzzle: PuzzleState | null = null;
let restoringGame = false;

const gameBoard = createGameBoard(
    gameStage,
    gamePieces,
    gameCursors,
    (x, y) => {
        const roomId = activeGameRoomId;
        if (!roomId) {
            return;
        }
        if (roomHost.hostedRooms.has(roomId)) {
            roomHost.sendHostCursor(roomId, x, y);
            return;
        }
        sendToHost({ type: "cursor", x, y });
    },
    (update) => {
        const roomId = activeGameRoomId;
        if (!roomId) {
            return;
        }
        if (roomHost.hostedRooms.has(roomId)) {
            roomHost.updatePiece(roomId, update);
            return;
        }
        sendToHost({ type: "piece-update", piece: update });
    },
    (justSolved) => {
        if (justSolved) {
            playSound("complete");
            launchConfetti();
        }
        const roomId = activeGameRoomId;
        if (roomId && roomHost.hostedRooms.has(roomId)) {
            const puzzle = currentPuzzle;
            if (!puzzle || puzzle.completedMs !== undefined) {
                return;
            }
            puzzle.completedMs = Date.now() - (puzzle.startedAt ?? Date.now());
            updateTimer();
            void roomHost.completeRoom(roomId, puzzle.completedMs, formatElapsed(puzzle.completedMs));
        }
    },
);

function sendToHost(message: Record<string, unknown>): void {
    const result = joinedRoom?.connection.send(message);
    if (result instanceof Promise) {
        void result.catch(() => undefined);
    }
}

function handleGameMessage(data: Record<string, unknown>): void {
    if (data.type === "piece-update") {
        const update = parsePieceUpdate(data.piece);
        if (update) {
            applyPieceUpdate(currentPuzzle, update);
            gameBoard.updatePiece(update);
        }
    } else if (data.type === "game-state") {
        const state = parsePuzzleState(data.state);
        if (state) {
            if (typeof data.elapsedMs === "number") {
                state.startedAt = Date.now() - data.elapsedMs;
            }
            currentPuzzle = state;
            if (activeGameRoomId) {
                gameBoard.setPuzzle(state);
                startTimer();
            }
        }
    } else if (
        data.type === "cursor" &&
        typeof data.id === "string" &&
        typeof data.name === "string" &&
        typeof data.x === "number" &&
        typeof data.y === "number"
    ) {
        if (activeGameRoomId) {
            gameBoard.setCursor(data.id, data.name, data.x, data.y);
        }
    } else if (data.type === "cursor-leave" && typeof data.id === "string") {
        gameBoard.removeCursor(data.id);
    }
}

const ACTIVE_GAME_KEY = "activeGame";

interface SavedGame {
    uid: string;
    roomId: string;
    password: string;
}

function readSavedGame(): SavedGame | null {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(ACTIVE_GAME_KEY) ?? "null");
        if (
            isRecord(value) &&
            typeof value.uid === "string" &&
            typeof value.roomId === "string" &&
            typeof value.password === "string"
        ) {
            return { uid: value.uid, roomId: value.roomId, password: value.password };
        }
    } catch {
        // Ignore corrupt saved data.
    }
    return null;
}

function clearSavedGame(): void {
    localStorage.removeItem(ACTIVE_GAME_KEY);
}

function tryRestoreGame(): void {
    const saved = readSavedGame();
    if (!saved || restoringGame || joinedRoom || activeGameRoomId || !lobbyRoomsLoaded) {
        return;
    }
    if (!currentUser) {
        return;
    }
    const room = lobbyRooms.find((candidate) => candidate.id === saved.roomId);
    if (currentUser.uid !== saved.uid || !room || !room.started) {
        clearSavedGame();
        return;
    }
    restoringGame = true;
    void joinRoom(room, saved.password, true).finally(() => {
        restoringGame = false;
    });
}

const DEFAULT_TITLE = "the missing pieces";

function updateTitle(): void {
    const room = activeGameRoomId
        ? lobbyRooms.find((candidate) => candidate.id === activeGameRoomId)
        : undefined;
    if (!room) {
        document.title = DEFAULT_TITLE;
        return;
    }
    const status = room.completed
        ? "Complete"
        : room.started
          ? "In progress"
          : room.status === "full"
            ? "Full"
            : "Open";
    document.title = `${room.name} - ${status} (${room.playerCount}/${room.maxPlayers})`;
}

function enterGame(room: LobbyRoom): void {
    activeGameRoomId = room.id;
    updateTitle();
    setReferenceImage(room.referenceImage ? (room.image ?? null) : null);
    gameTitle.textContent = room.name;
    gameBoard.setImage(room.image ?? null);
    gameBoard.setPuzzle(currentPuzzle);
    startTimer();
    lobbySection.hidden = true;
    gameView.hidden = false;
    createRoomButton.textContent = "Leave game";
    createRoomButton.hidden = false;
    createRoomButton.disabled = false;
}

function exitGame(): void {
    if (activeGameRoomId === null) {
        return;
    }
    activeGameRoomId = null;
    updateTitle();
    clearSavedGame();
    gameBoard.reset();
    setReferenceImage(null);
    stopTimer();
    currentPuzzle = null;
    gameView.hidden = true;
    lobbySection.hidden = false;
    createRoomButton.textContent = "Create room";
    createRoomButton.hidden = !currentUser;
    createRoomButton.disabled = !currentUser || !lobbyRoomsLoaded;
    renderLobbyRooms(lobbyRooms);
}

async function leaveGame(): Promise<void> {
    const roomId = activeGameRoomId;
    if (roomId && roomHost.hostedRooms.has(roomId)) {
        await roomHost.closeRoom(roomId);
    } else {
        leaveRoom();
    }
    exitGame();
}
const settingsButton = requireElement<HTMLButtonElement>("#settings-button");
const settingsDialog = requireElement<HTMLDialogElement>("#settings-dialog");
const showAllPlayersInput = requireElement<HTMLInputElement>("#show-all-players");
const puzzleScaleInput = requireElement<HTMLInputElement>("#puzzle-scale");
const puzzleScaleValue = requireElement<HTMLOutputElement>("#puzzle-scale-value");

const PUZZLE_SCALE_KEY = "puzzleScale";
let puzzleScale = 1;
try {
    puzzleScale = parseScale(Number(localStorage.getItem(PUZZLE_SCALE_KEY) ?? 1));
} catch {
    // Storage unavailable; use the default.
}

function isHostingActiveGame(): boolean {
    return activeGameRoomId !== null && roomHost.hostedRooms.has(activeGameRoomId);
}

function syncPuzzleScaleControl(): void {
    const inGuestGame = activeGameRoomId !== null && !isHostingActiveGame();
    const value = activeGameRoomId !== null && currentPuzzle ? (currentPuzzle.scale ?? 1) : puzzleScale;
    puzzleScaleInput.value = String(value);
    puzzleScaleInput.disabled = inGuestGame;
    puzzleScaleValue.textContent = `${value.toFixed(1)}x`;
}

puzzleScaleInput.addEventListener("input", () => {
    const value = parseScale(Number(puzzleScaleInput.value));
    puzzleScaleValue.textContent = `${value.toFixed(1)}x`;
    if (activeGameRoomId !== null) {
        if (isHostingActiveGame() && currentPuzzle) {
            currentPuzzle.scale = value;
            roomHost.setGameState(activeGameRoomId, currentPuzzle);
            gameBoard.setPuzzle(currentPuzzle);
        }
        return;
    }
    puzzleScale = value;
    try {
        localStorage.setItem(PUZZLE_SCALE_KEY, String(value));
    } catch {
        // Setting still applies for this session.
    }
});

const SHOW_ALL_PLAYERS_KEY = "showAllPlayers";
let showAllPlayers = false;
try {
    showAllPlayers = localStorage.getItem(SHOW_ALL_PLAYERS_KEY) === "true";
} catch {
    // Storage unavailable; use the default.
}
showAllPlayersInput.checked = showAllPlayers;
settingsButton.addEventListener("click", () => {
    syncPuzzleScaleControl();
    settingsDialog.showModal();
});
showAllPlayersInput.addEventListener("change", () => {
    showAllPlayers = showAllPlayersInput.checked;
    try {
        localStorage.setItem(SHOW_ALL_PLAYERS_KEY, String(showAllPlayers));
    } catch {
        // Setting still applies for this session.
    }
    renderLobbyRooms(lobbyRooms);
});

function renderLobbyRooms(rooms: LobbyRoom[]): void {
    renderRoomCards(
        roomGrid,
        roomCount,
        rooms,
        { currentUser, hostedRooms: roomHost.hostedRooms, joinedRoom, showAllPlayers },
        {
            closeRoom: (roomId) => void roomHost.closeRoom(roomId),
            startRoom: (roomId) => {
                void roomHost.startRoom(roomId).then((started) => {
                    const room = lobbyRooms.find((candidate) => candidate.id === roomId);
                    if (started && room) {
                        const puzzle = scramblePuzzle(
                            room.pieceColumns ?? 4,
                            room.pieceRows ?? 4,
                        );
                        currentPuzzle = puzzle;
                        puzzle.scale = puzzleScale;
                        puzzle.startedAt = Date.now();
                        roomHost.setGameState(roomId, puzzle);
                        enterGame(room);
                    }
                });
            },
            leaveRoom,
            joinRoom: openJoinRoom,
        },
    );
}

let currentUser: User | null = null;
let pendingJoinRoom: LobbyRoom | null = null;
let pendingJoinPassword = "";
let joinedRoom: JoinedRoomSession | null = null;
let lobbyRooms: LobbyRoom[] = [];
let lobbyRoomsLoaded = false;
let roomHost: RoomHostManager;

roomHost = createRoomHostManager({
    showMessage,
    notify,
    render: () => renderLobbyRooms(lobbyRooms),
    onCursor: (id, name, x, y) => {
        if (activeGameRoomId) {
            gameBoard.setCursor(id, name, x, y);
        }
    },
    onCursorLeave: (id) => gameBoard.removeCursor(id),
    onPieceUpdate: (update) => gameBoard.updatePiece(update),
});

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "An unexpected error occurred.";
}

async function resizeRoomImage(file: File): Promise<string> {
    if (!file.type.startsWith("image/")) {
        throw new Error("Choose an image file.");
    }

    const bitmap = await createImageBitmap(file).catch(() => {
        throw new Error("That image could not be read.");
    });
    const maxPixels = 480000;
    const maxSide = 1200;
    const scale = Math.min(
        1,
        maxSide / Math.max(bitmap.width, bitmap.height),
        Math.sqrt(maxPixels / (bitmap.width * bitmap.height)),
    );
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("Could not process the image.");
    }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.72);
}

function ownsRoom(uid: string): boolean {
    return ownedRoomIds(uid).length > 0;
}

function ownedRoomIds(uid: string): string[] {
    const ids = new Set(roomHost.hostedRooms.keys());
    for (const room of lobbyRooms) {
        if (room.ownerUid === uid) {
            ids.add(room.id);
        }
    }
    return [...ids];
}

function leaveRoom(): void {
    if (!joinedRoom) {
        return;
    }

    const roomName = joinedRoom.room.name;
    const session = joinedRoom;
    joinedRoom = null;
    session.connection.close();
    session.peer.destroy();
    notify(`You left "${roomName}".`);
    showMessage(`You left "${roomName}".`);
    renderLobbyRooms(lobbyRooms);
}

function openJoinRoom(room: LobbyRoom): void {
    pendingJoinRoom = room;
    joinRoomPasswordInput.value = "";
    joinRoomHeading.textContent = room.name;
    joinRoomDescription.textContent = room.passwordProtected
        ? "Enter the room password to continue."
        : "This room does not require a password.";
    joinRoomPasswordLabel.hidden = !room.passwordProtected;
    joinRoomPasswordInput.hidden = !room.passwordProtected;
    joinRoomPasswordInput.required = room.passwordProtected;

    if (room.passwordProtected) {
        joinRoomError.textContent = "";
        joinRoomDialog.showModal();
        joinRoomPasswordInput.focus();
        return;
    }

    confirmJoinRoom(room, "");
}

function confirmJoinRoom(room: LobbyRoom, password: string): void {
    pendingJoinRoom = room;
    pendingJoinPassword = password;

    const roomsToDelete = currentUser ? ownedRoomIds(currentUser.uid) : [];
    if (roomsToDelete.length > 0) {
        const roomCount = roomsToDelete.length;
        leaveRoomWarningMessage.textContent =
            `You currently host ${roomCount} ${roomCount === 1 ? "room" : "rooms"}. ` +
            `If you join "${room.name}", ${roomCount === 1 ? "that room" : "those rooms"} ` +
            "will be deleted. Continue?";
        leaveRoomWarning.showModal();
        return;
    }

    pendingJoinRoom = null;
    pendingJoinPassword = "";
    void joinRoom(room, password);
}

function requestRoomJoin(
    peer: Peer,
    room: LobbyRoom,
    password: string,
    onPlayerNamesChanged: (playerNames: string[]) => void,
    onRoomStarted: () => void,
    onGameMessage: (data: Record<string, unknown>) => void,
): Promise<DataConnection> {
    return new Promise((resolve, reject) => {
        let connection: DataConnection | null = null;
        let settled = false;
        const timeout = window.setTimeout(() => {
            fail(new Error("The room host did not respond. Try again."));
        }, 15000);

        const fail = (error: unknown): void => {
            if (settled) {
                return;
            }
            settled = true;
            window.clearTimeout(timeout);
            reject(error);
        };

        peer.on("error", fail);
        connection = peer.connect(room.peerId, { serialization: "json" });
        connection.on("open", () => {
            const result = connection?.send({
                type: "join-request",
                roomId: room.id,
                password,
                playerUid: currentUser?.uid,
                playerName:
                    currentUser?.displayName ||
                    currentUser?.email?.split("@")[0] ||
                    "Guest",
            });
            if (result instanceof Promise) {
                void result.catch(fail);
            }
        });
        connection.on("data", (data) => {
            if (
                isRecord(data) &&
                (data.type === "game-state" ||
                    data.type === "piece-update" ||
                    data.type === "cursor" ||
                    data.type === "cursor-leave")
            ) {
                onGameMessage(data);
                return;
            }
            if (isRecord(data) && data.type === "room-players") {
                if (isStringArray(data.players)) {
                    onPlayerNamesChanged(data.players);
                } else {
                    fail(new Error("The host sent an invalid player list."));
                }
                return;
            }
            if (isRecord(data) && data.type === "room-started") {
                notify(
                    typeof data.message === "string"
                        ? data.message
                        : `"${room.name}" has started.`,
                    "success",
                );
                onRoomStarted();
                return;
            }
            if (
                isRecord(data) &&
                data.type === "room-completed" &&
                typeof data.message === "string"
            ) {
                if (currentPuzzle && typeof data.elapsedMs === "number") {
                    currentPuzzle.completedMs = data.elapsedMs;
                    updateTimer();
                }
                notify(data.message, "success");
                return;
            }
            if (
                isRecord(data) &&
                data.type === "room-notification" &&
                typeof data.message === "string"
            ) {
                notify(data.message, data.message.includes("is full") ? "success" : "info");
                return;
            }
            if (
                !isRecord(data) ||
                data.type !== "join-response" ||
                typeof data.accepted !== "boolean"
            ) {
                fail(new Error("The host sent an invalid join response."));
                return;
            }
            if (!data.accepted) {
                fail(
                    new Error(
                        typeof data.message === "string"
                            ? data.message
                            : "The host rejected your join request.",
                    ),
                );
                return;
            }
            if (isStringArray(data.players)) {
                onPlayerNamesChanged(data.players);
            }
            if (!connection) {
                fail(new Error("The room connection was lost."));
                return;
            }
            settled = true;
            window.clearTimeout(timeout);
            resolve(connection);
        });
        connection.on("error", fail);
        connection.on("close", () => {
            if (!settled) {
                fail(new Error("The host closed the connection before accepting."));
            }
        });
    });
}

async function joinRoom(room: LobbyRoom, password: string, restore = false): Promise<void> {
    const enterJoinedGame = (joined: LobbyRoom): void => {
        if (currentUser) {
            localStorage.setItem(
                ACTIVE_GAME_KEY,
                JSON.stringify({ uid: currentUser.uid, roomId: joined.id, password }),
            );
        }
        enterGame(joined);
    };
    submitJoinRoomButton.disabled = true;
    joinRoomError.textContent = "";
    showMessage(`Connecting to "${room.name}"…`);
    const peer = new Peer();

    try {
        await waitForPeerId(peer);
        let playerNames = Object.values(room.players);
        let activeConnection: DataConnection | null = null;
        const connection = await requestRoomJoin(
            peer,
            room,
            password,
            (names) => {
                playerNames = names;
                if (activeConnection && joinedRoom?.connection === activeConnection) {
                    joinedRoom.playerNames = names;
                    renderLobbyRooms(lobbyRooms);
                }
            },
            () => {
                if (activeConnection && joinedRoom?.connection === activeConnection) {
                    enterJoinedGame(joinedRoom.room);
                }
            },
            handleGameMessage,
        );
        activeConnection = connection;

        for (const roomId of currentUser ? ownedRoomIds(currentUser.uid) : []) {
            await roomHost.deleteHostedRoom(roomId);
        }

        if (joinedRoom) {
            joinedRoom.connection.close();
            joinedRoom.peer.destroy();
        }

        joinedRoom = { peer, connection, room, playerNames };
        connection.on("close", () => {
            if (joinedRoom?.connection === connection) {
                joinedRoom = null;
                peer.destroy();
                showMessage(`You disconnected from "${room.name}".`);
                notify(`You disconnected from "${room.name}".`, "error");
                exitGame();
                renderLobbyRooms(lobbyRooms);
            }
        });
        renderLobbyRooms(lobbyRooms);
        if (restore) {
            enterJoinedGame(room);
        }
        if (joinRoomDialog.open) {
            joinRoomDialog.close();
        }
        showMessage(`You joined "${room.name}".`);
        notify(`You joined "${room.name}".`, "success");
    } catch (error) {
        peer.destroy();
        if (restore) {
            clearSavedGame();
        }
        joinRoomError.textContent = errorMessage(error);
        showMessage(`Could not join "${room.name}": ${errorMessage(error)}`, "error");
        notify(`Could not join "${room.name}": ${errorMessage(error)}`, "error");
    } finally {
        submitJoinRoomButton.disabled = false;
    }
}

async function createRoom(): Promise<void> {
    const owner = currentUser;
    if (!owner) {
        showMessage("Sign in with Google before creating a room.", "error");
        return;
    }

    const name = roomNameInput.value.trim();
    const description = roomDescriptionInput.value.trim();
    const password = roomPasswordInput.value;
    const maxPlayers = Number(roomCapacityInput.value);
    const imageFile = roomImageInput.files?.[0];
    const pieceColumns = Number(puzzleColumnsInput.value);
    const pieceRows = Number(puzzleRowsInput.value);
    if (
        ![pieceColumns, pieceRows].every(
            (count) => Number.isInteger(count) && count >= 2 && count <= 20,
        )
    ) {
        formError.textContent = "Puzzle width and height must each be from 2 to 20 pieces.";
        return;
    }
    if (!imageFile) {
        formError.textContent = "Choose an image for your room.";
        return;
    }
    if (
        !name ||
        name.length > 50 ||
        description.length > 280 ||
        password.length > 128 ||
        !Number.isInteger(maxPlayers) ||
        maxPlayers < 2 ||
        maxPlayers > 8
    ) {
        formError.textContent =
            "Enter a room name, a description of at most 280 characters, and a player limit from 2 to 8.";
        return;
    }

    if (ownsRoom(owner.uid)) {
        const message = "You can only host one room at a time. Close your current room first.";
        formError.textContent = message;
        notify(message, "error");
        return;
    }
    if (joinedRoom) {
        const message = "Leave your current room before creating a new one.";
        formError.textContent = message;
        notify(message, "error");
        return;
    }

    submitCreateRoomButton.disabled = true;
    formError.textContent = "";
    let peer: Peer | null = null;
    let roomRef: DatabaseReference | null = null;
    let roomWasWritten = false;

    try {
        const image = await resizeRoomImage(imageFile);
        roomRef = push(roomsRef);
        const roomId = roomRef.key;
        if (!roomId) {
            throw new Error("Could not allocate a room ID.");
        }

        peer = new Peer();
        const peerId = await waitForPeerId(peer);
        const ownerName = (owner.displayName?.trim() || "Player").slice(0, 50);
        roomHost.registerHostedRoom(
            roomId,
            peer,
            name,
            ownerName,
            password,
            maxPlayers,
            roomRef,
        );

        await set(roomRef, {
            name,
            description,
            image,
            pieceColumns,
            pieceRows,
            ownerUid: owner.uid,
            ownerName,
            peerId,
            maxPlayers,
            playerCount: 1,
            players: { host: ownerName },
            passwordProtected: password.length > 0,
            referenceImage: roomReferenceImageInput.checked,
            status: "open",
            started: false,
            completed: false,
            createdAt: serverTimestamp(),
        });
        roomWasWritten = true;
        await onDisconnect(roomRef).remove();

        peer.on("disconnected", () => {
            void roomHost.closeRoom(roomId);
        });

        createRoomDialog.close();
        rememberRoomName(name);
        createRoomForm.reset();
        showMessage(`Room "${name}" is open.`);
        notify(`Room "${name}" is open.`, "success");
    } catch (error) {
        peer?.destroy();
        if (roomRef?.key) {
            roomHost.hostedRooms.delete(roomRef.key);
        }
        let message = errorMessage(error);
        if (roomWasWritten && roomRef) {
            try {
                await remove(roomRef);
            } catch (cleanupError) {
                message += ` Cleanup also failed: ${errorMessage(cleanupError)}`;
            }
        }
        formError.textContent = message;
        showMessage(`Could not create the room: ${message}`, "error");
        notify(`Could not create the room: ${message}`, "error");
    } finally {
        submitCreateRoomButton.disabled = false;
    }
}

roomGrid.replaceChildren();
onValue(
    roomsRef,
    (snapshot) => {
        const rooms = readRooms(snapshot.val());
        lobbyRooms = rooms;
        lobbyRoomsLoaded = true;
        if (activeGameRoomId && !rooms.some((room) => room.id === activeGameRoomId)) {
            exitGame();
        }
        createRoomButton.disabled = !currentUser;
        updateTitle();
        renderLobbyRooms(rooms);
        tryRestoreGame();
        if (rooms.length === 0) {
            showMessage("Connected. No open rooms yet.");
        } else {
            showMessage("Rooms are updating live.");
        }
    },
    (error) => {
        showMessage(`Could not load rooms: ${error.message}`, "error");
        notify(`Could not load rooms: ${error.message}`, "error");
    },
);

signInButton.addEventListener("click", async () => {
    try {
        await signInWithPopup(auth, googleProvider);
    } catch (error) {
        showMessage(`Google sign-in failed: ${errorMessage(error)}`, "error");
    }
});

signOutButton.addEventListener("click", async () => {
    try {
        if (activeGameRoomId) {
            await leaveGame();
        }
        for (const roomId of [...roomHost.hostedRooms.keys()]) {
            await roomHost.deleteHostedRoom(roomId);
        }
        joinedRoom?.connection.close();
        joinedRoom?.peer.destroy();
        joinedRoom = null;
        await signOut(auth);
        showMessage("You have signed out.");
    } catch (error) {
        showMessage(`Could not sign out: ${errorMessage(error)}`, "error");
    }
});

createRoomButton.addEventListener("click", () => {
    if (activeGameRoomId) {
        void leaveGame();
        return;
    }
    if (!currentUser) {
        showMessage("Sign in with Google before creating a room.", "error");
        return;
    }
    if (!lobbyRoomsLoaded) {
        notify("Still checking for your existing room. Try again shortly.");
        return;
    }
    if (ownsRoom(currentUser.uid)) {
        notify("You can only host one room at a time. Close your current room first.", "error");
        return;
    }
    if (joinedRoom) {
        notify("Leave your current room before creating a new one.", "error");
        return;
    }
    formError.textContent = "";
    createRoomForm.reset();
    const displayName = currentUser.displayName?.trim() || "Player";
    roomNameInput.value = getLastRoomName() || `${displayName.slice(0, 43)}'s room`;
    roomDescriptionInput.value = "Join and solve puzzles together.";
    createRoomDialog.showModal();
    roomNameInput.focus();
});

roomNameInput.addEventListener("input", () => {
    rememberRoomName(roomNameInput.value);
});

cancelCreateRoomButton.addEventListener("click", () => {
    createRoomDialog.close();
});

cancelJoinRoomButton.addEventListener("click", () => {
    joinRoomDialog.close();
    pendingJoinRoom = null;
    pendingJoinPassword = "";
});

joinRoomForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!pendingJoinRoom) {
        return;
    }

    const room = pendingJoinRoom;
    const password = joinRoomPasswordInput.value;
    if (room.passwordProtected && !password) {
        joinRoomError.textContent = "Enter this room’s password to continue.";
        return;
    }

    joinRoomDialog.close();
    confirmJoinRoom(room, password);
});

cancelLeaveRoomButton.addEventListener("click", () => {
    leaveRoomWarning.close();
    pendingJoinRoom = null;
    pendingJoinPassword = "";
});

confirmLeaveRoomButton.addEventListener("click", () => {
    leaveRoomWarning.close();
    const room = pendingJoinRoom;
    const password = pendingJoinPassword;
    pendingJoinRoom = null;
    pendingJoinPassword = "";
    if (room) {
        void joinRoom(room, password);
    }
});

createRoomForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void createRoom();
});

createRoomDialog.addEventListener("close", () => {
    formError.textContent = "";
});

onAuthStateChanged(auth, (user) => {
    currentUser = user;
    signInButton.hidden = Boolean(user);
    signOutButton.hidden = !user;
    signedInUser.hidden = !user;
    signedInUser.textContent = user?.displayName || user?.email || "";
    createRoomButton.hidden = !user;
    createRoomButton.disabled = !user || !lobbyRoomsLoaded;

    if (user) {
        showMessage(`Signed in as ${user.displayName || user.email || "Player"}.`);
    } else {
        showMessage("Sign in with Google to create a room.");
    }
    renderLobbyRooms(lobbyRooms);
    tryRestoreGame();
});

window.addEventListener("pagehide", () => {
    for (const room of roomHost.hostedRooms.values()) {
        room.peer.destroy();
    }
    const session = joinedRoom;
    joinedRoom = null;
    session?.peer.destroy();
});