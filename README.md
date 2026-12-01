# Snake Multiplayer (Vercel 1-Click Edition)

Browser-based multiplayer Snake game ready for one-click import into **Vercel**.

## Features
- **Distinct Colors**: Each player gets a unique snake head & body color.
- **Snake-on-Snake Collisions & Food Drops**: Hitting another snake's body eliminates your snake and drops food pellets along your body for survivors to eat.
- **Modes**:
  - **Solo (1P)**
  - **Local Multiplayer (2P / 3P)** on the same keyboard (`Arrows`, `WASD`, `IJKL`)
  - **Online Room (WebRTC)** via room codes (`?room=...`) with zero backend config
- **Speed Presets**: Normal (`100 ms`, default), Fast (`50 ms`), Turbo (`15 ms`).
- **Audio Feedback**: Speaks `"yashwanthaaaa"` in a female voice + chime when eating food.

## Deploy to Vercel (1-Click)
1. Import `https://github.com/ganeshk6364/Gani` in Vercel.
2. Keep the default settings (`vercel.json` serves `public/` automatically — no environment variables or build command needed).
3. Click **Deploy**.
