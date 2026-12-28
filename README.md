# NAAVA — Beyond the Sound

**A music discovery and listening platform built with a focus on personalization, performance, and user experience.**

🌐 **Live Demo:** https://naava-eta.vercel.app/  
💻 **Repository:** https://github.com/Sumit-Kumar-Panigrahi/Naava

## About

NAAVA started as an idea to build a better music discovery experience while exploring modern full-stack development.

What began as a music web app gradually evolved into a project involving third-party API integration, authentication, cloud data synchronization, recommendation logic, and performance optimization.

The goal was not just to build another music player, but to understand how different parts of a real-world web application work together.

## Key Features

- **Music Discovery:** Search and explore trending tracks, new releases, categories, and artists using YouTube data.
- **Personalized Recommendations:** A recommendation engine that uses listening activity, liked songs, playlists, artist preferences, and language signals to rank music.
- **Music Library:** Manage liked songs, playlists, and recently played tracks.
- **Custom Music Player:** Queue management, shuffle, repeat, playback controls, and mini/expanded player.
- **Authentication:** Email/password authentication, Google Sign-In, and password recovery.
- **Cloud Synchronization:** Sync user libraries across sessions using Supabase.
- **Guest Access:** Explore the platform without creating an account, with a limited guest listening experience.

## Technical Stack

| Technology | Role |
|---|---|
| React 19 | Component-based frontend |
| Vite | Development and build tooling |
| Tailwind CSS 4 | UI styling |
| JavaScript | Application logic |
| YouTube Data API v3 | Music search and metadata |
| YouTube IFrame Player API | Playback integration |
| Supabase | Authentication, PostgreSQL and RLS |
| Vercel | Hosting and serverless functions |

## Engineering Highlights

Some of the interesting engineering work behind NAAVA:

- **API efficiency:** Implemented caching, request deduplication, and in-flight request coalescing to reduce unnecessary YouTube API requests.
- **Recommendation logic:** Built a weighted ranking system that balances familiar tracks with music discovery, including freshness and diversity considerations.
- **Authentication security:** Implemented a server-side authentication flow with PKCE and secure HTTP-only cookies.
- **Data isolation:** Used Supabase Row Level Security to protect user-specific library data.
- **Guest access protection:** Implemented server-side guest play limits.
- **Deployment optimization:** Consolidated serverless API routes to work within Vercel Hobby function limits.

## Run Locally

**Prerequisites:** Node.js and npm, along with your own Supabase and Google Cloud credentials.

Clone the repository:

```bash
git clone https://github.com/Sumit-Kumar-Panigrahi/Naava.git
cd Naava
```

Install dependencies:

```bash
npm install
```

Create a `.env.local` file in the project root:

```env
SUPABASE_URL=your_supabase_url
SUPABASE_ANON_KEY=your_supabase_anon_key
APP_ORIGIN=http://localhost:5173
GUEST_COOKIE_SECRET=your_guest_cookie_secret
YOUTUBE_API_KEY=your_youtube_api_key
```

Start the development server:

```bash
npm run dev
```

Create a production build:

```bash
npm run build
```

Never commit `.env.local` or expose private credentials.

## Developer

**Sumit Kumar Panigrahi**  

NAAVA is an independently developed project. I worked on its frontend, backend APIs, authentication flow, database integration, recommendation system, and deployment setup.

**GitHub:** [Sumit Kumar Panigrahi](https://github.com/Sumit-Kumar-Panigrahi)

## License

Copyright © 2026 Sumit Kumar Panigrahi. All rights reserved.

The original source code, design, branding, and assets may not be copied, modified, or redistributed without prior written permission.

---

<p align="center">
  <strong>NAAVA — Beyond the Sound.</strong>
  <br/>
  Built with curiosity and a lot of music.
</p>
