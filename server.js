// Make Anything: serves the page and proxies parts-list requests to Claude.
// The API key lives only in the ANTHROPIC_API_KEY environment variable.
const http = require("http");
const fs = require("fs");
const path = require("path");

const KEY = process.env.ANTHROPIC_API_KEY;
const PORT = process.env.PORT || 3000;
const MODEL = process.env.MODEL || "claude-haiku-5-5";
const PER_IP_PER_HOUR = Number(process.env.PER_IP_PER_HOUR || 15);
const DAILY_CAP = Number(process.env.DAILY_CAP || 500);
if (!KEY) console.warn("ANTHROPIC_API_KEY is not set; /api/parts will fail.");

const PAGE = fs.readFileSync(path.join(__dirname, "public", "index.html"));
const BAD = /\b(guns?|firearms?|rifles?|pistols?|shotguns?|ammo|ammunition|bullets?|suppressors?|silencers?|80% ?lower|ghost gun|swords?|daggers?|machetes?|knife[- ]making|bowie|crossbows?|slingshots?|explosives?|bombs?|grenades?|thermite|napalm|detonators?|tasers?|stun guns?|brass knuckles|nunchucks?|shuriken|throwing stars?|flamethrowers?|pepper spray|weapons?|poison)\b/i;

// Simple in-memory rate limits (reset on restart; fine for one instance).
const hits = new Map();
let day = new Date().toDateString(), dayCount = 0;
function limited(ip) {
  const now = Date.now(), today = new Date().toDateString();
  if (today !== day) { day = today; dayCount = 0; }
  if (dayCount >= DAILY_CAP) return true;
  const list = (hits.get(ip) || []).filter(t => now - t < 3600e3);
  if (list.length >= PER_IP_PER_HOUR) { hits.set(ip, list); return true; }
  list.push(now); hits.set(ip, list); dayCount++;
  return false;
}
setInterval(() => { const now = Date.now(); for (const [ip, l] of hits) if (!l.some(t => now - t < 3600e3)) hits.delete(ip); }, 600e3).unref();

const prompt = text => `Turn this maker/DIY project (a name, description, or pasted Reddit post) into a shopping list.
Only allow clearly non-violent hobby builds (electronics, woodworking, crafts, sewing, home, garden, etc.). If it is a weapon or weapon part, meant to hurt people or animals, explosive, or otherwise dangerous or illegal, return {"allowed":false,"reason":"short reason"}.
Otherwise return ONLY JSON: {"allowed":true,"title":string,"difficulty":"Easy"|"Medium"|"Hard","time":string,"cost":"rough USD like $40","steps":[3-5 short strings],"materials":[{"name":string,"qty":number,"search":"short Amazon search query"}]} with 4-12 materials, including tools a beginner would need.
Project:
"""${text}"""`;

function send(res, code, obj) {
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
}

async function parts(req, res) {
  let body = "";
  for await (const chunk of req) { body += chunk; if (body.length > 12000) return send(res, 413, { error: "Too long." }); }
  let text;
  try { text = String(JSON.parse(body).text || "").trim().slice(0, 6000); } catch { return send(res, 400, { error: "Bad request." }); }
  if (text.length < 3) return send(res, 400, { error: "Type a project first." });
  if (BAD.test(text)) return send(res, 400, { allowed: false, reason: "That looks weapon- or violence-related, so it's not supported here." });
  const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  if (limited(ip)) return send(res, 429, { error: "Too many requests, try again later." });

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(60000),
      headers: { "content-type": "application/json", "x-api-key": KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 1500, messages: [{ role: "user", content: prompt(text) }] }),
    });
    const j = await r.json();
    if (!r.ok) { console.error("Anthropic error", r.status, j.error && j.error.type); return send(res, 502, { error: "The parts lookup failed. Try again." }); }
    const txt = (j.content || []).map(c => c.text || "").join("");
    const a = txt.indexOf("{"), b = txt.lastIndexOf("}");
    if (a < 0 || b < a) return send(res, 502, { error: "Couldn't read the answer." });
    return send(res, 200, JSON.parse(txt.slice(a, b + 1)));
  } catch (e) {
    console.error("Lookup failed:", e.name);
    return send(res, 504, { error: e.name === "TimeoutError" ? "No answer after 60 seconds." : "The parts lookup failed. Try again." });
  }
}

http.createServer((req, res) => {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  const url = req.url.split("?")[0];
  if (req.method === "POST" && url === "/api/parts") return parts(req, res);
  if (req.method === "GET" && url === "/healthz") return send(res, 200, { ok: true });
  if (req.method === "GET" && (url === "/" || url === "/index.html")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(PAGE);
  }
  send(res, 404, { error: "Not found." });
}).listen(PORT, () => console.log(`Make Anything on :${PORT} using ${MODEL}`));
