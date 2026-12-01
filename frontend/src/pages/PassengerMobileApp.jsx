import React, { useEffect, useState } from 'react'
import { Smartphone, Monitor, ExternalLink } from 'lucide-react'

/**
 * Passenger Mobile Terminal (/terminals/mobile)
 *
 * Mounts the actual Expo React Native Web build of Passenger_App/
 * (served at /terminals/mobile/app/) with responsive Mobile & Desktop modes.
 */
export default function PassengerMobileApp() {
  const [viewMode, setViewMode] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'mobile' : 'desktop'
  )

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 768) {
        setViewMode('mobile')
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const isMobile = viewMode === 'mobile'

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: 'calc(100vh - 76px)',
      minHeight: '640px',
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
          Passenger Mobile Application <span style={{ color: '#64748b', fontWeight: 500 }}>· Expo React Native Web</span>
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
            href="/terminals/mobile/app/"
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

      {/* Actual Passenger_App Viewport */}
      <div style={{
        flex: 1,
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'stretch',
        minHeight: 0,
      }}>
        <div style={{
          width: isMobile ? '100%' : '100%',
          maxWidth: isMobile ? '410px' : '100%',
          height: '100%',
          borderRadius: isMobile ? '28px' : '14px',
          border: isMobile ? '8px solid #071739' : '1px solid #cbd5e1',
          overflow: 'hidden',
          background: '#fff',
          boxShadow: '0 16px 40px rgba(7, 23, 57, 0.14)',
        }}>
          <iframe
            title="Smart Airport Passenger Mobile Application"
            src="/terminals/mobile/app/"
            style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
          />
        </div>
      </div>
    </div>
  )
}
