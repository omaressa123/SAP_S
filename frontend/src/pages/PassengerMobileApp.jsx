import React, { useEffect, useState } from 'react'
import { Smartphone, Monitor, ExternalLink } from 'lucide-react'
import AeroPassAuth from './aeropass/AeroPassAuth'
import AeroPassHub from './aeropass/AeroPassHub'

const AUTH_KEY = 'aeropass_token'
const USER_KEY = 'aeropass_user'

export default function PassengerMobileApp() {
  const [viewMode, setViewMode] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'mobile' : 'mobile'
  )

  const [session, setSession] = useState(() => {
    try {
      const token = localStorage.getItem(AUTH_KEY)
      const userRaw = localStorage.getItem(USER_KEY)
      if (token && userRaw) {
        return { token, user: JSON.parse(userRaw) }
      }
    } catch {
      // ignore storage errors
    }
    return null
  })

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 768) {
        setViewMode('mobile')
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  function handleLogout() {
    localStorage.removeItem(AUTH_KEY)
    localStorage.removeItem(USER_KEY)
    localStorage.removeItem('token')
    setSession(null)
  }

  const isMobile = viewMode === 'mobile'

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: 'calc(100vh - 76px)',
      minHeight: '680px',
      padding: isMobile ? '16px' : '12px 20px',
      background: '#f1f5f9',
    }}>
      {/* Responsive Mode Bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 10,
        marginBottom: 12,
      }}>
        <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#071739' }}>
          AeroPass Mobile App <span style={{ color: '#64748b', fontWeight: 500 }}>· Biometric Access &amp; Trip Hub</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            onClick={() => setViewMode('mobile')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px',
              borderRadius: 8, fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer',
              border: '1px solid #cbd5e1',
              background: isMobile ? '#071739' : '#fff',
              color: isMobile ? '#fff' : '#0f172a',
            }}
          >
            <Smartphone size={14} /> Mobile View
          </button>
          <button
            type="button"
            onClick={() => setViewMode('desktop')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px',
              borderRadius: 8, fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer',
              border: '1px solid #cbd5e1',
              background: !isMobile ? '#071739' : '#fff',
              color: !isMobile ? '#fff' : '#0f172a',
            }}
          >
            <Monitor size={14} /> Desktop View
          </button>
          <a
            href="/terminals/mobile"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px',
              borderRadius: 8, fontSize: '0.8rem', fontWeight: 600, textDecoration: 'none',
              border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a',
            }}
          >
            <ExternalLink size={14} /> Standalone
          </a>
        </div>
      </div>

      {/* AeroPass Interactive Web Viewport */}
      <div style={{
        flex: 1,
        display: 'flex',
        justifyContent: 'center',
        alignItems: isMobile ? 'center' : 'stretch',
        minHeight: 0,
      }}>
        <div style={{
          aspectRatio: isMobile ? '9 / 16' : 'auto',
          height: isMobile ? 'min(760px, 100%)' : '100%',
          width: isMobile ? 'auto' : '100%',
          maxWidth: '100%',
          borderRadius: isMobile ? '28px' : '14px',
          border: isMobile ? '8px solid #071739' : '1px solid #cbd5e1',
          overflowY: 'auto',
          background: '#faf8ff',
          boxShadow: '0 16px 40px rgba(7, 23, 57, 0.14)',
        }}>
          {session ? (
            <AeroPassHub session={session} onLogout={handleLogout} />
          ) : (
            <AeroPassAuth onAuthenticated={setSession} />
          )}
        </div>
      </div>
    </div>
  )
}
