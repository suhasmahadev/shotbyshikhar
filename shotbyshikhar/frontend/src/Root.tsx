import { Suspense, lazy } from 'react'
import App from './App.tsx'

// /admin is not linked from the site; it loads its own bundle only when visited.
const AdminApp = lazy(() => import('./admin/AdminApp.tsx'))

export default function Root() {
  const isAdmin = /^\/admin(\/|$)/.test(window.location.pathname)
  return isAdmin ? (
    <Suspense fallback={null}>
      <AdminApp />
    </Suspense>
  ) : (
    <App />
  )
}
