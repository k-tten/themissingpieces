export type NotificationKind = "info" | "success" | "error";

import { playSound } from "./sounds";

export function createStatusUi(
    appMessage: HTMLParagraphElement,
    toastStack: HTMLDivElement,
): {
    showMessage: (message: string, kind?: "info" | "error") => void;
    notify: (message: string, kind?: NotificationKind) => void;
} {
    return {
        showMessage(message, kind = "info") {
            appMessage.textContent = message;
            appMessage.dataset.kind = kind;
        },
        notify(message, kind = "info") {
            const toast = document.createElement("div");
            toast.className = `toast toast--${kind}`;
            toast.setAttribute("role", kind === "error" ? "alert" : "status");
            toast.textContent = message;
            toastStack.append(toast);
            playSound(kind);
            window.setTimeout(() => {
                toast.classList.add("toast--leaving");
                toast.addEventListener("animationend", () => toast.remove());
                window.setTimeout(() => toast.remove(), 600);
            }, 8000);
        },
    };
}
