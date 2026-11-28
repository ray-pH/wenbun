/** Hz ticks stay on a 100 Hz grid even when the display limits are 50–650 Hz. */
export function frequencyTicks(minimum: number, maximum: number) {
    const first = Math.ceil(minimum / 100) * 100;
    return Array.from({ length: Math.max(0, Math.floor((maximum - first) / 100) + 1) }, (_, i) => first + i * 100);
}
