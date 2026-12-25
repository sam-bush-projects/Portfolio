const net = require("node:net");
const express = require("express");
const cors = require("cors");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");

// Cloudflare sets CF-Connecting-IP to the visitor's address; the socket's is nginx's.
function visitorKey(req) {
  const header = req.headers["cf-connecting-ip"];

  return ipKeyGenerator(net.isIP(header) ? header : req.socket.remoteAddress);
}

function createApp(db) {
  const app = express();

  app.use(cors());
  app.use(express.json());

  const blogLimiter = rateLimit({
    windowMs: 60_000,
    limit: 100,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests, please try again later." },
    keyGenerator: visitorKey,
  });

  app.get("/blog", blogLimiter, async (req, res) => {
    try {
      const result = await db.query(
        "SELECT * FROM blog_posts ORDER BY id DESC",
      );
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/test", (req, res) => {
    res.status(200).send({
      tshirt: "white",
      size: "xxl",
    });
  });

  app.post("/test/:id", (req, res) => {
    const { id } = req.params;
    const { logo } = req.body;

    if (!logo) {
      res.status(418).send({ message: "We need a logo!" });
      return;
    }

    res.send({
      tshirt: `shirt with your ${logo} and ID of ${id}`,
    });
  });

  return app;
}

module.exports = createApp;
