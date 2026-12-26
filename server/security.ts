import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

// Leaves out characters that are easy to misread: 0 O 1 I L
const READABLE = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const readable = (n: number) => Array.from({ length: n }, () => READABLE[randomInt(READABLE.length)]).join("");
export const newSchoolCode = () => readable(6);
export const newTemporaryPassword = () => readable(10);

export const newSessionToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

const N = 2 ** 15, r = 8, p = 3;
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, fail) =>
    scrypt(password.normalize("NFKC"), salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? fail(e) : ok(key))),
  );

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${(await derive(password, salt)).toString("base64")}`;
}

const decoy = hashPassword(randomBytes(16).toString("hex"));

/** Does the same work when there is no stored hash, so timing does not reveal which accounts exist. */
export async function verifyPassword(password: string, stored: string | null | undefined) {
  const [, salt, key] = (stored ?? (await decoy)).split("$");
  const ok = timingSafeEqual(await derive(password, Buffer.from(salt!, "base64")), Buffer.from(key!, "base64"));
  return ok && !!stored;
}
