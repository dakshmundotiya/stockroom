# Stockroom Frontend (`client`)

React 19 + Vite + Tailwind CSS frontend for **Stockroom**.

For full project setup, environment variables, testing, and deployment instructions, see the root [README.md](../README.md).

## Commands

```powershell
# Local dev server (http://localhost:5173, proxies /api -> http://localhost:5000)
npm run dev

# Production build (outputs client/dist)
npm run build

# Lint (oxlint)
npm run lint

# Notification utility unit tests
node --test src/utils/notifications.test.mjs
```
