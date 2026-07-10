# Architecture

The project follows a full-stack architecture:

- React/Vite frontend
- Django REST Framework backend
- MySQL database
- Offline AI workflow using Google Colab and Prophet

The frontend communicates with the backend through REST APIs.

The backend manages:
- users and authentication
- role-based access control
- Excel upload and parsing
- products and product groups
- monthly goals
- sales data
- KPI computation
- KPI snapshots
- AI insights

The database stores structured business data that is later displayed through dashboards and reports.