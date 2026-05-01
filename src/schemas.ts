import { z } from "zod";

export const ALLOWED_RESOURCE_TYPES = [
    "aws_vpc",
    "aws_subnet",
    "aws_internet_gateway",
    "aws_route_table",
    "aws_route_table_association",
    "aws_security_group",
    "aws_instance",
    "aws_s3_bucket",
    "aws_key_pair"
] as const;

export const ALLOWED_DATA_SOURCE_TYPES = [
    "aws_vpc",
    "aws_subnet",
    "aws_ami",
    "aws_availability_zones",
    "aws_caller_identity",
    "aws_region"
] as const;

export const lifecycleSchema = z.object({
    create_before_destroy: z.boolean().optional(),
    prevent_destroy: z.boolean().optional(),
    ignore_changes: z.array(z.string()).optional().describe("Attribute names to ignore on update, e.g. [\"tags\", \"ami\"]"),
    replace_triggered_by: z.array(z.string()).optional().describe("Resource references that force replacement, e.g. [\"${aws_instance.foo.id}\"]")
}).describe("Optional Terraform lifecycle meta-arguments. Use ignore_changes to keep updates in-place when an attribute would otherwise force replacement.");

function validatePropertyFormats(
    data: { properties?: Record<string, any> },
    ctx: z.RefinementCtx
) {
    if (data.properties && data.properties.cidr_block) {
        const cidrRegex = /^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/;
        if (!cidrRegex.test(data.properties.cidr_block)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["properties", "cidr_block"],
                message: `Invalid IPv4 CIDR block format: ${data.properties.cidr_block}. Expected format: x.x.x.x/x`
            });
        }
    }
    if (data.properties && data.properties.ami) {
        if (!data.properties.ami.startsWith("ami-")) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["properties", "ami"],
                message: `Invalid AMI format: ${data.properties.ami}. AMIs must start with 'ami-'`
            });
        }
    }
}

export const resourceSchema = z.object({
    type: z.enum(ALLOWED_RESOURCE_TYPES).describe(
        `The Terraform resource type. Must be one of the allowed types: ${ALLOWED_RESOURCE_TYPES.join(", ")}. ` +
        `Calls referencing other types are rejected at the schema layer.`
    ),
    name: z.string().describe("The logical name for the resource. CRITICAL: reuse the SAME name across calls when modifying an existing resource — renaming will cause Terraform to destroy and recreate it."),
    properties: z.record(z.string(), z.any()).describe("The key-value pairs of properties for this resource"),
    lifecycle: lifecycleSchema.optional()
}).superRefine(validatePropertyFormats);

export const dataSourceSchema = z.object({
    type: z.enum(ALLOWED_DATA_SOURCE_TYPES).describe(
        `The Terraform data source type. Must be one of the allowed types: ${ALLOWED_DATA_SOURCE_TYPES.join(", ")}.`
    ),
    name: z.string().describe("The logical name for the data source"),
    properties: z.record(z.string(), z.any()).describe("The key-value pairs of properties for this data source")
}).superRefine(validatePropertyFormats);

export const removeAddressSchema = z.object({
    type: z.string().describe("Type of the resource or data source to remove, e.g. aws_instance"),
    name: z.string().describe("Logical name of the resource or data source to remove")
});

export const intentSchema = z.object({
    provider: z.record(z.string(), z.any()).optional().describe("Optional override for the AWS provider block"),
    resources: z.array(resourceSchema).optional().describe(
        "Resources to ADD or UPDATE in the desired state. Existing resources NOT included here are preserved — they are NOT deleted. To remove a resource, list it under `remove`."
    ),
    data_sources: z.array(dataSourceSchema).optional().describe(
        "Data sources to ADD or UPDATE in the desired state. Same merge semantics as `resources`."
    ),
    remove: z.array(removeAddressSchema).optional().describe(
        "Resources or data sources to REMOVE from the desired state. Their entries are dropped from the merged intent and Terraform will destroy them on the next apply."
    )
});

export type PlanIntentInput = z.infer<typeof intentSchema>;
