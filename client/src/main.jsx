import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import ErrorBoundary from './components/common/ErrorBoundary.jsx'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary
      fullScreen
      title="Stockroom encountered an unexpected error"
      description="Please try reloading this view. If the issue persists, return to Overview."
    >
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
