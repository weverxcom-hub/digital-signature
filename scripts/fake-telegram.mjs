// Minimal fake of the Telegram Bot API for local end-to-end tests.
// Records sendMessage calls; GET /messages returns them; DELETE clears.
import http from "node:http";
const port = Number(process.env.PORT || 3998);
let messages = [];
http
  .createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.method === "POST" && /\/bot[^/]+\/sendMessage$/.test(req.url)) {
        try { messages.push(JSON.parse(body)); } catch { messages.push({ raw: body }); }
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ ok: true, result: { message_id: messages.length } }));
      }
      if (req.url === "/messages" && req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify(messages));
      }
      if (req.url === "/messages" && req.method === "DELETE") {
        messages = [];
        res.writeHead(204);
        return res.end();
      }
      res.writeHead(404);
      res.end();
    });
  })
  .listen(port, "127.0.0.1", () => console.log(`fake telegram on ${port}`));
