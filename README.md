# Tunisie Telecom KPI Analytics Dashboard

A full-stack KPI analytics dashboard developed as a final-year internship project at Tunisie Telecom.

The platform automates Excel-based sales analysis, computes KPIs, provides role-based dashboards, and integrates AI-assisted forecasting insights.

## Overview

This project replaces manual spreadsheet-based KPI preparation with a centralized web application.

It allows users to:

- upload sales Excel files
- manage products and product groups
- define monthly goals
- compute monthly, quarterly, and yearly KPIs
- export KPI reports
- view upload history
- visualize results through dashboards
- display AI-assisted business insights

## Key Features

- JWT authentication
- Role-based access control: admin, employee, viewer
- Multi-file Excel upload
- Product and product group management
- Monthly goals and batch goal creation
- Monthly, quarterly, and yearly KPI computation
- KPI Excel export
- Upload history and raw data preview
- Dashboard statistics
- AI-assisted forecasting insights using Prophet
- Offline AI workflow using Google Colab

## Tech Stack

### Frontend

- React
- Vite
- TypeScript
- Tailwind CSS
- Axios
- React Router

### Backend

- Django
- Django REST Framework
- MySQL
- SimpleJWT
- Pandas
- OpenPyXL

### AI / Data

- Prophet
- scikit-learn
- Google Colab
- CSV import/export

## Project Structure

```text
backend/
  ai_pipeline/
  dashboard/
  TT_kpi_dashboard_backend/
  manage.py
  requirements.txt
  .env.example

frontend/
  public/
  src/
  package.json
  package-lock.json
  vite.config.ts
  .env.example

docs/
  architecture.md
  api-overview.md
  ai-workflow.md
  screenshots/

demo_data/
  README.md