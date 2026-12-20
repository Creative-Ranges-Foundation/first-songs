import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

// The local reader saves one plain text file per score so amendments can be
// reviewed directly from the workspace, independently of the browser.
function install(server) {
  const root = server.config.root;
  const directory = join(root, ".comments");
  const requests = join(directory, "requests");
  const files = new Map(
    readdirSync(join(root, "musicxml"))
      .filter((name) => name.endsWith(".musicxml"))
      .map((name) => [
        "musicxml/" + name,
        join(directory, name.replace(/\.musicxml$/, ".txt")),
      ]),
  );
  server.middlewares.use("/api/comments", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    const fail = (status) => {
      res.statusCode = status;
      res.end("{}");
    };
    if (req.headers["sec-fetch-site"] === "cross-site") return fail(403);
    try {
      if (req.method === "GET") {
        const notes = {};
        const queued = {};
        const applied = {};
        for (const [key, path] of files) {
          const request = join(requests, basename(path));
          const completed = join(directory, "applied", basename(path));
          if (existsSync(completed))
            applied[key] = readFileSync(completed, "utf8");
          if (existsSync(request)) queued[key] = readFileSync(request, "utf8");
          if (existsSync(path)) notes[key] = readFileSync(path, "utf8");
        }
        return res.end(JSON.stringify({ notes, queued, applied }));
      }
      if (req.method !== "PUT") return fail(405);
      if (req.headers["content-type"] !== "application/json") return fail(415);
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 50000) return fail(413);
      }
      let update;
      try {
        update = JSON.parse(body);
      } catch {
        return fail(400);
      }
      let path = files.get(update?.file);
      if (!path || typeof update.text !== "string" || update.text.length > 6000)
        return fail(400);
      if (update.queue === true) {
        path = join(requests, basename(path));
        if (!update.text.trim()) {
          rmSync(path, { force: true });
          return res.end("{}");
        }
      }
      mkdirSync(update.queue === true ? requests : directory, {
        recursive: true,
      });
      writeFileSync(path + ".tmp", update.text);
      renameSync(path + ".tmp", path);
      res.end("{}");
    } catch {
      fail(500);
    }
  });
}
export default {
  name: "melody-comments",
  configureServer: install,
  configurePreviewServer: install,
};
