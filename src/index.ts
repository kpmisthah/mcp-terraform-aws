import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { terraform } from "./terraform.js";
import { generateConfig } from "./configGenerator.js";
import { logAudit } from "./logger.js";
import { loadIntent, saveIntent, clearIntent, mergeIntent } from "./intentStore.js";
import { intentSchema } from "./schemas.js";
import { summarizePlan, emptySummary } from "./planSummary.js";
import { parseStateList, tryParseJson, respond } from "./responseHelpers.js";

const server = new McpServer({
    name: "terraform-mcp-server",
    version: "1.0.0",
});

server.tool(
    "plan_infrastructure",
    "Generates Terraform JSON configuration and runs terraform plan. Returns a structured summary (counts of create/update/delete/replace, per-resource changes, and currently-managed addresses) so you can verify the diff before applying. Use this first to preview changes.",
    {
        intent: intentSchema.describe("The structured definition of the AWS infrastructure to create or modify")
    },
    async ({ intent }) => {
        logAudit("plan_infrastructure", "ATTEMPT", "Starting infrastructure plan");
        try {
            const existingIntent = loadIntent();
            const mergedIntent = mergeIntent(existingIntent, intent);
            saveIntent(mergedIntent);
            generateConfig(mergedIntent);

            const initResult = terraform.init();
            if (!initResult.success) {
                logAudit("plan_infrastructure", "FAILED", "Terraform init failed");
                return respond({
                    action: "plan_infrastructure",
                    status: "FAILED",
                    step: "init",
                    error: initResult.error
                });
            }

            const planResult = terraform.plan();
            if (!planResult.success) {
                logAudit("plan_infrastructure", "FAILED", "Terraform plan failed");
                return respond({
                    action: "plan_infrastructure",
                    status: "FAILED",
                    step: "plan",
                    error: planResult.error,
                    raw_output: planResult.error
                });
            }

            const showResult = terraform.showPlanJson();
            const { summary, changes } = showResult.success && showResult.output
                ? summarizePlan(showResult.output)
                : { summary: emptySummary(), changes: [] };

            const stateResult = terraform.stateList();
            const currentlyManaged = stateResult.success ? parseStateList(stateResult.output) : [];

            const desiredAddresses: string[] = [
                ...(mergedIntent.resources ?? []).map(r => `${r.type}.${r.name}`),
                ...(mergedIntent.data_sources ?? []).map(d => `data.${d.type}.${d.name}`)
            ];

            logAudit(
                "plan_infrastructure",
                "SUCCESS",
                `Plan generated: +${summary.create} ~${summary.update} -${summary.delete} replace=${summary.replace} desired=${desiredAddresses.length}`
            );

            return respond({
                action: "plan_infrastructure",
                status: "SUCCESS",
                summary,
                changes,
                currently_managed: currentlyManaged,
                desired_state: desiredAddresses,
                raw_output: planResult.output
            });
        } catch (err: any) {
            logAudit("plan_infrastructure", "FAILED", `Error generating configuration: ${err.message}`);
            return respond({
                action: "plan_infrastructure",
                status: "FAILED",
                step: "config_generation",
                error: err.message
            });
        }
    }
);

server.tool(
    "apply_infrastructure",
    "Runs terraform apply against the saved plan. If the saved plan contains destroys or replacements, you MUST first ask the user to review the destructive changes (visible in the plan summary), and only then call this tool with confirm_destructive set to \"I_CONFIRM_DESTRUCTIVE_CHANGES\". For purely additive/in-place updates, omit the confirmation. Returns a structured response with apply status, resources in state, and Terraform outputs.",
    {
        confirm_destructive: z.string().optional().describe(
            "Required when the saved plan would destroy or replace any resource. Set to \"I_CONFIRM_DESTRUCTIVE_CHANGES\" only after the user has reviewed the plan summary and approved. Omit when the plan only adds or updates."
        )
    },
    async ({ confirm_destructive }) => {
        logAudit("apply_infrastructure", "ATTEMPT", "Applying infrastructure changes");

        const showResult = terraform.showPlanJson();
        if (!showResult.success || !showResult.output) {
            logAudit("apply_infrastructure", "FAILED", "Could not inspect saved plan");
            return respond({
                action: "apply_infrastructure",
                status: "FAILED",
                step: "show_plan",
                error: showResult.error ?? "No saved plan found. Run plan_infrastructure first."
            });
        }
        const { summary } = summarizePlan(showResult.output);

        const isDestructive = summary.delete > 0 || summary.replace > 0;
        if (isDestructive && confirm_destructive !== "I_CONFIRM_DESTRUCTIVE_CHANGES") {
            logAudit(
                "apply_infrastructure",
                "REJECTED",
                `Destructive plan blocked: -${summary.delete} replace=${summary.replace}`
            );
            return respond({
                action: "apply_infrastructure",
                status: "REJECTED",
                reason: "destructive_changes_require_confirmation",
                summary,
                message: `This plan would destroy ${summary.delete} and replace ${summary.replace} resource(s). Show the plan summary to the user, get explicit approval, then re-call apply_infrastructure with confirm_destructive: "I_CONFIRM_DESTRUCTIVE_CHANGES".`
            });
        }

        const applyResult = terraform.apply();
        if (!applyResult.success) {
            logAudit("apply_infrastructure", "FAILED", "Terraform apply failed");
            return respond({
                action: "apply_infrastructure",
                status: "FAILED",
                step: "apply",
                error: applyResult.error
            });
        }

        const outputResult = terraform.outputJson();
        const outputs = outputResult.success ? tryParseJson<Record<string, any>>(outputResult.output) ?? {} : {};

        const stateResult = terraform.stateList();
        const resources = stateResult.success ? parseStateList(stateResult.output) : [];

        logAudit(
            "apply_infrastructure",
            "SUCCESS",
            `Applied (${isDestructive ? "destructive" : "non-destructive"}); ${resources.length} resources in state`
        );
        return respond({
            action: "apply_infrastructure",
            status: "SUCCESS",
            destructive: isDestructive,
            summary,
            resources,
            outputs,
            raw_output: applyResult.output
        });
    }
);

server.tool(
    "destroy_infrastructure",
    "Runs terraform destroy to tear down all managed infrastructure. CRITICAL: You must ask the user to provide the required confirmation string before calling this tool. Do NOT guess or auto-fill the confirmation parameter.",
    {
        confirmation: z.string().describe("The exact confirmation string provided by the user. You must ask the user for this string — do not guess it.")
    },
    async ({ confirmation }) => {
        logAudit("destroy_infrastructure", "ATTEMPT", "Teardown requested");

        if (confirmation !== "I_CONFIRM_TEARDOWN") {
            logAudit("destroy_infrastructure", "REJECTED", `Invalid confirmation: "${confirmation}"`);
            return respond({
                action: "destroy_infrastructure",
                status: "REJECTED",
                error: `Invalid confirmation string: "${confirmation}". Ask the user for the exact confirmation string required to proceed with teardown.`
            });
        }

        const stateBefore = terraform.stateList();
        const managedBefore = stateBefore.success ? parseStateList(stateBefore.output) : [];

        const destroyResult = terraform.destroy();
        if (!destroyResult.success) {
            logAudit("destroy_infrastructure", "FAILED", "Terraform destroy failed");
            return respond({
                action: "destroy_infrastructure",
                status: "FAILED",
                step: "destroy",
                error: destroyResult.error
            });
        }

        clearIntent();

        logAudit("destroy_infrastructure", "SUCCESS", `Destroyed ${managedBefore.length} resources`);
        return respond({
            action: "destroy_infrastructure",
            status: "SUCCESS",
            destroyed: managedBefore,
            raw_output: destroyResult.output
        });
    }
);

async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
}

main().catch(console.error);
