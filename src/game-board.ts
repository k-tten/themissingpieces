export type PieceRotation = 0 | 90 | 180 | 270;

import { playSound } from "./sounds";

export interface PuzzlePiece {
    id: number;
    col: number;
    row: number;
    x: number;
    y: number;
    rotation: PieceRotation;
    group: number;
}

export interface PuzzleCuts {
    /** Edges between vertically stacked pieces, row-major, length columns * (rows - 1). */
    h: number[];
    /** Edges between side-by-side pieces, row-major, length (columns - 1) * rows. */
    v: number[];
}

export interface PuzzleState {
    columns: number;
    rows: number;
    pieces: PuzzlePiece[];
    cuts?: PuzzleCuts | undefined;
    scale?: number | undefined;
    startedAt?: number | undefined;
    completedMs?: number | undefined;
}

export interface GameBoard {
    setImage(src: string | null): void;
    setPuzzle(state: PuzzleState | null): void;
    updatePiece(update: PieceUpdate): void;
    setCursor(id: string, name: string, x: number, y: number): void;
    removeCursor(id: string): void;
    reset(): void;
}

export interface PieceUpdate {
    id: number;
    x: number;
    y: number;
    rotation: PieceRotation;
    group?: number | undefined;
    // Membership-only update: position is implied by the pivot update that follows.
    follow?: boolean | undefined;
}

export function parsePieceUpdate(value: unknown): PieceUpdate | null {
    if (typeof value !== "object" || value === null) {
        return null;
    }
    const v = value as Record<string, unknown>;
    if (
        typeof v.id !== "number" ||
        typeof v.x !== "number" ||
        typeof v.y !== "number" ||
        !Number.isFinite(v.x) ||
        !Number.isFinite(v.y) ||
        !ROTATIONS.includes(v.rotation as PieceRotation)
    ) {
        return null;
    }
    return {
        id: v.id,
        x: Math.min(3, Math.max(-2, v.x)),
        y: Math.min(3, Math.max(-2, v.y)),
        rotation: v.rotation as PieceRotation,
        group: Number.isInteger(v.group) ? (v.group as number) : undefined,
        follow: v.follow === true ? true : undefined,
    };
}

export function applyPieceUpdate(state: unknown, update: PieceUpdate): boolean {
    const pieces = (state as { pieces?: PuzzlePiece[] } | null | undefined)?.pieces;
    const piece = Array.isArray(pieces) ? pieces.find((p) => p.id === update.id) : undefined;
    if (!piece) {
        return false;
    }
    if (!update.follow) {
        piece.x = update.x;
        piece.y = update.y;
    }
    piece.rotation = update.rotation;
    if (update.group !== undefined) {
        piece.group = update.group;
    }
    return true;
}

const ROTATIONS: PieceRotation[] = [0, 90, 180, 270];
const MAX_PIECES = 400;
const CURSOR_SEND_INTERVAL_MS = 40;
const PUZZLE_IMAGE_WIDTH_PX = 640;
const NARROW_SCREEN_QUERY = "(max-width: 700px)";
const CONNECT_TOLERANCE = 0.20;

export function scramblePuzzle(columns: number, rows: number): PuzzleState {
    const pieces: PuzzlePiece[] = [];
    for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < columns; col += 1) {
            let x = 0.5;
            let y = 0.5;
            for (let attempt = 0; attempt < 30; attempt += 1) {
                x = 0.07 + Math.random() * 0.86;
                y = 0.1 + Math.random() * 0.8;
                if (Math.abs(x - 0.5) > 0.22 || Math.abs(y - 0.5) > 0.14) {
                    break;
                }
            }
            pieces.push({
                id: row * columns + col,
                col,
                row,
                x,
                y,
                rotation: ROTATIONS[Math.floor(Math.random() * ROTATIONS.length)],
                group: row * columns + col,
            });
        }
    }
    return { columns, rows, pieces, cuts: randomCuts(columns, rows), scale: 1 };
}

export const MIN_PUZZLE_SCALE = 0.5;
export const MAX_PUZZLE_SCALE = 2;

export function parseScale(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value)
        ? Math.min(MAX_PUZZLE_SCALE, Math.max(MIN_PUZZLE_SCALE, value))
        : 1;
}

function randomCut(): number {
    const type = 1 + Math.floor(Math.random() * 3);
    return Math.random() < 0.5 ? type : -type;
}

function randomCuts(columns: number, rows: number): PuzzleCuts {
    return {
        h: Array.from({ length: columns * Math.max(0, rows - 1) }, randomCut),
        v: Array.from({ length: Math.max(0, columns - 1) * rows }, randomCut),
    };
}

function parseCuts(value: unknown, columns: number, rows: number): PuzzleCuts | undefined {
    if (typeof value !== "object" || value === null) {
        return undefined;
    }
    const { h, v } = value as Record<string, unknown>;
    const valid = (list: unknown, length: number): list is number[] =>
        Array.isArray(list) &&
        list.length === length &&
        list.every((item) => Number.isInteger(item) && Math.abs(item as number) >= 1 && Math.abs(item as number) <= 3);
    if (!valid(h, columns * Math.max(0, rows - 1)) || !valid(v, Math.max(0, columns - 1) * rows)) {
        return undefined;
    }
    return { h: [...h], v: [...v] };
}

type CurveSegment = [number, number, number, number, number, number];

// Edge profiles in (along, outward) units of the edge length, starting at (0, 0) and ending at (1, 0).
const CUT_PROFILES: Record<number, { depth: number; segments: CurveSegment[] }> = {
    1: {
        depth: 1,
        segments: [
            [0.1, 0, 0.2, 0, 0.3, 0],
            [0.38, 0, 0.38, 0.14, 0.5, 0.14],
            [0.62, 0.14, 0.62, 0, 0.7, 0],
            [0.8, 0, 0.9, 0, 1, 0],
        ],
    },
    2: {
        depth: 0.8,
        segments: [
            [0.13, 0, 0.25, 0, 0.38, 0],
            [0.44, 0.01, 0.41, 0.08, 0.4, 0.12],
            [0.36, 0.17, 0.28, 0.2, 0.3, 0.28],
            [0.32, 0.36, 0.42, 0.38, 0.5, 0.38],
            [0.58, 0.38, 0.68, 0.36, 0.7, 0.28],
            [0.72, 0.2, 0.64, 0.17, 0.6, 0.12],
            [0.59, 0.08, 0.56, 0.01, 0.62, 0],
            [0.75, 0, 0.87, 0, 1, 0],
        ],
    },
    3: {
        depth: 0.85,
        segments: [
            [0.1, 0, 0.2, 0, 0.3, 0],
            [0.4, 0.02, 0.38, 0.1, 0.36, 0.16],
            [0.34, 0.24, 0.15, 0.26, 0.18, 0.42],
            [0.2, 0.58, 0.38, 0.6, 0.5, 0.6],
            [0.62, 0.6, 0.8, 0.58, 0.82, 0.42],
            [0.85, 0.26, 0.66, 0.24, 0.64, 0.16],
            [0.62, 0.1, 0.6, 0.02, 0.7, 0],
            [0.8, 0, 0.9, 0, 1, 0],
        ],
    },
};

const CUT_DEPTH = 0.5;
const CUT_WIDTH = 0.6;
const MAX_CUT_DEPTH = 0.6 * 0.85 * CUT_DEPTH;

interface EdgeSpec {
    origin: [number, number];
    axis: [number, number];
    normal: [number, number];
    cut: number;
    reversed: boolean;
}

function edgePathData(edge: EdgeSpec): string {
    const length = Math.hypot(edge.axis[0], edge.axis[1]);
    const point = (t: number, u: number): string => {
        const profile = CUT_PROFILES[Math.abs(edge.cut)];
        const offset = Math.sign(edge.cut) * u * (profile?.depth ?? 1) * CUT_DEPTH * length;
        const along = t === 0 || t === 1 ? t : 0.5 + (t - 0.5) * CUT_WIDTH;
        const x = edge.origin[0] + edge.axis[0] * along + edge.normal[0] * offset;
        const y = edge.origin[1] + edge.axis[1] * along + edge.normal[1] * offset;
        return `${x.toFixed(1)} ${y.toFixed(1)}`;
    };
    const end = edge.reversed ? point(0, 0) : point(1, 0);
    const profile = CUT_PROFILES[Math.abs(edge.cut)];
    if (!profile) {
        return `L ${end} `;
    }
    const segments = profile.segments;
    if (!edge.reversed) {
        return segments
            .map(([a, b, c, d, e, f]) => `C ${point(a, b)} ${point(c, d)} ${point(e, f)} `)
            .join("");
    }
    let data = "";
    for (let i = segments.length - 1; i >= 0; i -= 1) {
        const [a, b, c, d] = segments[i] as CurveSegment;
        const previous = i > 0 ? (segments[i - 1] as CurveSegment) : null;
        const startT = previous ? previous[4] : 0;
        const startU = previous ? previous[5] : 0;
        data += `C ${point(c, d)} ${point(a, b)} ${point(startT, startU)} `;
    }
    return data;
}

function pieceClipPath(
    piece: PuzzlePiece,
    state: PuzzleState,
    pw: number,
    ph: number,
    pad: number,
): string {
    const { columns, rows, cuts } = state;
    const { col, row } = piece;
    const topCut = row > 0 ? (cuts?.h[(row - 1) * columns + col] ?? 0) : 0;
    const bottomCut = row < rows - 1 ? (cuts?.h[row * columns + col] ?? 0) : 0;
    const leftCut = col > 0 ? (cuts?.v[row * (columns - 1) + col - 1] ?? 0) : 0;
    const rightCut = col < columns - 1 ? (cuts?.v[row * (columns - 1) + col] ?? 0) : 0;
    const edges: EdgeSpec[] = [
        { origin: [pad, pad], axis: [pw, 0], normal: [0, 1], cut: topCut, reversed: false },
        { origin: [pad + pw, pad], axis: [0, ph], normal: [1, 0], cut: rightCut, reversed: false },
        { origin: [pad, pad + ph], axis: [pw, 0], normal: [0, 1], cut: bottomCut, reversed: true },
        { origin: [pad, pad], axis: [0, ph], normal: [1, 0], cut: leftCut, reversed: true },
    ];
    return `path('M ${pad} ${pad} ${edges.map(edgePathData).join("")}Z')`;
}

export function parsePuzzleState(value: unknown): PuzzleState | null {
    if (typeof value !== "object" || value === null) {
        return null;
    }
    const candidate = value as Record<string, unknown>;
    const { columns, rows, pieces } = candidate;
    if (
        typeof columns !== "number" ||
        typeof rows !== "number" ||
        !Number.isInteger(columns) ||
        !Number.isInteger(rows) ||
        columns < 1 ||
        rows < 1 ||
        columns * rows > MAX_PIECES ||
        !Array.isArray(pieces) ||
        pieces.length > MAX_PIECES
    ) {
        return null;
    }

    const parsed: PuzzlePiece[] = [];
    for (const piece of pieces as unknown[]) {
        if (typeof piece !== "object" || piece === null) {
            return null;
        }
        const p = piece as Record<string, unknown>;
        if (
            typeof p.id !== "number" ||
            typeof p.col !== "number" ||
            typeof p.row !== "number" ||
            typeof p.x !== "number" ||
            typeof p.y !== "number" ||
            !Number.isInteger(p.col) ||
            !Number.isInteger(p.row) ||
            p.col < 0 ||
            p.col >= columns ||
            p.row < 0 ||
            p.row >= rows ||
            !Number.isFinite(p.x) ||
            !Number.isFinite(p.y) ||
            !ROTATIONS.includes(p.rotation as PieceRotation)
        ) {
            return null;
        }
        parsed.push({
            id: p.id,
            col: p.col,
            row: p.row,
            x: Math.min(3, Math.max(-2, p.x)),
            y: Math.min(3, Math.max(-2, p.y)),
            rotation: p.rotation as PieceRotation,
            group: Number.isInteger(p.group) ? (p.group as number) : p.id,
        });
    }
    return {
        columns,
        rows,
        pieces: parsed,
        cuts: parseCuts(candidate.cuts, columns, rows),
        scale: parseScale(candidate.scale),
        startedAt:
            typeof candidate.startedAt === "number" && Number.isFinite(candidate.startedAt)
                ? candidate.startedAt
                : undefined,
        completedMs:
            typeof candidate.completedMs === "number" && Number.isFinite(candidate.completedMs)
                ? candidate.completedMs
                : undefined,
    };
}

function cursorColor(id: string): string {
    let hash = 0;
    for (const char of id) {
        hash = (hash * 31 + char.charCodeAt(0)) % 360;
    }
    return `hsl(${hash} 75% 45%)`;
}

export function createGameBoard(
    stage: HTMLElement,
    piecesLayer: HTMLElement,
    cursorsLayer: HTMLElement,
    onLocalCursor: (x: number, y: number) => void,
    onPieceChange: (update: PieceUpdate) => void,
    onSolved: (justSolved: boolean) => void = () => undefined,
): GameBoard {
    let puzzle: PuzzleState | null = null;
    let topZIndex = 1;
    const pieceElements = new Map<number, HTMLElement>();
    let aspect = 0.52;
    let imageToken = 0;
    const cursors = new Map<string, { element: HTMLElement; x: number; y: number }>();

    // On narrow screens the whole board is shown turned 90° clockwise.
    const narrowQuery = window.matchMedia(NARROW_SCREEN_QUERY);
    let viewRotated = narrowQuery.matches;

    function toScreen(x: number, y: number): { x: number; y: number } {
        return viewRotated ? { x: 1 - y, y: x } : { x, y };
    }

    function toLogical(x: number, y: number): { x: number; y: number } {
        return viewRotated ? { x: y, y: 1 - x } : { x, y };
    }

    function placeCursor(entry: { element: HTMLElement; x: number; y: number }): void {
        const position = toScreen(entry.x, entry.y);
        entry.element.style.left = `${position.x * 100}%`;
        entry.element.style.top = `${position.y * 100}%`;
    }

    narrowQuery.addEventListener("change", (event) => {
        viewRotated = event.matches;
        for (const piece of puzzle?.pieces ?? []) {
            applyPieceToElement(piece);
        }
        for (const entry of cursors.values()) {
            placeCursor(entry);
        }
        refreshSolved();
    });

    let cutPad = 0;

    function layoutPieces(): void {
        if (!puzzle) {
            return;
        }
        const imageWidth = PUZZLE_IMAGE_WIDTH_PX * (puzzle.scale ?? 1);
        const pieceWidth = imageWidth / puzzle.columns;
        const pieceHeight = (imageWidth * aspect) / puzzle.rows;
        cutPad = Math.ceil(MAX_CUT_DEPTH * Math.max(pieceWidth, pieceHeight)) + 2;
        for (const piece of puzzle.pieces) {
            const element = pieceElements.get(piece.id);
            if (!element) {
                continue;
            }
            element.style.width = `${pieceWidth + cutPad * 2}px`;
            element.style.height = `${pieceHeight + cutPad * 2}px`;
            element.style.backgroundSize = `${pieceWidth * puzzle.columns}px ${
                pieceHeight * puzzle.rows
            }px`;
            element.style.backgroundPosition = `${cutPad - piece.col * pieceWidth}px ${
                cutPad - piece.row * pieceHeight
            }px`;
            element.style.clipPath = pieceClipPath(piece, puzzle, pieceWidth, pieceHeight, cutPad);
        }
        layoutAllGroups();
    }

    function renderPieces(): void {
        piecesLayer.replaceChildren();
        pieceElements.clear();
        solvedElement = null;
        piecesLayer.classList.remove("is-solved");
        if (!puzzle) {
            return;
        }
        const fragment = document.createDocumentFragment();
        solvedElement = document.createElement("div");
        solvedElement.className = "game-solved";
        solvedElement.hidden = true;
        fragment.append(solvedElement);
        for (const piece of puzzle.pieces) {
            const element = document.createElement("div");
            element.className = "game-piece";
            element.dataset.id = String(piece.id);
            element.dataset.angle = "0";
            pieceElements.set(piece.id, element);
            applyPieceToElement(piece);
            fragment.append(element);
        }
        piecesLayer.append(fragment);
        layoutPieces();
    }

    function applyPieceToElement(piece: PuzzlePiece): void {
        const element = pieceElements.get(piece.id);
        if (!element) {
            return;
        }
        // Accumulate forward turns so the CSS transition never spins backwards.
        const previous = Number(element.dataset.angle) || 0;
        const delta = (((piece.rotation - previous) % 360) + 360) % 360;
        const angle = previous + delta;
        element.dataset.angle = String(angle);
        const position = toScreen(piece.x, piece.y);
        // Connected pieces must turn together, so they skip the per-piece spin animation.
        element.style.transition = puzzle?.pieces.some(
            (other) => other !== piece && other.group === piece.group,
        )
            ? "none"
            : "";
        element.style.left = `${position.x * 100}%`;
        element.style.top = `${position.y * 100}%`;
        element.style.transform = `translate(-50%, -50%) rotate(${
            angle + (viewRotated ? 90 : 0)
        }deg)`;
    }

    function raisePiece(id: number): void {
        const element = pieceElements.get(id);
        if (element) {
            topZIndex += 1;
            element.style.zIndex = String(topZIndex);
        }
    }

    function pieceUpdateOf(piece: PuzzlePiece): PieceUpdate {
        return {
            id: piece.id,
            x: piece.x,
            y: piece.y,
            rotation: piece.rotation,
            group: piece.group,
        };
    }

    function emitPieceChange(piece: PuzzlePiece): void {
        onPieceChange(pieceUpdateOf(piece));
    }

    function geometry(): { lw: number; lh: number; pw: number; ph: number } | null {
        if (!puzzle) {
            return null;
        }
        const rect = stage.getBoundingClientRect();
        const lw = viewRotated ? rect.height : rect.width;
        const lh = viewRotated ? rect.width : rect.height;
        if (lw === 0 || lh === 0) {
            return null;
        }
        const imageWidth = PUZZLE_IMAGE_WIDTH_PX * (puzzle.scale ?? 1);
        return {
            lw,
            lh,
            pw: imageWidth / puzzle.columns,
            ph: (imageWidth * aspect) / puzzle.rows,
        };
    }

    // Pixel offset of `other`'s centre from `anchor`'s centre once both are assembled.
    function assembledOffset(
        anchor: PuzzlePiece,
        other: PuzzlePiece,
        g: { pw: number; ph: number },
    ): { x: number; y: number } {
        const vx = (other.col - anchor.col) * g.pw;
        const vy = (other.row - anchor.row) * g.ph;
        const rad = (anchor.rotation * Math.PI) / 180;
        return {
            x: vx * Math.cos(rad) - vy * Math.sin(rad),
            y: vx * Math.sin(rad) + vy * Math.cos(rad),
        };
    }

    function groupMembers(group: number): PuzzlePiece[] {
        return puzzle?.pieces.filter((piece) => piece.group === group) ?? [];
    }

    function layoutGroup(anchor: PuzzlePiece): void {
        const g = geometry();
        if (!g) {
            return;
        }
        for (const member of groupMembers(anchor.group)) {
            if (member === anchor) {
                continue;
            }
            const offset = assembledOffset(anchor, member, g);
            member.rotation = anchor.rotation;
            member.x = anchor.x + offset.x / g.lw;
            member.y = anchor.y + offset.y / g.lh;
            applyPieceToElement(member);
        }
    }

    let solvedElement: HTMLElement | null = null;
    let solvedActive = false;

    // Once every piece belongs to one group the puzzle is complete: show the whole image instead.
    function refreshSolved(live = false): void {
        const pieces = puzzle?.pieces ?? [];
        const g = geometry();
        const first = pieces[0];
        const solved =
            !!puzzle &&
            !!g &&
            !!solvedElement &&
            !!first &&
            pieces.length > 1 &&
            pieces.every((piece) => piece.group === first.group);
        piecesLayer.classList.toggle("is-solved", solved);
        if (!solved || !puzzle || !g || !solvedElement || !first) {
            solvedActive = false;
            if (solvedElement) {
                solvedElement.hidden = true;
            }
            return;
        }
        const cx = pieces.reduce((sum, piece) => sum + piece.x, 0) / pieces.length;
        const cy = pieces.reduce((sum, piece) => sum + piece.y, 0) / pieces.length;
        const from = toScreen(cx, cy);
        const viewTurn = viewRotated ? 90 : 0;
        const transformOf = (angle: number, size: number): string =>
            `translate(-50%, -50%) rotate(${angle}deg) scale(${size})`;
        const animate = live && !solvedActive;
        solvedActive = true;
        solvedElement.hidden = false;
        solvedElement.style.width = `${g.pw * puzzle.columns}px`;
        solvedElement.style.height = `${g.ph * puzzle.rows}px`;
        // Once complete the image rests upright in the middle of the stage.
        solvedElement.style.left = "50%";
        solvedElement.style.top = "50%";
        solvedElement.style.transform = transformOf(viewTurn, 1);
        onSolved(animate);
        solvedElement.getAnimations().forEach((animation) => animation.cancel());
        if (animate) {
            solvedElement.animate(
                [
                    {
                        left: `${from.x * 100}%`,
                        top: `${from.y * 100}%`,
                        transform: transformOf(first.rotation + viewTurn, 1),
                    },
                    { offset: 0.7, transform: transformOf(viewTurn, 1.08) },
                    { left: "50%", top: "50%", transform: transformOf(viewTurn, 1) },
                ],
                { duration: 1400, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
            );
        }
    }

    function layoutAllGroups(): void {
        const seen = new Set<number>();
        for (const piece of puzzle?.pieces ?? []) {
            if (!seen.has(piece.group)) {
                seen.add(piece.group);
                layoutGroup(piece);
            }
        }
        refreshSolved();
    }

    window.addEventListener("resize", layoutAllGroups);

    // Snaps the dragged group onto a nearby correctly-aligned neighbour; returns true if merged.
    function tryConnect(dragged: PuzzlePiece): boolean {
        const g = geometry();
        if (!puzzle || !g) {
            return false;
        }
        const tolerance = CONNECT_TOLERANCE * Math.min(g.pw, g.ph);
        let best: { mine: PuzzlePiece; other: PuzzlePiece; error: number } | null = null;
        for (const mine of groupMembers(dragged.group)) {
            for (const other of puzzle.pieces) {
                if (
                    other.group === mine.group ||
                    other.rotation !== mine.rotation ||
                    Math.abs(other.col - mine.col) + Math.abs(other.row - mine.row) !== 1
                ) {
                    continue;
                }
                const expected = assembledOffset(mine, other, g);
                const error = Math.hypot(
                    (other.x - mine.x) * g.lw - expected.x,
                    (other.y - mine.y) * g.lh - expected.y,
                );
                if (error <= tolerance && (!best || error < best.error)) {
                    best = { mine, other, error };
                }
            }
        }
        if (!best) {
            return false;
        }
        const { mine, other } = best;
        const oldGroup = mine.group;
        for (const member of groupMembers(oldGroup)) {
            member.group = other.group;
        }
        layoutGroup(other);
        return true;
    }

    function pointerPosition(event: MouseEvent): { x: number; y: number } | null {
        const rect = stage.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
            return null;
        }
        return {
            x: (event.clientX - rect.left) / rect.width,
            y: (event.clientY - rect.top) / rect.height,
        };
    }

    function findPiece(id: number): PuzzlePiece | undefined {
        return puzzle?.pieces.find((piece) => piece.id === id);
    }

    type TurnStart = { piece: PuzzlePiece; x: number; y: number; angle: number };

    function captureTurnStarts(group: number): TurnStart[] {
        return groupMembers(group).map((piece) => ({
            piece,
            x: piece.x,
            y: piece.y,
            angle: Number(pieceElements.get(piece.id)?.dataset.angle) || 0,
        }));
    }

    // Spins a connected group rigidly around its centre; the final state is already applied.
    function animateGroupTurn(starts: TurnStart[]): void {
        const g = geometry();
        if (!g || starts.length < 2) {
            return;
        }
        const cx = starts.reduce((sum, s) => sum + s.x, 0) / starts.length;
        const cy = starts.reduce((sum, s) => sum + s.y, 0) / starts.length;
        const steps = 16;
        const rect = stage.getBoundingClientRect();
        for (const s of starts) {
            const element = pieceElements.get(s.piece.id);
            if (!element) {
                continue;
            }
            const finalScreen = toScreen(s.piece.x, s.piece.y);
            const dx = (s.x - cx) * g.lw;
            const dy = (s.y - cy) * g.lh;
            const finalAngle = Number(element.dataset.angle) || 0;
            const frames: Keyframe[] = [];
            for (let i = 0; i <= steps; i += 1) {
                const u = i / steps;
                const turn = (Math.PI / 2) * u;
                const position = toScreen(
                    cx + (dx * Math.cos(turn) - dy * Math.sin(turn)) / g.lw,
                    cy + (dx * Math.sin(turn) + dy * Math.cos(turn)) / g.lh,
                );
                const shiftX = (position.x - finalScreen.x) * rect.width;
                const shiftY = (position.y - finalScreen.y) * rect.height;
                const angle = s.angle + (finalAngle - s.angle) * u + (viewRotated ? 90 : 0);
                frames.push({
                    transform: `translate(${shiftX}px, ${shiftY}px) translate(-50%, -50%) rotate(${angle}deg)`,
                });
            }
            element.getAnimations().forEach((animation) => animation.cancel());
            element.animate(frames, { duration: 120, easing: "ease" });
        }
    }

    function rotatePiece(id: number): void {
        const piece = findPiece(id);
        if (!piece) {
            return;
        }
        const starts = captureTurnStarts(piece.group);
        piece.rotation = ((piece.rotation + 90) % 360) as PieceRotation;
        const g = geometry();
        const members = groupMembers(piece.group);
        const centre = (): { x: number; y: number } => ({
            x: members.reduce((sum, m) => sum + m.x, 0) / members.length,
            y: members.reduce((sum, m) => sum + m.y, 0) / members.length,
        });
        const before = centre();
        applyPieceToElement(piece);
        layoutGroup(piece);
        if (g && members.length > 1) {
            // Keep the group's centre fixed so it turns around its middle.
            const after = centre();
            for (const member of members) {
                member.x += before.x - after.x;
                member.y += before.y - after.y;
                applyPieceToElement(member);
            }
        }
        animateGroupTurn(starts);
        emitPieceChange(piece);
    }

    let drag: { id: number; pointerId: number; dx: number; dy: number } | null = null;
    let lastPieceSent = 0;

    piecesLayer.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || drag) {
            return;
        }
        const element = (event.target as HTMLElement).closest<HTMLElement>(".game-piece");
        const position = pointerPosition(event);
        const piece = element ? findPiece(Number(element.dataset.id)) : undefined;
        if (!element || !position || !piece) {
            return;
        }
        event.preventDefault();
        const screen = toScreen(piece.x, piece.y);
        drag = {
            id: piece.id,
            pointerId: event.pointerId,
            dx: screen.x - position.x,
            dy: screen.y - position.y,
        };
        element.setPointerCapture(event.pointerId);
        for (const member of groupMembers(piece.group)) {
            pieceElements.get(member.id)?.classList.add("is-dragging");
            raisePiece(member.id);
        }
    });

    piecesLayer.addEventListener("pointermove", (event) => {
        if (!drag || event.pointerId !== drag.pointerId) {
            return;
        }
        const piece = findPiece(drag.id);
        const position = pointerPosition(event);
        if (!piece || !position) {
            return;
        }
        const element = pieceElements.get(drag.id);
        const rect = stage.getBoundingClientRect();
        const quarterTurn =
            (Math.round((Number(element?.dataset.angle) || 0) / 90) + (viewRotated ? 1 : 0)) %
                2 ===
            1;
        const boxWidth = element
            ? (quarterTurn ? element.offsetHeight : element.offsetWidth) - 2 * cutPad
            : 0;
        const boxHeight = element
            ? (quarterTurn ? element.offsetWidth : element.offsetHeight) - 2 * cutPad
            : 0;
        const marginX = rect.width > 0 ? Math.min(0.5, boxWidth / 2 / rect.width) : 0;
        const marginY = rect.height > 0 ? Math.min(0.5, boxHeight / 2 / rect.height) : 0;
        const screenX = Math.min(1 - marginX, Math.max(marginX, position.x + drag.dx));
        const screenY = Math.min(1 - marginY, Math.max(marginY, position.y + drag.dy));
        const logical = toLogical(screenX, screenY);
        piece.x = logical.x;
        piece.y = logical.y;
        applyPieceToElement(piece);
        layoutGroup(piece);
        const now = performance.now();
        if (now - lastPieceSent >= CURSOR_SEND_INTERVAL_MS) {
            lastPieceSent = now;
            emitPieceChange(piece);
        }
    });

    function endDrag(event: PointerEvent): void {
        if (!drag || event.pointerId !== drag.pointerId) {
            return;
        }
        const piece = findPiece(drag.id);
        for (const element of piecesLayer.querySelectorAll(".is-dragging")) {
            element.classList.remove("is-dragging");
        }
        drag = null;
        if (piece) {
            let merged = false;
            for (let i = 0; i < 8 && tryConnect(piece); i += 1) {
                merged = true;
            }
            refreshSolved(true);
            if (merged) {
                playSound("connect");
                for (const member of groupMembers(piece.group)) {
                    if (member !== piece) {
                        onPieceChange({ ...pieceUpdateOf(member), follow: true });
                    }
                }
                emitPieceChange(piece);
            } else {
                emitPieceChange(piece);
            }
        }
    }
    piecesLayer.addEventListener("pointerup", endDrag);
    piecesLayer.addEventListener("pointercancel", endDrag);

    stage.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        const element = (event.target as HTMLElement).closest<HTMLElement>(".game-piece");
        const id = drag ? drag.id : element ? Number(element.dataset.id) : null;
        if (id !== null) {
            rotatePiece(id);
        }
    });

    function createCursorElement(id: string, name: string): HTMLElement {
        const color = cursorColor(id);
        const element = document.createElement("div");
        element.className = "game-cursor";
        element.style.setProperty("--cursor-color", color);

        const svgNs = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(svgNs, "svg");
        svg.setAttribute("viewBox", "0 0 16 22");
        svg.setAttribute("width", "16");
        svg.setAttribute("height", "22");
        const path = document.createElementNS(svgNs, "path");
        path.setAttribute("d", "M1 1 L1 17 L5.5 13 L8.5 20 L11 19 L8 12 L14 12 Z");
        path.setAttribute("fill", color);
        path.setAttribute("stroke", "#fff");
        path.setAttribute("stroke-width", "1.2");
        svg.append(path);

        const label = document.createElement("span");
        label.textContent = name;
        element.append(svg, label);
        return element;
    }

    let lastSent = 0;
    stage.addEventListener("mousemove", (event) => {
        const now = performance.now();
        if (now - lastSent < CURSOR_SEND_INTERVAL_MS) {
            return;
        }
        const rect = stage.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
            return;
        }
        lastSent = now;
        const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
        const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
        const logical = toLogical(x, y);
        onLocalCursor(logical.x, logical.y);
    });

    function removeCursor(id: string): void {
        const entry = cursors.get(id);
        if (!entry) {
            return;
        }
        entry.element.remove();
        cursors.delete(id);
    }

    return {
        setImage(src) {
            imageToken += 1;
            const token = imageToken;
            if (!src) {
                stage.style.removeProperty("--puzzle-image");
                return;
            }
            stage.style.setProperty("--puzzle-image", `url("${src}")`);
            const image = new Image();
            image.onload = () => {
                if (token === imageToken && image.naturalWidth > 0) {
                    aspect = image.naturalHeight / image.naturalWidth;
                    layoutPieces();
                }
            };
            image.src = src;
        },
        setPuzzle(state) {
            puzzle = state;
            renderPieces();
        },
        updatePiece(update) {
            const dragged = drag ? findPiece(drag.id) : undefined;
            if (dragged && (dragged.id === update.id || dragged.group === update.group)) {
                return;
            }
            const piece = findPiece(update.id);
            if (!piece) {
                return;
            }
            const turning =
                piece.group === (update.group ?? piece.group) &&
                (piece.rotation + 90) % 360 === update.rotation;
            const starts = turning ? captureTurnStarts(piece.group) : [];
            piece.x = update.follow ? piece.x : update.x;
            piece.y = update.follow ? piece.y : update.y;
            piece.rotation = update.rotation;
            if (update.group !== undefined) {
                piece.group = update.group;
            }
            applyPieceToElement(piece);
            if (update.follow) {
                return;
            }
            layoutGroup(piece);
            animateGroupTurn(starts);
            for (const member of groupMembers(piece.group)) {
                raisePiece(member.id);
            }
            refreshSolved(true);
        },
        setCursor(id, name, x, y) {
            if (!Number.isFinite(x) || !Number.isFinite(y)) {
                return;
            }
            let entry = cursors.get(id);
            if (!entry) {
                const element = createCursorElement(id, name);
                cursorsLayer.append(element);
                entry = { element, x, y };
                cursors.set(id, entry);
            }
            entry.x = Math.min(1, Math.max(0, x));
            entry.y = Math.min(1, Math.max(0, y));
            placeCursor(entry);
        },
        removeCursor,
        reset() {
            for (const id of [...cursors.keys()]) {
                removeCursor(id);
            }
            puzzle = null;
            drag = null;
            pieceElements.clear();
            solvedElement = null;
            piecesLayer.classList.remove("is-solved");
            piecesLayer.replaceChildren();
            stage.style.removeProperty("--puzzle-image");
        },
    };
}
