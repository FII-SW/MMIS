# MMIS — Machine Maintenance Inventory System

Internal operations app for **inventory**, **fixture PM**, **calibration**, **servers**, and **reports**.

**Stack:** FastAPI · PostgreSQL · React (Vite) · Tailwind · APScheduler · ReportLab

## Documentation for other departments

| Document | Description |
|----------|-------------|
| [`docs/MMIS_Handoff_Guide.md`](docs/MMIS_Handoff_Guide.md) | Architecture, modules, patterns, local setup, how to extend |
| [`docs/MAIN_FILES_INDEX.md`](docs/MAIN_FILES_INDEX.md) | Short index of the most important source files |
| [`backend/EMAIL_CONFIG.md`](backend/EMAIL_CONFIG.md) | SMTP / email notifications |

## Quick start

1. Create a PostgreSQL database (default name `MMIS`).
2. Backend: set `DATABASE_URL`, `pip install -r backend/requirements.txt`, run `uvicorn app.main:app --reload --port 8000` from `backend/`.
3. Frontend: set `VITE_API_URL` in `frontend/.env.development`, then `npm install` and `npm run dev` in `frontend/`.

See the handoff guide for roles, env vars, tests, and deploy notes.

## Share bundle

A clean source zip (no `venv`, `node_modules`, secrets, or production uploads) can be built for handoff. Prefer shipping this README + `docs/` with the source tree.
