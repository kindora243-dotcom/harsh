import { existsSync } from "node:fs";
import { createApp } from "./app.ts";
import { openDbFromEnv } from "./db.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
const db = await openDbFromEnv();
const port = Number(process.env.PORT || 3000);
const server = createApp(db, { trustProxy: Number(process.env.TRUST_PROXY || 0) })
  .listen(port, () => console.log(`SchoolHub is running on http://localhost:${port}`));
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    server.close(() => db.close().then(() => process.exit(0)));
    server.closeIdleConnections();
  });
