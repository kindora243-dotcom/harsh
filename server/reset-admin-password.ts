// For whoever runs the server, when an admin is locked out (email recovery is not set up yet):
//   npm run admin:reset-password -- SCHOOLCODE admin@example.com
import { existsSync } from "node:fs";
import { openDbFromEnv } from "./db.ts";
import { hashPassword, newTemporaryPassword } from "./security.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
const [code, email] = process.argv.slice(2);
if (!code || !email) {
  console.error("Usage: npm run admin:reset-password -- SCHOOLCODE admin@example.com");
  process.exit(1);
}
const db = await openDbFromEnv();
const temporary = newTemporaryPassword();
const [user] = await db.query(
  `update schoolhub.users u set password_hash = $3, must_change_password = true from schoolhub.schools s
   where s.id = u.school_id and s.code = upper($1) and u.email = lower($2) and u.role = 'admin' returning u.id`,
  [code, email, await hashPassword(temporary)]);
if (user) {
  await db.query("delete from schoolhub.sessions where user_id = $1", [user.id]);
  console.log(`Temporary password: ${temporary}\nThe admin must choose a new one after signing in.`);
} else console.error("No admin matches that school code and email.");
await db.close();
process.exitCode = user ? 0 : 1;
