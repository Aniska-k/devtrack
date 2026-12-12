import { config as loadDotEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnvironment } from "./schema.js";

loadDotEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../../.env") });
export const env = parseEnvironment(process.env);
