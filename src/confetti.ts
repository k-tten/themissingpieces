const COLORS = ["#e85385", "#f5a65b", "#6fb1f0", "#9c76c8", "#3fae6a", "#f2d14b"];
const PIECES_PER_SIDE = 55;

// Bursts confetti from the left and right edges of the screen.
export function launchConfetti(): void {
    const layer = document.createElement("div");
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText =
        "position:fixed;inset:0;z-index:40;overflow:hidden;pointer-events:none;";
    document.body.append(layer);

    const width = window.innerWidth;
    const height = window.innerHeight;
    let longest = 0;

    for (const side of [-1, 1]) {
        for (let i = 0; i < PIECES_PER_SIDE; i += 1) {
            const piece = document.createElement("div");
            const size = 6 + Math.random() * 7;
            piece.style.cssText = `position:absolute;top:0;left:0;width:${size}px;height:${
                size * (0.45 + Math.random() * 0.6)
            }px;background:${COLORS[Math.floor(Math.random() * COLORS.length)]};border-radius:${
                Math.random() < 0.3 ? "50%" : "1px"
            };`;
            layer.append(piece);

            const startX = side === -1 ? -10 : width + 10;
            const startY = height * (0.2 + Math.random() * 0.45);
            const duration = 3200 + Math.random() * 1800;
            const seconds = duration / 1000;
            const vx = -side * width * (0.12 + Math.random() * 0.2);
            const vy = -height * (0.45 + Math.random() * 0.55);
            // Gravity is chosen so every piece falls past the bottom edge by the end.
            const gravity = (2 * (height + 30 - startY - vy * seconds)) / (seconds * seconds);
            const spin = (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720);
            const flutter = 3 + Math.random() * 4;
            longest = Math.max(longest, duration);

            const steps = 36;
            const frames: Keyframe[] = [];
            for (let step = 0; step <= steps; step += 1) {
                const progress = step / steps;
                const t = progress * seconds;
                const x = startX + vx * t;
                const y = startY + vy * t + 0.5 * gravity * t * t;
                const tilt = Math.cos(progress * flutter * Math.PI);
                frames.push({
                    transform: `translate(${x}px, ${y}px) rotate(${spin * progress}deg) scaleY(${tilt})`,
                    opacity: progress > 0.8 ? (1 - progress) / 0.2 : 1,
                });
            }

            piece.animate(frames, {
                duration,
                delay: Math.random() * 400,
                easing: "linear",
                fill: "both",
            });
        }
    }

    window.setTimeout(() => layer.remove(), longest + 700);
}
