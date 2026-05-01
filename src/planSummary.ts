export interface PlanSummary {
    create: number;
    update: number;
    delete: number;
    replace: number;
    "no-op": number;
    read: number;
}

export interface PlanChange {
    address: string;
    type: string;
    name: string;
    action: string;
}

export function emptySummary(): PlanSummary {
    return { create: 0, update: 0, delete: 0, replace: 0, "no-op": 0, read: 0 };
}

export function summarizePlan(planJson: string): { summary: PlanSummary; changes: PlanChange[] } {
    const summary = emptySummary();
    const changes: PlanChange[] = [];

    let parsed: any;
    try {
        parsed = JSON.parse(planJson);
    } catch {
        return { summary, changes };
    }

    const resourceChanges: any[] = parsed.resource_changes || [];
    for (const rc of resourceChanges) {
        const actions: string[] = rc.change?.actions || [];
        let action: string;
        if (actions.length === 2 && actions.includes("create") && actions.includes("delete")) {
            action = "replace";
        } else if (actions.length === 1) {
            action = actions[0];
        } else {
            action = actions.join("+");
        }
        if (action in summary) {
            (summary as any)[action]++;
        }
        changes.push({
            address: rc.address,
            type: rc.type,
            name: rc.name,
            action
        });
    }
    return { summary, changes };
}
