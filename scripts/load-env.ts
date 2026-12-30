/** Imported first by every script. Reads .env when there is one; real environment variables win. */
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
