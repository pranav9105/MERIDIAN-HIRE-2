# Meridian Hire — Intelligent Resume Screening & Job Matching Platform

A full-stack, role-based recruitment platform featuring real PDF/DOCX/TXT resume parsing, canonical NLP skill extraction, hybrid TF-IDF and semantic embedding matching, explainable candidate ranking, smart shortlisting, side-by-side comparison, interview coordination, and database-backed recruitment analytics.

## Stack (Live Workspace Runtime)

- **Frontend:** React 19, Vite, Tailwind CSS v4, TypeScript, Recharts, Lucide React, Axios
- **Backend:** Express.js + TypeScript (`server.ts`)
- **Database:** Normalized 16-table relational SQL schema via Node native `node:sqlite` (`data/meridian_hire.sqlite`), paired with a MySQL 8.0+ Workbench companion schema at `database/schema.sql`
- **Resume Parsing:** `unpdf` (PDF extraction), `mammoth` (DOCX extraction), UTF-8 TXT, SHA-256 duplicate detection, magic-byte validation, and optional server-side Gemini multimodal OCR fallback
- **Matching Engine:** Canonical skill taxonomy with alias normalization (`React.js = React`, `ML = Machine Learning`, `Postgres = PostgreSQL`), corpus TF-IDF + bigram cosine similarity, optional server-side `gemini-embedding-2` semantic embeddings, configurable weighted scoring (40/25/20/10/5 default), and explainable AI breakdowns

## Demo Accounts

- **Recruiter:** `recruiter@meridianhire.io` / `Recruiter@1234`
- **Admin:** `admin@meridianhire.io` / `Admin@1234`
- **Candidate:** `candidate@meridianhire.io` / `Candidate@1234`

Self-registration creates Candidate accounts by default; Administrators manage Recruiter and Admin accounts in User Management.

## Running Locally

```bash
npm install
npm run dev
```

For production build:

```bash
npm run build
NODE_ENV=production npm start
```

Configure optional environment variables using `.env.example`.
