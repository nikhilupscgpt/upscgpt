"use client"
import { useState, useEffect } from "react"
import { signIn } from "next-auth/react"
import Link from 'next/link'
import Image from 'next/image'
import { ArrowRight, Mail, Key, ShieldCheck, Sparkles } from 'lucide-react'
import { track } from '@/lib/analytics/client'

export default function StudentLogin() {
  const [email, setEmail] = useState("")
  const [otp, setOtp] = useState("")
  const [password, setPassword] = useState("")
  const [usePassword, setUsePassword] = useState(false)
  const [step, setStep] = useState(1) // 1: Email, 2: OTP
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const handleRequestOtp = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    track('auth_method_select', { method: 'otp' })
    const t0 = Date.now()
    try {
      const res = await fetch('/api/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.success) {
        track('auth_otp_sent', { channel: 'email', latencyMs: Date.now() - t0 })
        setStep(2)
      } else if (res.status === 429) {
        track('auth_failed', { method: 'otp', errorCode: 'rate_limited' })
        setError(data.error || "Too many requests. Please try again later.")
      } else {
        track('auth_failed', { method: 'otp', errorCode: 'otp_send_failed' })
        setError(data.error || "Failed to send OTP")
      }
    } catch (err) {
      track('auth_failed', { method: 'otp', errorCode: 'network_error' })
      setError("Connection error")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    track('auth_gate_open', {
      surface: 'login_page',
      callbackPath: getCallbackUrl(),
    })
  }, [])

  const getCallbackUrl = () => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search)
      const cb = sp.get('callbackUrl')
      // Same-site paths only: blocks //evil.com and /\evil.com
      if (cb && /^\/(?![\/\\])/.test(cb)) return cb
    }
    return '/prelims/pyq'
  }

  const handleVerifyOtp = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const targetUrl = getCallbackUrl()
    const result = await signIn('otp', {
      email,
      otp,
      redirect: false,
      callbackUrl: targetUrl
    })

    if (result?.ok) {
      track('login_complete', { method: 'otp' })
      window.location.href = targetUrl
    } else if (result?.error === "TooManyAttempts") {
      track('auth_failed', { method: 'otp', errorCode: 'rate_limited' })
      setError("Too many attempts — request a new code")
      setLoading(false)
    } else {
      track('auth_failed', { method: 'otp', errorCode: 'invalid_otp' })
      setError("Invalid OTP or expired")
      setLoading(false)
    }
  }

  const handlePasswordLogin = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    track('auth_method_select', { method: 'password' })
    const targetUrl = getCallbackUrl()
    const result = await signIn('credentials', {
      username: email.trim(),
      password,
      redirect: false,
      callbackUrl: targetUrl
    })

    if (result?.ok) {
      track('login_complete', { method: 'password' })
      window.location.href = targetUrl
    } else {
      track('auth_failed', { method: 'password', errorCode: 'invalid_credentials' })
      setError("Invalid email/username or password")
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'var(--hero-bg-gradient)',
      fontFamily: "'Outfit', sans-serif",
      position: 'relative',
      overflow: 'hidden',
      padding: '20px'
    }}>
      {/* Background Orbs Removed */}

      <div style={{
        position: 'relative', zIndex: 10,
        background: 'var(--bg-card)',
        backdropFilter: 'blur(30px)',
        padding: 'clamp(28px, 6vw, 50px) clamp(20px, 5vw, 40px)',
        borderRadius: '32px',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
        width: '100%',
        maxWidth: '440px',
        border: '1px solid var(--border-color)',
        textAlign: 'center'
      }}>
        {/* Brand Header (Logotype Only) */}
        <div style={{ marginBottom: '36px' }}>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '2.4rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 8px', letterSpacing: '-0.03em', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
            upsc<span style={{ background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>gpt</span><span style={{ fontSize: '0.82em', color: '#8b5cf6', marginLeft: '2px', lineHeight: 1 }}>✦</span>
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em' }}>Prelims &amp; Atlas Intelligence</p>
        </div>

        {/* Auth Forms */}
        <div style={{ marginBottom: '32px' }}>
          {usePassword ? (
            <form onSubmit={handlePasswordLogin}>
              <div style={{ position: 'relative', marginBottom: '14px' }}>
                <Mail size={18} style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
                <input
                  type="text"
                  placeholder="Email or username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{
                    width: '100%', padding: '16px 16px 16px 48px', borderRadius: '16px',
                    background: 'var(--bg-input)', border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)', fontSize: '1rem', outline: 'none', transition: 'border-color 0.2s'
                  }}
                />
              </div>
              <div style={{ position: 'relative', marginBottom: '20px' }}>
                <Key size={18} style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
                <input
                  type="password"
                  placeholder="Password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{
                    width: '100%', padding: '16px 16px 16px 48px', borderRadius: '16px',
                    background: 'var(--bg-input)', border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)', fontSize: '1rem', outline: 'none', transition: 'border-color 0.2s'
                  }}
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%', padding: '16px', borderRadius: '16px', border: 'none',
                  background: 'linear-gradient(135deg, #38bdf8, #8b5cf6)', color: 'white',
                  fontWeight: 800, fontSize: '1rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px'
                }}
              >
                {loading ? 'Signing in...' : 'Sign In'} <ArrowRight size={18} />
              </button>
              <button
                type="button"
                onClick={() => { setUsePassword(false); setError(null) }}
                style={{ background: 'none', border: 'none', color: '#64748b', marginTop: '14px', cursor: 'pointer', fontSize: '0.8rem' }}
              >
                Sign in with Email OTP instead
              </button>
            </form>
          ) : step === 1 ? (
            <form onSubmit={handleRequestOtp}>
              <div style={{ position: 'relative', marginBottom: '20px' }}>
                <Mail size={18} style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
                <input
                  type="email"
                  placeholder="Enter your email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{
                    width: '100%', padding: '16px 16px 16px 48px', borderRadius: '16px',
                    background: 'var(--bg-input)', border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)', fontSize: '1rem', outline: 'none', transition: 'border-color 0.2s'
                  }}
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%', padding: '16px', borderRadius: '16px', border: 'none',
                  background: 'linear-gradient(135deg, #38bdf8, #8b5cf6)', color: 'white',
                  fontWeight: 800, fontSize: '1rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px'
                }}
              >
                {loading ? 'Processing...' : 'Send Login OTP'} <ArrowRight size={18} />
              </button>
              <button
                type="button"
                onClick={() => { setUsePassword(true); setError(null) }}
                style={{ background: 'none', border: 'none', color: '#64748b', marginTop: '14px', cursor: 'pointer', fontSize: '0.8rem' }}
              >
                Sign in with password
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp}>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '20px' }}>
                We&apos;ve sent a 6-digit code to <span style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{email}</span>
              </p>
              <div style={{ position: 'relative', marginBottom: '20px' }}>
                <Key size={18} style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
                <input
                  type="text"
                  placeholder="Enter 6-digit OTP"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  style={{
                    width: '100%', padding: '16px 16px 16px 48px', borderRadius: '16px',
                    background: 'var(--bg-input)', border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)', fontSize: '1.2rem', outline: 'none', letterSpacing: '0.5em', textAlign: 'center'
                  }}
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%', padding: '16px', borderRadius: '16px', border: 'none',
                  background: '#22c55e', color: 'white',
                  fontWeight: 800, fontSize: '1rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px'
                }}
              >
                {loading ? 'Verifying...' : 'Complete Login'} <ShieldCheck size={18} />
              </button>
              <button
                type="button"
                onClick={() => setStep(1)}
                style={{ background: 'none', border: 'none', color: '#64748b', marginTop: '16px', cursor: 'pointer', fontSize: '0.8rem' }}
              >
                Use a different email
              </button>
            </form>
          )}
          {error && <p style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '16px', fontWeight: 700 }}>{error}</p>}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', margin: '32px 0', opacity: 0.5 }}>
          <div style={{ flex: 1, height: '1px', background: 'var(--border-color)' }} />
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 800 }}>OR</span>
          <div style={{ flex: 1, height: '1px', background: 'var(--border-color)' }} />
        </div>

        {/* Secondary Action: Google */}
        <button
          onClick={() => {
            track('auth_method_select', { method: 'google' })
            signIn('google', { callbackUrl: getCallbackUrl() })
          }}
          style={{
            width: '100%', padding: '14px 24px', borderRadius: '16px', border: '1px solid var(--border-color)',
            background: 'transparent', color: 'var(--text-primary)', fontWeight: 700, fontSize: '0.95rem',
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', transition: 'background 0.2s'
          }}
          onMouseOver={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.05)'}
          onMouseOut={(e) => e.currentTarget.style.background = 'transparent'}
        >
          <Image src="https://upload.wikimedia.org/wikipedia/commons/5/53/Google_%22G%22_Logo.svg" alt="Google" width={18} height={18} unoptimized />
          Continue with Google
        </button>

        {/* Discreet Admin Link */}
        <div style={{ marginTop: '40px', paddingTop: '24px', borderTop: '1px solid var(--border-color)' }}>
          <Link href="/admin-login" style={{
            color: 'var(--text-muted)', fontSize: '0.7rem', textDecoration: 'none', fontWeight: 800,
            textTransform: 'uppercase', letterSpacing: '1.5px', transition: 'color 0.2s'
          }}
            onMouseOver={(e) => e.currentTarget.style.color = 'var(--text-secondary)'}
            onMouseOut={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
          >
            Instructors Command Center
          </Link>
        </div>
      </div>

      <div style={{ position: 'absolute', bottom: '32px', fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
        <ShieldCheck size={14} /> ENCRYPTED BIOMETRIC SECURE AUTHENTICATION
      </div>
    </div>
  )
}
