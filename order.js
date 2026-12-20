import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";

function install(server) {
  const root = server.config.root;
  const dir = join(root, ".comments");
  const path = join(dir, "order.json");
  const read = () =>
    existsSync(path)
      ? JSON.parse(readFileSync(path, "utf8"))
      : Array.from({ length: 100 }, (_, i) => i + 1);
  server.middlewares.use("/api/catalog.json", (req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") {
      res.statusCode = 405;
      return res.end("{}");
    }
    try {
      const catalog = JSON.parse(
        readFileSync(join(root, "catalog.json"), "utf8"),
      );
      const songs = read().map((id, i) => ({
        ...catalog.songs[id - 1],
        position: i + 1,
      }));
      res.end(JSON.stringify({ ...catalog, songs }, null, 2));
    } catch {
      res.statusCode = 500;
      res.end("{}");
    }
  });
  server.middlewares.use("/api/order", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    const fail = (code) => {
      res.statusCode = code;
      res.end("{}");
    };
    try {
      if (req.method === "GET") return res.end(JSON.stringify(read()));
      if (req.method !== "PUT") return fail(405);
      if (req.headers["sec-fetch-site"] === "cross-site") return fail(403);
      if (req.headers["content-type"] !== "application/json") return fail(415);
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return fail(413);
      }
      let payload;
      try {
        payload = JSON.parse(body);
      } catch {
        return fail(400);
      }
      const ids = payload?.order;
      if (
        !Array.isArray(ids) ||
        ids.length !== 100 ||
        new Set(ids).size !== 100 ||
        !ids.every((n) => Number.isInteger(n) && n >= 1 && n <= 100)
      )
        return fail(400);
      if (JSON.stringify(payload.previous) !== JSON.stringify(read()))
        return fail(409);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path + ".tmp", JSON.stringify(ids) + "\n");
      renameSync(path + ".tmp", path);
      res.end(JSON.stringify(ids));
    } catch {
      fail(500);
    }
  });
}
export default {
  name: "melody-order",
  configureServer: install,
  configurePreviewServer: install,
};
