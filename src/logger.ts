import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_FILE = path.resolve(__dirname, "..", "audit.log");

export function logAudit(action: string, status: "SUCCESS" | "FAILED" | "ATTEMPT" | "REJECTED", details: string) {
    const timestamp = new Date().toISOString();
    const logEntry = `[${timestamp}] [${action}] [${status}] - ${details}\n`;
    
    try {
        fs.appendFileSync(LOG_FILE, logEntry, { encoding: "utf-8" });
    } catch (err) {
        console.error("Failed to write to audit log", err);
    }
}
