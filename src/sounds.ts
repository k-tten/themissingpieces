export type SoundName =
    | "click"
    | "connect"
    | "success"
    | "info"
    | "error"
    | "complete";

const VOLUMES: Record<SoundName, number> = {
    click: 0.35,
    connect: 0.5,
    success: 0.5,
    info: 0.4,
    error: 0.45,
    complete: 0.6,
};

const cache = new Map<SoundName, HTMLAudioElement>();

export function playSound(name: SoundName): void {
    let source = cache.get(name);
    if (!source) {
        source = new Audio(`./sounds/${name}.wav`);
        source.preload = "auto";
        cache.set(name, source);
    }
    // Clones let the same sound overlap itself.
    const instance = source.cloneNode() as HTMLAudioElement;
    instance.volume = VOLUMES[name];
    instance.play().catch(() => undefined);
}
