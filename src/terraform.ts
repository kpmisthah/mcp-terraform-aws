import { execSync } from "node:child_process";
import * as path from "node:path";

const WORKSPACE_DIR = path.join(process.cwd(), "terraform-workspace");

export interface TerraformResult {
    success: boolean;
    output?: string;
    error?: string;
}

function runTerraformCommand(command: string): TerraformResult {
    try {
        const output = execSync(`terraform ${command}`, {
            cwd: WORKSPACE_DIR,
            stdio: ["ignore", "pipe", "pipe"],
            encoding: "utf-8"
        });
        return { success: true, output };
    } catch (err: any) {
        const stdout = err.stdout ? err.stdout.toString() : "";
        const stderr = err.stderr ? err.stderr.toString() : "";
        const combined = [stdout, stderr].filter(Boolean).join("\n").trim();
        return {
            success: false,
            error: combined || err.message  
        };
    }
}

export const terraform = {
    init: () => runTerraformCommand("init -no-color"),
    plan: () => runTerraformCommand("plan -no-color -out=tfplan"),
    apply: () => runTerraformCommand("apply -no-color -auto-approve tfplan"),
    destroy: () => runTerraformCommand("destroy -no-color -auto-approve"),
    showPlanJson: () => runTerraformCommand("show -no-color -json tfplan"),
    outputJson: () => runTerraformCommand("output -no-color -json"),
    stateList: () => runTerraformCommand("state list")
};
