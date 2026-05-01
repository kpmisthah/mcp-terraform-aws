import * as fs from "node:fs";
import * as path from "node:path";
import type { InfrastructureIntent, ResourceDefinition } from "./configGenerator.js";
import type { PlanIntentInput } from "./schemas.js";

const INTENT_PATH = path.join(process.cwd(), "terraform-workspace", "intent.json");

export function loadIntent(): InfrastructureIntent {
    if (!fs.existsSync(INTENT_PATH)) {
        return {};
    }
    try {
        return JSON.parse(fs.readFileSync(INTENT_PATH, "utf-8")) as InfrastructureIntent;
    } catch {
        return {};
    }
}

export function saveIntent(intent: InfrastructureIntent): void {
    fs.writeFileSync(INTENT_PATH, JSON.stringify(intent, null, 2));
}

export function clearIntent(): void {
    if (fs.existsSync(INTENT_PATH)) {
        fs.unlinkSync(INTENT_PATH);
    }
}

function upsert<T extends ResourceDefinition>(list: T[], incoming: T): T[] {
    const idx = list.findIndex(r => r.type === incoming.type && r.name === incoming.name);
    if (idx >= 0) {
        const next = list.slice();
        next[idx] = incoming;
        return next;
    }
    return [...list, incoming];
}

export function mergeIntent(
    existing: InfrastructureIntent,
    incoming: PlanIntentInput
): InfrastructureIntent {
    let resources: ResourceDefinition[] = existing.resources ? [...existing.resources] : [];
    let dataSources: ResourceDefinition[] = existing.data_sources ? [...existing.data_sources] : [];

    if (incoming.remove && incoming.remove.length > 0) {
        const removeKeys = new Set(incoming.remove.map(r => `${r.type}.${r.name}`));
        resources = resources.filter(r => !removeKeys.has(`${r.type}.${r.name}`));
        dataSources = dataSources.filter(d => !removeKeys.has(`${d.type}.${d.name}`));
    }

    if (incoming.resources) {
        for (const r of incoming.resources) {
            resources = upsert(resources, r as ResourceDefinition);
        }
    }
    if (incoming.data_sources) {
        for (const d of incoming.data_sources) {
            dataSources = upsert(dataSources, d as ResourceDefinition);
        }
    }

    const merged: InfrastructureIntent = {
        provider: incoming.provider ?? existing.provider
    };
    if (resources.length > 0) merged.resources = resources;
    if (dataSources.length > 0) merged.data_sources = dataSources;

    return merged;
}
