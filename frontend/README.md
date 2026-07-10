# Tunisie Telecom KPI Analytics Dashboard

A modern SaaS web application for KPI analytics built with React, TypeScript, and Tailwind CSS.

## Features

- 🔐 Secure login page with Tunisie Telecom branding
- 📊 Interactive dashboard with colorful KPI cards
- 📈 Dynamic charts (Line, Bar, Pie) using Recharts
- 📤 Excel file upload with drag-and-drop functionality
- 📋 File history management
- ⚙️ User settings and preferences
- 🎨 Multicolor design inspired by Tunisie Telecom (red, yellow, green, blue)
- 📱 Fully responsive layout

## Tech Stack

- **React 19** with TypeScript
- **React Router 7** for navigation
- **Tailwind CSS v4** for styling
- **Recharts** for data visualization
- **Lucide React** for icons
- **Vite** for build tooling
- **pnpm** for package management

## Installation

1. Extract the archive:
```bash
tar -xzf telecom-dashboard.tar.gz
cd sandbox
```

2. Install dependencies:
```bash
pnpm install
```

3. Start the development server:
```bash
pnpm dev
```

4. Open your browser to `http://localhost:5173`

## Project Structure

```
src/
├── app/
│   ├── App.tsx                 # Main application component
│   ├── routes.tsx              # Router configuration
│   └── components/
│       ├── Login.tsx           # Login page
│       ├── DashboardLayout.tsx # Main layout with sidebar
│       ├── Dashboard.tsx       # Dashboard with KPIs & charts
│       ├── Upload.tsx          # Excel upload interface
│       ├── History.tsx         # File history page
│       └── Settings.tsx        # Settings page
└── styles/
    ├── index.css               # Global styles
    ├── tailwind.css            # Tailwind configuration
    └── theme.css               # Theme tokens
```

## Available Scripts

- `pnpm dev` - Start development server
- `pnpm build` - Build for production
- `pnpm preview` - Preview production build

## Login Credentials

Use any email and password to access the dashboard (demo mode).

## Customization

### Colors
The color scheme is defined in `src/styles/theme.css` using Tailwind CSS v4 tokens.

### Charts
Chart configurations can be modified in `src/app/components/Dashboard.tsx`.

### Navigation
Add or modify routes in `src/app/routes.tsx`.

## Browser Support

- Chrome (latest)
- Firefox (latest)
- Safari (latest)
- Edge (latest)

## License

MIT

---

Built with ❤️ for Tunisie Telecom
