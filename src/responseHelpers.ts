export function parseStateList(output: string | undefined): string[] {
    if (!output) return [];
    return output.split("\n").map(s => s.trim()).filter(Boolean);
}

export function tryParseJson<T = any>(s: string | undefined): T | null {
    if (!s) return null;
    try {
        return JSON.parse(s) as T;
    } catch {
        return null;
    }
}

export function respond(payload: Record<string, any>) {
    return {
        content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }]
    };
}
