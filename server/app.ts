import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import type { Db } from "./db.ts";
import { HttpError, loadUser } from "./http.ts";
import { authRoutes } from "./routes/auth.ts";
import { peopleRoutes } from "./routes/people.ts";
import { recordRoutes } from "./routes/records.ts";

export function createApp(db: Db, opts: { rateLimits?: boolean; trustProxy?: number } = {}) {
  const app = express();
  app.set("trust proxy", opts.trustProxy ?? 0);
  const production = process.env.NODE_ENV === "production";
  app.use(helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
    strictTransportSecurity: production,
  }));

  const api = express.Router();
  api.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    // Other sites cannot add this header without a CORS preflight, which we never allow.
    if (!["GET", "HEAD"].includes(req.method) && req.get("x-schoolhub") !== "1") throw new HttpError(403, "Request blocked.");
    next();
  });
  // Hosts poll this constantly, so it must not touch the database: that would keep a sleeping free-tier database awake.
  api.get("/health", (_req, res) => { res.json({ ok: true }); });
  api.use(express.json({ limit: "200kb" }));
  api.use(loadUser(db));
  api.use(authRoutes(db, opts.rateLimits ?? true));
  api.use(peopleRoutes(db));
  api.use(recordRoutes(db));
  api.use(() => { throw new HttpError(404, "Not found."); });
  api.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message, code: err.code, fields: err.fields });
    const status = (err as { status?: number }).status;
    if (status && status < 500) return void res.status(status).json({ error: "That request could not be read." });
    console.error(err);
    res.status(500).json({ error: "Something went wrong on our side. Please try again." });
  });
  app.use("/api", api);

  // Lets Android verify that the Play Store package and this site belong together.
  app.get("/.well-known/assetlinks.json", (_req, res) => {
    const pkg = process.env.ANDROID_PACKAGE_NAME;
    const prints = (process.env.ANDROID_SHA256_FINGERPRINTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!pkg || !prints.length) return void res.status(404).json({ error: "Android package not configured." });
    res.json([{
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: prints },
    }]);
  });

  const dist = fileURLToPath(new URL("../dist", import.meta.url));
  if (existsSync(dist)) {
    app.use("/assets", express.static(`${dist}/assets`, { immutable: true, maxAge: "1y", fallthrough: false }));
    app.use(express.static(dist, { setHeaders: (res) => res.set("Cache-Control", "no-cache") }));
    app.get("/{*path}", (_req, res) => { res.set("Cache-Control", "no-cache").sendFile(`${dist}/index.html`); });
  }
  return app;
}
