interface HueBin {
    weight: number;
    r: number;
    g: number;
    b: number;
    hue: number;
}

const HUE_BINS = 24;
const SAMPLE_SIZE = 48;
const MIN_SATURATION = 0.2;
const MIN_VALUE = 0.15;

function toHsv(r: number, g: number, b: number): [number, number, number] {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    let hue = 0;
    if (delta > 0) {
        if (max === r) {
            hue = ((g - b) / delta) % 6;
        } else if (max === g) {
            hue = (b - r) / delta + 2;
        } else {
            hue = (r - g) / delta + 4;
        }
        hue *= 60;
        if (hue < 0) {
            hue += 360;
        }
    }
    return [hue, max === 0 ? 0 : delta / max, max / 255];
}

function hueDistance(first: number, second: number): number {
    const diff = Math.abs(first - second) % 360;
    return diff > 180 ? 360 - diff : diff;
}

function toCss(color: { r: number; g: number; b: number }): string {
    return `rgb(${Math.round(color.r)} ${Math.round(color.g)} ${Math.round(color.b)})`;
}

function rotateHue(color: HueBin, degrees: number): string {
    const [hue, saturation, value] = toHsv(color.r, color.g, color.b);
    return `hsl(${Math.round((hue + degrees) % 360)} ${Math.round(
        Math.max(saturation, 0.5) * 100,
    )}% ${Math.round(Math.min(Math.max(value * 55, 40), 60))}%)`;
}

// Greyscale or near-greyscale images have no usable hue, so use their darkest and lightest tones.
function pickLightAndDark(pixels: Uint8ClampedArray): [string, string] | null {
    const samples: { luma: number; r: number; g: number; b: number }[] = [];
    for (let offset = 0; offset < pixels.length; offset += 4) {
        if (pixels[offset + 3] < 200) {
            continue;
        }
        const r = pixels[offset];
        const g = pixels[offset + 1];
        const b = pixels[offset + 2];
        samples.push({ luma: 0.299 * r + 0.587 * g + 0.114 * b, r, g, b });
    }
    if (samples.length === 0) {
        return null;
    }
    samples.sort((first, second) => first.luma - second.luma);
    const third = Math.max(1, Math.floor(samples.length / 3));
    const average = (group: typeof samples) => ({
        r: group.reduce((sum, item) => sum + item.r, 0) / group.length,
        g: group.reduce((sum, item) => sum + item.g, 0) / group.length,
        b: group.reduce((sum, item) => sum + item.b, 0) / group.length,
    });
    return [
        toCss(average(samples.slice(0, third))),
        toCss(average(samples.slice(-third))),
    ];
}

/**
 * Picks two colours from an image for a gradient border.
 *
 * 1. Sample the image at low resolution and group vivid pixels into hue bins,
 *    weighting each pixel by saturation so dull pixels barely count.
 * 2. Score every pair of bins by how much of the image they cover (geometric
 *    mean of their weights) times how far apart their hues are. A hue
 *    difference of 180 degrees (true complementary) scores highest, so a
 *    complementary pair wins when the image contains one, and otherwise the
 *    best-represented pair with the widest hue gap is used.
 * 3. If the image has a single dominant hue, synthesise its complement.
 */
export function pickComplementaryColors(
    image: CanvasImageSource,
    width: number,
    height: number,
): [string, string] | null {
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context || width === 0 || height === 0) {
        return null;
    }
    context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const pixels = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;

    const bins: HueBin[] = Array.from({ length: HUE_BINS }, (_, index) => ({
        weight: 0,
        r: 0,
        g: 0,
        b: 0,
        hue: (index + 0.5) * (360 / HUE_BINS),
    }));

    for (let offset = 0; offset < pixels.length; offset += 4) {
        if (pixels[offset + 3] < 200) {
            continue;
        }
        const r = pixels[offset];
        const g = pixels[offset + 1];
        const b = pixels[offset + 2];
        const [hue, saturation, value] = toHsv(r, g, b);
        if (saturation < MIN_SATURATION || value < MIN_VALUE) {
            continue;
        }
        const bin = bins[Math.min(HUE_BINS - 1, Math.floor(hue / (360 / HUE_BINS)))];
        const weight = saturation * saturation * value;
        bin.weight += weight;
        bin.r += r * weight;
        bin.g += g * weight;
        bin.b += b * weight;
    }

    const colors = bins
        .filter((bin) => bin.weight > 0)
        .map((bin) => ({
            weight: bin.weight,
            r: bin.r / bin.weight,
            g: bin.g / bin.weight,
            b: bin.b / bin.weight,
            hue: bin.hue,
        }));

    if (colors.length === 0) {
        return pickLightAndDark(pixels);
    }

    const dominant = colors.reduce((best, bin) => (bin.weight > best.weight ? bin : best));
    const totalWeight = colors.reduce((sum, bin) => sum + bin.weight, 0);

    let bestPair: [HueBin, HueBin] | null = null;
    let bestScore = 0;
    for (let first = 0; first < colors.length; first += 1) {
        for (let second = first + 1; second < colors.length; second += 1) {
            const a = colors[first];
            const b = colors[second];
            const separation = hueDistance(a.hue, b.hue) / 180;
            const coverage = Math.sqrt(a.weight * b.weight) / totalWeight;
            const score = coverage * separation * separation;
            if (score > bestScore) {
                bestScore = score;
                bestPair = [a, b];
            }
        }
    }

    // Too little of any second hue: use the dominant colour's complement.
    if (!bestPair || bestPair[0] === bestPair[1] || bestScore < 0.002) {
        return [toCss(dominant), rotateHue(dominant, 180)];
    }

    return [toCss(bestPair[0]), toCss(bestPair[1])];
}
