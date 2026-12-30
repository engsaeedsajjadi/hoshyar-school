import type { ClientConfig } from "pg";
/**
 * With a CA certificate the server's identity is checked against it. An
 * sslmode inside the address would override that setting in node-postgres,
 * so it is taken out.
 */
export function connectionConfig(url: string, ca?: string): ClientConfig {
  if (!ca) return { connectionString: url };
  const u = new URL(url);
  u.searchParams.delete("sslmode");
  return { connectionString: u.href, ssl: { ca: ca.replace(/\\n/g, "\n"), rejectUnauthorized: true } };
}
