# Wall 1s
Top-down 1v1: build, edit, shotgun, grenade. Needs Node 18+.

    npm install
    npm start        # http://localhost:3000  (PORT=8080 npm start to change)
    npm test         # rules, bots, two-client network test

Keys: build Q, edit E, shotgun 1, pickaxe F, reload R, grenade G, rotate C.

Arena: 11 x 7 tiles. View: about 5 tiles across (`VIEW` in `scene.js`). Player: 18 px, one wall section wide. Storm timing: `STORM` in `sim.js`.

Free hosting: import this repo in Cloudflare Workers, or run `npx wrangler deploy`. Settings are in `wrangler.jsonc`.

Friends play over the internet: host it (`docker build -t wall-1s . && docker run -p 3000:3000 wall-1s`), behind HTTPS for wss.

| File | Job |
|---|---|
| `public/js/sim.js` | All rules and numbers (`RULES`). No DOM. Shared by server and client |
| `public/js/authority.js` | Referee: checks inputs, runs the match, sends snapshots |
| `public/js/session.js` | Local play, plus online prediction and smoothing |
| `public/js/net.js` | Transports: WebSocket, or claude.ai room when hosted there |
| `public/js/maps.js` | The three stone layouts |
| `public/js/bot.js` | AI. Tune `LEVELS` |
| `public/js/scene.js` | Phaser drawing, effects, edit mode |
| `public/js/art.js`, `audio.js` | Art and sound, all made in code |
| `public/js/touch.js` | Thumb controls |
| `public/js/main.js`, `input.js`, `settings.js` | Menus, HUD, controls |
| `server/server.js` | Static files, rooms, matchmaking |
| `cloudflare/worker.js` | The same on Cloudflare: one Durable Object per room |

On the Node server, the server is the referee. On the claude.ai page there is no server, so the room creator's browser referees: fine with friends, not cheat-proof.
