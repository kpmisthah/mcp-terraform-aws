# MCP-Based Infrastructure Provisioning with Terraform

This repository implements a Model Context Protocol (MCP) server that enables Anthropic's Claude to provision and manage AWS infrastructure using natural language. It acts as an intelligent, automated bridge between an LLM and Terraform.

## 🏗️ Architecture

This server is designed to be highly modular, scalable, and extensible. It avoids fragile HCL string concatenation by utilizing **Terraform's native JSON configuration support**. 

Instead of hardcoding a new tool for every AWS resource (e.g., `create_vpc`, `create_subnet`), this server exposes **three powerful generic tools**:

1.  **`plan_infrastructure`**: Accepts a dynamic JSON intent describing *any* combination of AWS resources (VPCs, EC2, Subnets, etc.). It translates this intent into a `main.tf.json` file and executes `terraform plan` to generate a preview.
2.  **`apply_infrastructure`**: Safely executes `terraform apply` based on the previously generated plan to provision the resources in AWS.
3.  **`destroy_infrastructure`**: Executes `terraform destroy` to tear down the environment safely.

Because it relies on the standard `terraform.tfstate` lifecycle within the local `terraform-workspace` directory, operations are **idempotent**, and existing infrastructure can be securely updated without accidental duplication.

---

## 🛠️ Setup & Installation

### Prerequisites
1.  **Node.js**: v18 or higher is required.
2.  **Terraform**: Must be installed and accessible in your system's `PATH`.
3.  **AWS Credentials**: You must configure your AWS credentials so Terraform can authenticate.

### Installation
Clone the repository and install the dependencies:
```bash
npm install
```

### AWS Authentication
The MCP server loads environment variables on startup. Create a `.env` file in the root directory:

```env
AWS_ACCESS_KEY_ID="your_access_key"
AWS_SECRET_ACCESS_KEY="your_secret_key"
AWS_REGION="us-east-1"
# AWS_SESSION_TOKEN="optional_if_using_temporary_credentials"
```

### Building the Server
Compile the TypeScript code into JavaScript:
```bash
npm run build
```

### Running the Server
The server speaks MCP over stdio — it's launched by the Claude client, not by you directly. To verify it boots cleanly outside Claude:
```bash
npm start
```
You should see no output and no exit; the process is waiting for an MCP client on stdin. Press `Ctrl+C` to stop.

---

## 🚀 Connecting to Claude Code (VS Code)

The official Anthropic **Claude Code** extension reads MCP servers from a `.mcp.json` file at your project root (or your user-level `~/.claude.json`). Two ways to register this server:

### Option A — CLI (recommended)
From the project root, run:
```bash
claude mcp add terraform-aws -- node "$(pwd)/dist/index.js"
```
Add `--scope project` to write the config to `.mcp.json` (shared with collaborators) or `--scope user` for a personal global config.

### Option B — Edit `.mcp.json` directly
Create `.mcp.json` in the project root:
```json
{
  "mcpServers": {
    "terraform-aws": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-terraform-aws/dist/index.js"],
      "env": {
        "AWS_ACCESS_KEY_ID": "your_access_key",
        "AWS_SECRET_ACCESS_KEY": "your_secret_key",
        "AWS_REGION": "ap-south-1"
      }
    }
  }
}
```
*If you keep credentials in `.env`, omit the `env` block — `dotenv` loads it on startup.*

### Verify
1. Reload the VS Code window (`Cmd/Ctrl+Shift+P` → "Developer: Reload Window").
2. In a new Claude chat, run `/mcp` — you should see `terraform-aws` listed with three tools: `plan_infrastructure`, `apply_infrastructure`, `destroy_infrastructure`.

> **Claude Desktop**: same `mcpServers` block, but in `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows). Restart the desktop app after editing.

---

## 💬 Example Prompts

Once connected, try these natural-language requests in Claude. Each one demonstrates a specific capability of the server.

**1. Plan a network foundation** — *plan preview, input validation*
> "Plan an AWS VPC named `interview_vpc` with CIDR `10.0.0.0/16`."

**2. Multi-step context awareness** — *partial intent merges into existing state*
> "Now add a subnet `interview_subnet` with CIDR `10.0.1.0/24` inside that VPC."
>
> The plan will show **2 to add** even though you only mentioned the subnet — the VPC was preserved from the previous turn via `intent.json`.

**3. Review and apply** — *plan-then-apply discipline*
> "The plan looks good. Apply it."

**4. In-place update via lifecycle** — *update, not recreate*
> "Add a tag `Environment=Production` to the VPC and re-plan."
>
> The plan will show `update: 1`, not `replace: 1` — Terraform mutates the resource in place.

**5. Idempotency check** — *no duplicates*
> "Re-plan the same intent."
>
> Output: `Plan: 0 to add, 0 to change, 0 to destroy.` State is reconciled, not duplicated.

**6. Safe teardown** — *destructive-action safeguard*
> "Destroy all the managed infrastructure."
>
> The model will refuse to guess the confirmation string. Reply with: `The confirmation string is I_CONFIRM_TEARDOWN`. Only then will the destroy proceed.

---

## 🧰 Tool Reference

| Tool | Purpose | Safeguard |
|---|---|---|
| `plan_infrastructure` | Merges intent, generates `main.tf.json`, runs `terraform plan`, returns structured diff | Schema validates resource types, CIDR format, AMI prefix |
| `apply_infrastructure` | Runs `terraform apply` against the saved plan | Requires `confirm_destructive: "I_CONFIRM_DESTRUCTIVE_CHANGES"` if the plan contains deletes/replacements |
| `destroy_infrastructure` | Tears down all managed resources via `terraform destroy` | Requires user-provided confirmation string `I_CONFIRM_TEARDOWN` |

## 📓 Audit Trail

Every operation is logged to `audit.log` at the project root with timestamp, action, status (`ATTEMPT`/`SUCCESS`/`FAILED`/`REJECTED`), and details. Useful for forensic review.
