# SprintSync

Team task and sprint management monorepo combining an **Angular 18 + TypeScript** client (`frontend/`) with a **Node.js + Express + TypeScript + MongoDB** REST API (`backend/`).

## Architecture

```mermaid
flowchart LR
    User["Team Member / Admin"]
    FE["Frontend (Angular 18 + TypeScript)"]
    API["API (Express + TypeScript)"]
    DB[("MongoDB 7 / Atlas")]

    User --> FE --> API --> DB
```

## Features

- JWT access + HTTP-only refresh token rotation, Zod validation, Pino logging, Swagger UI (`/api-docs`), and active `/api/health`
- Assignee-scoped task views, priority tags (`low`, `medium`, `high`), status workflow (`todo`, `in_progress`, `done`), and due dates
- Fixed `TasksService` persistence (proper `crypto.randomUUID()` IDs and `localStorage` sync)

## Demo Credentials

After running `npm run seed` in `backend/`:

| Role | Email | Password |
| :--- | :--- | :--- |
| Admin | `admin@sprintsync.io` | `Password123!` |
| Member | `member@sprintsync.io` | `Password123!` |

## Local Setup

```bash
docker compose up -d mongo
cd backend && cp .env.example .env && npm install && npm run seed && npm run dev
cd ../frontend && cp .env.example .env && npm install && npm start
```
