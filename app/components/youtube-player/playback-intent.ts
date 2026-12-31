/** Retain only the latest seek intent until the selected recording is ready. */
export function createSeekQueue() {
    let pending: number | null = null;
    let seek: ((seconds: number) => void) | null = null;
    return {
        request(seconds: unknown): boolean {
            if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return false;
            if (seek) seek(seconds);
            else pending = seconds;
            return true;
        },
        ready(handler: (seconds: number) => void) {
            seek = handler;
            if (pending !== null) {
                const seconds = pending;
                pending = null;
                seek(seconds);
            }
        },
        reset() {
            pending = null;
            seek = null;
        },
    };
}
