import * as fs from "node:fs";
import * as path from "node:path";

export interface LifecycleBlock {
    create_before_destroy?: boolean;
    prevent_destroy?: boolean;
    ignore_changes?: string[];
    replace_triggered_by?: string[];
}

export interface ResourceDefinition {
    type: string;
    name: string;
    properties: Record<string, any>;
    lifecycle?: LifecycleBlock;
}

export interface InfrastructureIntent {
    provider?: Record<string, any>;
    resources?: ResourceDefinition[];
    data_sources?: ResourceDefinition[];
}

export function generateConfig(intent: InfrastructureIntent) {
    const tfJson: any = {
        provider: {
            aws: intent.provider || { region: process.env.AWS_REGION || "ap-south-1" }
        }
    };

    if (intent.resources && intent.resources.length > 0) {
        tfJson.resource = {};
        for (const res of intent.resources) {
            if (!tfJson.resource[res.type]) {
                tfJson.resource[res.type] = {};
            }
            const block: Record<string, any> = { ...res.properties };
            if (res.lifecycle && Object.keys(res.lifecycle).length > 0) {
                block.lifecycle = res.lifecycle;
            }
            tfJson.resource[res.type][res.name] = block;
        }
    }

    if (intent.data_sources && intent.data_sources.length > 0) {
        tfJson.data = {};
        for (const ds of intent.data_sources) {
            if (!tfJson.data[ds.type]) {
                tfJson.data[ds.type] = {};
            }
            tfJson.data[ds.type][ds.name] = ds.properties;
        }
    }

    const terraformPath = path.join(process.cwd(), "terraform-workspace", "main.tf.json");

    // Remove the old HCL file if it exists so Terraform relies only on the new JSON configuration
    const oldHclPath = path.join(process.cwd(), "terraform-workspace", "main.tf");
    if (fs.existsSync(oldHclPath)) {
        fs.unlinkSync(oldHclPath);
    }

    fs.writeFileSync(terraformPath, JSON.stringify(tfJson, null, 2));
}
