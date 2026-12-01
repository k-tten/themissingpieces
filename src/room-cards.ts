import type {
    LobbyRoom,
    RoomCardActions,
    RoomCardState,
} from "./room-types";
import { pickComplementaryColors } from "./palette";

const borderColorCache = new Map<string, [string, string]>();

function makeRoomCard(
    room: LobbyRoom,
    index: number,
    state: RoomCardState,
    actions: RoomCardActions,
): HTMLElement {
    const card = document.createElement("article");
    const themes = ["peach", "lavender", "blue"];
    card.className = `room-card room-card--${themes[index % themes.length]}`;

    const art = document.createElement("div");
    art.className = "room-art";
    art.setAttribute("aria-hidden", "true");
    const symbol = document.createElement("span");
    symbol.textContent = ["✦", "✧", "✷"][index % 3];
    if (room.image?.startsWith("data:image/")) {
        const picture = document.createElement("img");
        picture.alt = "";
        picture.addEventListener("load", () => {
            const colors = borderColorCache.get(room.image ?? "") ??
                pickComplementaryColors(picture, picture.naturalWidth, picture.naturalHeight);
            if (colors) {
                borderColorCache.set(room.image ?? "", colors);
                card.style.setProperty("--border-a", colors[0]);
                card.style.setProperty("--border-b", colors[1]);
                card.classList.add("room-card--gradient");
            }
        });
        picture.src = room.image;
        art.classList.add("room-art--image");
        art.append(picture);
    } else {
        art.append(symbol);
    }

    const content = document.createElement("div");
    content.className = "room-card-content";

    const topline = document.createElement("div");
    topline.className = "room-card-topline";
    const status = document.createElement("span");
    const statusLabel = room.completed
        ? "Complete"
        : room.started
          ? "In progress"
          : room.status === "full"
            ? "Full"
            : "Open";
    status.className = `room-status room-status--${(room.completed ? "complete" : room.started ? "started" : statusLabel).toLowerCase()}`;
    const statusDot = document.createElement("span");
    status.append(statusDot, document.createTextNode(` ${statusLabel}`));
    const code = document.createElement("span");
    code.className = "room-code";
    code.textContent = `ROOM ${room.id.slice(-4).toUpperCase()}`;
    if (room.passwordProtected) {
        const passwordBadge = document.createElement("span");
        passwordBadge.className = "room-security";
        passwordBadge.textContent = "Password";
        passwordBadge.title = "Password required to join";
        topline.append(status, passwordBadge, code);
    } else {
        topline.append(status, code);
    }

    const title = document.createElement("h2");
    title.textContent = room.name;

    const description = document.createElement("p");
    description.className = "room-description";
    description.textContent = room.description || "Join and solve puzzles together.";

    const footer = document.createElement("div");
    footer.className = "room-card-footer";
    const host = document.createElement("span");
    host.className = "room-host";
    const hostName = document.createElement("strong");
    hostName.textContent = room.ownerName;
    host.append(document.createTextNode("Hosted by "), hostName);

    const players = document.createElement("span");
    players.className = "player-count";
    players.setAttribute(
        "aria-label",
        `${room.playerCount} of ${room.maxPlayers} players`,
    );
    players.append(
        document.createTextNode(`${room.playerCount} / ${room.maxPlayers} `),
    );
    const playersLabel = document.createElement("span");
    playersLabel.textContent = "players";
    players.append(playersLabel);
    footer.append(host, players);

    content.append(topline, title, description, footer);

    const isOwner = room.ownerUid === state.currentUser?.uid;
    const isJoined = state.joinedRoom?.room.id === room.id;
    const isInRoom = (isOwner && state.hostedRooms.has(room.id)) || isJoined;
    if (isInRoom) {
        card.classList.add("room-card--active");
    }
    if (state.showAllPlayers) {
        const roster = document.createElement("section");
        roster.className = "room-roster";
        const rosterHeading = document.createElement("h3");
        const hostSession = state.hostedRooms.get(room.id);
        const playerNames = hostSession
            ? [hostSession.ownerName, ...hostSession.playerNames.values()]
            : isJoined && state.joinedRoom
              ? state.joinedRoom.playerNames
              : Object.values(room.players);
        rosterHeading.textContent = `In this room (${playerNames.length})`;
        const playerList = document.createElement("ul");
        for (const playerName of playerNames) {
            const player = document.createElement("li");
            player.textContent = playerName;
            playerList.append(player);
        }
        roster.append(rosterHeading, playerList);
        content.append(roster);
    }

    if (isOwner) {
        const closeButton = document.createElement("button");
        closeButton.className = "close-room-button";
        closeButton.type = "button";
        closeButton.textContent = "Close your room";
        closeButton.addEventListener("click", () => actions.closeRoom(room.id));
        content.append(closeButton);

        const startButton = document.createElement("button");
        startButton.className = "start-room-button";
        startButton.type = "button";
        startButton.textContent = room.started ? "Game started" : "Start game";
        startButton.disabled = room.started;
        startButton.addEventListener("click", () => actions.startRoom(room.id));
        content.append(startButton);
    } else if (isJoined) {
        const leaveButton = document.createElement("button");
        leaveButton.className = "close-room-button";
        leaveButton.type = "button";
        leaveButton.textContent = "Leave room";
        leaveButton.addEventListener("click", actions.leaveRoom);
        content.append(leaveButton);
    } else {
        const joinButton = document.createElement("button");
        joinButton.className = "join-room-button";
        joinButton.type = "button";
        joinButton.disabled = room.status === "full" || room.started;
        joinButton.textContent = room.started
            ? "Game started"
            : room.status === "full"
              ? "Room full"
              : "Join room";
        if (!joinButton.disabled) {
            const arrow = document.createElement("span");
            arrow.textContent = "→";
            arrow.setAttribute("aria-hidden", "true");
            joinButton.append(arrow);
        }
        joinButton.addEventListener("click", () => actions.joinRoom(room));
        content.append(joinButton);
    }

    card.append(art, content);
    return card;
}

export function renderRoomCards(
    roomGrid: HTMLDivElement,
    roomCount: HTMLSpanElement,
    rooms: LobbyRoom[],
    state: RoomCardState,
    actions: RoomCardActions,
): void {
    roomGrid.replaceChildren();
    roomCount.textContent = `${rooms.length} ${rooms.length === 1 ? "room" : "rooms"}`;

    if (rooms.length === 0) {
        const emptyState = document.createElement("p");
        emptyState.className = "room-empty";
        emptyState.textContent = "No open rooms yet. Create one to get started.";
        roomGrid.append(emptyState);
        return;
    }

    const orderedRooms = [...rooms].sort(
        (first, second) =>
            Number(second.ownerUid === state.currentUser?.uid) -
            Number(first.ownerUid === state.currentUser?.uid),
    );
    orderedRooms.forEach((room, index) => {
        roomGrid.append(makeRoomCard(room, index, state, actions));
    });
}
