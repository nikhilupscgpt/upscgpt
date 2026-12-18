"use client"
import { useState, useEffect } from 'react'
import { useSession, signIn } from 'next-auth/react'
import { track } from '@/lib/analytics/client'

const GUEST_LIMIT = 3 * 60 // 3 minutes free guest preview
const FREE_LIMIT = 15 * 60 // 15 minutes daily for signed-in free accounts

function getTodayString() {
  const d = new Date()
  return d.toISOString().split('T')[0]
}

export default function AtlasTimeTracker() {
  const { data: session, status } = useSession()
  const isPremium = session?.user?.tier === 'PRO' || session?.user?.role === 'ADMIN'
  const activeLimit = session?.user ? FREE_LIMIT : GUEST_LIMIT
  const [usedSeconds, setUsedSeconds] = useState(0)
  const [exhausted, setExhausted] = useState(false)
  const [initialized, setInitialized] = useState(false)
  const [isMobile, setIsMobile] = useState(false)

  useEffect(() => {
    const syncViewport = () => setIsMobile(window.innerWidth <= 768)
    syncViewport()
    window.addEventListener('resize', syncViewport)
    return () => window.removeEventListener('resize', syncViewport)
  }, [])

  // Initialize and track locally
  useEffect(() => {
    if (status === 'loading') return
    if (isPremium) return

    let isMounted = true

    const initTracker = () => {
      const today = getTodayString()
      const savedDate = localStorage.getItem('atlas_usage_date')
      let currentUsage = parseInt(localStorage.getItem('atlas_usage_seconds') || '0', 10)
      
      if (savedDate !== today) {
        currentUsage = 0
        localStorage.setItem('atlas_usage_date', today)
      }
      
      setUsedSeconds(currentUsage)
      setExhausted(currentUsage >= activeLimit)
      setInitialized(true)
    }
    
    // Defer initialization to avoid synchronous state updates in effect
    setTimeout(initTracker, 0)

    const interval = setInterval(() => {
      setUsedSeconds(prev => {
        const next = prev + 1
        localStorage.setItem('atlas_usage_seconds', next.toString())
        if (next >= activeLimit) {
          setExhausted(true)
        }
        return next
      })
    }, 1000)

    return () => clearInterval(interval)
  }, [status, isPremium, exhausted, activeLimit])

  if (status === 'loading' || isPremium) return null

  if (exhausted && initialized) {
    return (
      <div style={{
        position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(2, 6, 23, 0.95)',
        backdropFilter: 'blur(10px)', display: 'flex', flexDirection: 'column', 
        alignItems: 'center', justifyContent: 'center', color: 'white', fontFamily: "'Outfit', sans-serif"
      }}>
        <div style={{ fontSize: '4rem', marginBottom: '20px' }}>⏳</div>
        <h2 style={{ fontSize: '2.5rem', fontWeight: 800, margin: '0 0 10px', textAlign: 'center' }}>
          {session ? 'Daily Map Limit Reached' : 'Free Preview Ended — Sign In for 15 Min/Day'}
        </h2>
        <p style={{ fontSize: '1.1rem', color: '#94a3b8', maxWidth: '440px', textAlign: 'center', margin: '0 0 30px', lineHeight: 1.5 }}>
          {session ? (
            <>Your free daily allowance of 15 minutes mapped time has expired. Upgrade to <span style={{ color: '#f59e0b', fontWeight: 800 }}>PRO</span> for unlimited Atlas access.</>
          ) : (
            <>Sign in free with Google to get <span style={{ color: '#38bdf8', fontWeight: 800 }}>15 minutes/day</span> on the Atlas and save Places in News, or upgrade to <span style={{ color: '#f59e0b', fontWeight: 800 }}>PRO</span>.</>
          )}
        </p>
        
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
          {!session && (
            <button onClick={() => {
              track('auth_gate_open', {
                triggerSource: 'atlas_time_gate',
                callbackPath: typeof window !== 'undefined' ? window.location.pathname : '/atlas',
              });
              track('auth_method_select', { method: 'google' });
              signIn('google');
            }} style={{
              padding: '12px 28px', borderRadius: '12px', border: '1px solid rgba(59,130,246,0.4)',
              background: '#2563eb', color: 'white', 
              fontWeight: 700, fontSize: '1rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px'
            }}>
              Continue with Google (Free)
            </button>
          )}
          <button style={{
            padding: '12px 28px', borderRadius: '12px', border: 'none',
            background: 'linear-gradient(135deg, #f59e0b, #d97706)', color: 'white', 
            fontWeight: 800, fontSize: '1.1rem', cursor: 'pointer',
            boxShadow: '0 8px 30px rgba(245, 158, 11, 0.3)'
          }}>Upgrade to PRO Now</button>
        </div>
      </div>
    )
  }

  // Timer HUD
  if (!initialized) return null
  const remaining = Math.max(0, activeLimit - usedSeconds)
  
  return (
    <div style={{
      position: 'fixed',
      top: isMobile ? '76px' : '20px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: 999,
      maxWidth: isMobile ? 'calc(100vw - 32px)' : 'none',
      background: 'rgba(255,255,255,0.95)',
      padding: isMobile ? '6px 12px' : '6px 14px',
      borderRadius: '20px',
      boxShadow: '0 4px 15px rgba(0,0,0,0.1)',
      display: 'flex',
      alignItems: 'center',
      gap: isMobile ? '6px' : '8px',
      fontFamily: "'Outfit', sans-serif",
      border: '1px solid rgba(0,0,0,0.05)',
      backdropFilter: 'blur(5px)'
    }}>
      <span style={{ fontSize: '14px' }}>⏱️</span>
      <span style={{ fontSize: isMobile ? '0.78rem' : '0.85rem', fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap' }}>
        {Math.floor(remaining / 60)}m {remaining % 60}s left
      </span>
      <span style={{ fontSize: isMobile ? '0.62rem' : '0.7rem', fontWeight: 700, background: '#f1f5f9', padding: '2px 8px', borderRadius: '10px', color: '#475569', whiteSpace: 'nowrap' }}>FREE TIER</span>
    </div>
  )
}
