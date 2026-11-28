# NEXIS — Intelligent Social Media Platform

A full-stack rebuild of the **NEXIS Social Media Platform** featuring secure JWT authentication with refresh-token rotation in HTTP-only cookies, rich media uploads, algorithmic & chronological feeds, bookmarking, hashtag search, granular privacy controls, real-time SSE updates, and native **Google Gemini AI** capabilities.

## Features

- **Custom JWT Auth & Refresh Rotation**: Access + refresh tokens stored in `httpOnly`, `SameSite=Lax` cookies with SHA-256 hashed DB persistence and automatic token reuse detection.
- **Algorithmic "For You" & Following Feeds**: Dynamic feed scoring combining engagement velocity, recency decay, and follower affinity, plus chronological Following view.
- **Rich Media Uploads**: Local image upload pipeline via Multer (`/uploads`) with accessible alt-text support.
- **Granular Privacy Controls**: Private accounts with Follow Requests (accept/decline), per-post visibility (`Public` vs `Followers Only`), comment restrictions, and user blocking.
- **Google Gemini AI Integration**:
  - **Gemini Post Copilot**: Draft new posts by tone (`Insightful`, `Technical`, `Witty`, `Concise`), enhance existing drafts, auto-suggest `#hashtags`, and generate accessible image alt-text.
  - **Ask Gemini / Thread TL;DR**: One-click post & comment summarization, sentiment detection, key takeaways, and smart reply suggestions.
  - **`@gemini` Thread Mentions**: Mention `@gemini` inside any comment thread for an instant contextual AI reply.
  - **Gemini Feed Pulse & Studio**: Real-time summary of trending feed discussions plus a dedicated **Gemini Studio** assistant that can send drafts straight to the composer.
  - Works out-of-the-box in **Smart Local Demo** mode and upgrades seamlessly to live **Gemini 2.5 Flash** when a `GEMINI_API_KEY` is provided in `.env` or **Settings → Gemini AI**.

## Getting Started

```bash
npm install
npm run dev
```

- Frontend (Vite): `http://localhost:5173`
- Backend API (Express + SQLite): `http://localhost:3001`

### Run Tests & Build

```bash
npm test
npm run build
```
