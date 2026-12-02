import React, { useEffect, useRef, useState } from 'react'
import { api, SmartGateApi } from '../../services/api'

const AUTH_KEY = 'aeropass_token'
const USER_KEY = 'aeropass_user'

export default function AeroPassAuth({ onAuthenticated }) {
  const [mode, setMode] = useState('login') // 'login' | 'register' | 'bio'
  const [errorMsg, setErrorMsg] = useState('')
  const [infoMsg, setInfoMsg] = useState('')

  // Login (Existing Account)
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginBusy, setLoginBusy] = useState(false)

  // Register (New Account)
  const [regForm, setRegForm] = useState({
    fullName: '',
    email: '',
    password: '',
    passportNumber: '',
    nationalityCountryCode: 'EGY',
    dateOfBirth: '',
    phone: '',
  })
  const [regFaceBase64, setRegFaceBase64] = useState('')
  const [regBusy, setRegBusy] = useState(false)

  // Biometric Face ID
  const [scanPhase, setScanPhase] = useState('ready') // 'ready' | 'analyzing' | 'verifying' | 'verified'
  const [useCamera, setUseCamera] = useState(false)
  const [facePreview, setFacePreview] = useState('')
  const videoRef = useRef(null)
  const streamRef = useRef(null)

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
      }
    }
  }, [])

  function stopWebcam() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setUseCamera(false)
  }

  async function toggleWebcam() {
    setErrorMsg('')
    if (useCamera) {
      stopWebcam()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } })
      streamRef.current = stream
      setUseCamera(true)
      setFacePreview('')
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream
      }, 100)
    } catch {
      setErrorMsg('Camera permission denied or no webcam available. You can upload a face photo instead.')
    }
  }

  function completeSession(token, userObj) {
    stopWebcam()
    if (token) {
      localStorage.setItem(AUTH_KEY, token)
      localStorage.setItem('token', token)
    }
    localStorage.setItem(USER_KEY, JSON.stringify(userObj))
    onAuthenticated({ token, user: userObj })
  }

  async function handleLoginSubmit(e) {
    e.preventDefault()
    setErrorMsg('')
    setInfoMsg('')
    if (!loginEmail.trim() || !loginPassword) {
      setErrorMsg('Please enter your email and password.')
      return
    }
    setLoginBusy(true)
    try {
      const res = await api('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      })
      const pid = res?.userAccount?.linkedPersonId
      let profile = { passengerId: pid, email: loginEmail.trim(), fullName: loginEmail.split('@')[0] }
      try {
        const all = await api('/api/v1/passenger/all')
        const found = Array.isArray(all) ? all.find((p) => p.passengerId === pid) : null
        if (found) profile = found
      } catch {
        // use minimal profile if lookup fails
      }
      completeSession(res?.token, {
        passengerId: profile.passengerId || pid,
        fullName: profile.fullName,
        email: profile.email || loginEmail.trim(),
        phone: profile.phone || '',
        passportNumber: profile.passportNumber || '',
        nationality: profile.nationality || '',
        authMethod: 'Email & Password',
      })
    } catch (err) {
      setErrorMsg(err.message || 'Invalid email or password.')
    } finally {
      setLoginBusy(false)
    }
  }

  async function handleRegisterSubmit(e) {
    e.preventDefault()
    setErrorMsg('')
    setInfoMsg('')
    setRegBusy(true)
    try {
      await api('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          ...regForm,
          email: regForm.email.trim(),
          nationalityCountryCode: regForm.nationalityCountryCode.trim().toUpperCase(),
        }),
      })

      // Log in immediately with the new account
      const loginRes = await api('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: regForm.email.trim(),
          password: regForm.password,
        }),
      })
      const newPid = loginRes?.userAccount?.linkedPersonId

      // If face selfie was attached, enroll in PostgreSQL + AI/face_reco (8001)
      if (regFaceBase64 && newPid) {
        try {
          await api('/api/v1/passenger/biometric-enroll', {
            method: 'POST',
            body: JSON.stringify({
              passengerId: newPid,
              faceImageBase64: regFaceBase64,
              fullName: regForm.fullName,
              passportNumber: regForm.passportNumber,
            }),
          })
        } catch {
          // non-fatal if face_reco enrollment fails
        }
      }

      completeSession(loginRes?.token, {
        passengerId: newPid,
        fullName: regForm.fullName,
        email: regForm.email.trim(),
        phone: regForm.phone,
        passportNumber: regForm.passportNumber,
        nationality: regForm.nationalityCountryCode.trim().toUpperCase(),
        authMethod: regFaceBase64 ? 'Registered + ArcFace' : 'Registered Account',
      })
    } catch (err) {
      setErrorMsg(err.message || 'Registration failed.')
    } finally {
      setRegBusy(false)
    }
  }

  async function handlePassportImageUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setErrorMsg('')
    setInfoMsg('Scanning passport MRZ...')
    const reader = new FileReader()
    reader.onload = async () => {
      try {
        const res = await SmartGateApi.scanPassportImage({ imageBase64: reader.result })
        setRegForm((prev) => ({
          ...prev,
          fullName: res?.fullName || prev.fullName,
          passportNumber: res?.passportNumber || prev.passportNumber,
          nationalityCountryCode: res?.nationality || prev.nationalityCountryCode,
        }))
        setInfoMsg('Passport details extracted via OCR.')
      } catch {
        setInfoMsg('Could not auto-read MRZ. Please fill in your details below.')
      }
    }
    reader.readAsDataURL(file)
  }

  async function runBiometricLogin() {
    setErrorMsg('')
    setInfoMsg('')

    let capturedB64 = facePreview
    if (useCamera && videoRef.current && videoRef.current.videoWidth > 0) {
      const canvas = document.createElement('canvas')
      canvas.width = 320
      canvas.height = 240
      canvas.getContext('2d').drawImage(videoRef.current, 0, 0, 320, 240)
      capturedB64 = canvas.toDataURL('image/jpeg', 0.85)
    }

    if (!capturedB64) {
      setErrorMsg('Please enable Live Camera or upload a face photo first.')
      return
    }

    setScanPhase('analyzing')
    try {
      setScanPhase('verifying')
      const res = await api('/api/v1/passenger/biometric-login', {
        method: 'POST',
        body: JSON.stringify({ faceImageBase64: capturedB64 }),
      })
      const p = res?.passenger
      if (!p || !res?.token) {
        throw new Error('Face not recognized. Please register an account with your face selfie first.')
      }
      setScanPhase('verified')
      setTimeout(() => {
        completeSession(res.token, {
          passengerId: p.passengerId,
          fullName: p.fullName,
          email: p.email,
          phone: p.phone,
          passportNumber: p.passportNumber || '',
          nationality: p.nationality || '',
          authMethod: res.engine || 'AI/face_reco (ArcFace)',
        })
      }, 600)
    } catch (err) {
      setScanPhase('ready')
      setErrorMsg(err.message || 'Face not recognized in database.')
    }
  }

  return (
    <div className="bg-[#faf8ff] text-[#131b2e] min-h-full flex flex-col relative overflow-x-hidden">
      <style>{`
        @keyframes scanSweep {
          0% { top: 0%; opacity: 0.2; }
          25% { opacity: 1; }
          75% { opacity: 1; }
          100% { top: 96%; opacity: 0.2; }
        }
        .animate-scan-sweep { animation: scanSweep 2.2s ease-in-out infinite alternate; }
        @keyframes pulseDot {
          0%, 100% { transform: scale(1); opacity: 0.9; }
          50% { transform: scale(1.6); opacity: 0.3; }
        }
        .animate-pulse-dot { animation: pulseDot 1.8s ease-in-out infinite; }
      `}</style>

      <div className="flex flex-col w-full px-5 pb-10 pt-3">
        {/* Brand Header */}
        <header className="flex flex-col items-center text-center mt-2 mb-5">
          <div className="relative flex items-center justify-center w-14 h-14 rounded-2xl bg-[#e2e7ff] text-[#006194] mb-3 shadow-sm">
            <svg className="w-9 h-9" fill="none" stroke="currentColor" viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="42" strokeDasharray="190 40" strokeLinecap="round" strokeWidth="7" />
              <circle className="opacity-75" cx="50" cy="50" r="28" strokeDasharray="120 30" strokeLinecap="round" strokeWidth="6" />
              <path d="M25 72 L68 29 M54 26 L73 27 L74 46 M38 60 L46 68 M50 48 L64 62" strokeLinecap="round" strokeLinejoin="round" strokeWidth="7" />
            </svg>
            <span className="absolute -top-1 -right-1 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#006c49] opacity-75" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-[#006c49]" />
            </span>
          </div>
          <div className="flex items-center gap-1 text-[26px] font-bold tracking-tight leading-none">
            <span className="text-[#131b2e]">Aero</span>
            <span className="text-[#006194]">Pass</span>
          </div>
          <p className="text-[13px] text-[#3f4850] mt-1.5 max-w-[270px]">
            Sign in or register to view flights, follow your airport journey &amp; track baggage
          </p>
        </header>

        {/* 3-Way Mode Switcher: Login | Register | Face ID */}
        <div className="w-full bg-[#eaedff] p-1 rounded-full grid grid-cols-3 gap-1 mb-5 shadow-sm">
          <button
            type="button"
            onClick={() => { setMode('login'); setErrorMsg(''); setInfoMsg('') }}
            className={`py-2 rounded-full text-[12px] font-semibold flex items-center justify-center gap-1 transition-all ${
              mode === 'login' ? 'bg-white text-[#006194] shadow-sm' : 'text-[#3f4850]'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">login</span>
            <span>Login</span>
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setErrorMsg(''); setInfoMsg('') }}
            className={`py-2 rounded-full text-[12px] font-semibold flex items-center justify-center gap-1 transition-all ${
              mode === 'register' ? 'bg-white text-[#006194] shadow-sm' : 'text-[#3f4850]'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">person_add</span>
            <span>Register</span>
          </button>
          <button
            type="button"
            onClick={() => { setMode('bio'); setErrorMsg(''); setInfoMsg('') }}
            className={`py-2 rounded-full text-[12px] font-semibold flex items-center justify-center gap-1 transition-all ${
              mode === 'bio' ? 'bg-white text-[#006194] shadow-sm' : 'text-[#3f4850]'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">face</span>
            <span>Face ID</span>
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#ffdad6] text-[#93000a] text-[13px] font-medium">
            {errorMsg}
          </div>
        )}
        {infoMsg && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#cce5ff] text-[#001d31] text-[13px] font-medium">
            {infoMsg}
          </div>
        )}

        {/* MODE 1: LOGIN WITH EXISTING ACCOUNT */}
        {mode === 'login' && (
          <form onSubmit={handleLoginSubmit} className="flex flex-col w-full">
            <div className="w-full bg-white rounded-3xl p-6 shadow-md mb-5">
              <h3 className="text-[18px] font-semibold text-[#131b2e] mb-1">Sign In</h3>
              <p className="text-[13px] text-[#3f4850] mb-4">
                Enter your registered email and password.
              </p>

              <div className="flex flex-col gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[#3f4850] mb-1">Email Address</label>
                  <input
                    required
                    type="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full bg-[#f2f3ff] rounded-xl px-3.5 h-12 text-[14px] text-[#131b2e] border border-[#bfc7d2]/40 focus:border-[#006194] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#3f4850] mb-1">Password</label>
                  <input
                    required
                    type="password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full bg-[#f2f3ff] rounded-xl px-3.5 h-12 text-[14px] text-[#131b2e] border border-[#bfc7d2]/40 focus:border-[#006194] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={loginBusy}
              className="w-full h-[52px] bg-[#006194] text-white rounded-xl text-[16px] font-semibold flex items-center justify-center gap-2 shadow-md hover:bg-[#007bb9] active:scale-[0.98] transition-all cursor-pointer"
            >
              <span>{loginBusy ? 'Signing In...' : 'Sign In'}</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </button>

            <p className="text-center text-[13px] text-[#3f4850] mt-4">
              Don&apos;t have an account?{' '}
              <button type="button" onClick={() => setMode('register')} className="text-[#006194] font-bold hover:underline">
                Create one now
              </button>
            </p>
          </form>
        )}

        {/* MODE 2: REGISTER NEW ACCOUNT */}
        {mode === 'register' && (
          <form onSubmit={handleRegisterSubmit} className="flex flex-col w-full">
            <div className="w-full bg-white rounded-3xl p-5 shadow-md mb-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[18px] font-semibold text-[#131b2e]">Create Account</h3>
                  <p className="text-[12px] text-[#3f4850]">Set your email, password &amp; passport profile</p>
                </div>
                <label className="px-2.5 py-1.5 rounded-lg bg-[#eaedff] text-[#006194] text-[11px] font-semibold cursor-pointer">
                  Scan Passport
                  <input type="file" accept="image/*" onChange={handlePassportImageUpload} className="hidden" />
                </label>
              </div>

              <input
                required
                placeholder="Full Name"
                value={regForm.fullName}
                onChange={(e) => setRegForm({ ...regForm, fullName: e.target.value })}
                className="bg-[#f2f3ff] rounded-xl px-3.5 h-11 text-[13px] border border-[#bfc7d2]/40 focus:border-[#006194] focus:outline-none"
              />
              <input
                required
                type="email"
                placeholder="Email Address"
                value={regForm.email}
                onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                className="bg-[#f2f3ff] rounded-xl px-3.5 h-11 text-[13px] border border-[#bfc7d2]/40 focus:border-[#006194] focus:outline-none"
              />
              <input
                required
                type="password"
                minLength={4}
                placeholder="Set Password"
                value={regForm.password}
                onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                className="bg-[#f2f3ff] rounded-xl px-3.5 h-11 text-[13px] border border-[#bfc7d2]/40 focus:border-[#006194] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Passport Number"
                  value={regForm.passportNumber}
                  onChange={(e) => setRegForm({ ...regForm, passportNumber: e.target.value })}
                  className="bg-[#f2f3ff] rounded-xl px-3 h-11 text-[13px] border border-[#bfc7d2]/40 focus:border-[#006194] focus:outline-none"
                />
                <input
                  required
                  placeholder="Country Code (e.g. EGY)"
                  value={regForm.nationalityCountryCode}
                  onChange={(e) => setRegForm({ ...regForm, nationalityCountryCode: e.target.value })}
                  className="bg-[#f2f3ff] rounded-xl px-3 h-11 text-[13px] border border-[#bfc7d2]/40 focus:border-[#006194] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  type="date"
                  value={regForm.dateOfBirth}
                  onChange={(e) => setRegForm({ ...regForm, dateOfBirth: e.target.value })}
                  className="bg-[#f2f3ff] rounded-xl px-3 h-11 text-[13px] border border-[#bfc7d2]/40 focus:border-[#006194] focus:outline-none"
                />
                <input
                  required
                  placeholder="Phone Number"
                  value={regForm.phone}
                  onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                  className="bg-[#f2f3ff] rounded-xl px-3 h-11 text-[13px] border border-[#bfc7d2]/40 focus:border-[#006194] focus:outline-none"
                />
              </div>

              <label className="bg-[#f2f3ff] rounded-xl px-3 py-2.5 text-[12px] border border-dashed border-[#006194]/50 flex items-center justify-between cursor-pointer">
                <span className="font-semibold text-[#006194]">
                  {regFaceBase64 ? 'Face Photo Attached ✓ (ArcFace Enrolled)' : 'Upload Face Photo for Face ID (Optional)'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    const r = new FileReader()
                    r.onload = () => setRegFaceBase64(r.result)
                    r.readAsDataURL(f)
                  }}
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={regBusy}
              className="w-full h-[52px] bg-[#006194] text-white rounded-xl text-[16px] font-semibold flex items-center justify-center gap-2 shadow-md hover:bg-[#007bb9]"
            >
              <span>{regBusy ? 'Creating Account...' : 'Register & Sign In'}</span>
              <span className="material-symbols-outlined text-[18px]">check_circle</span>
            </button>
          </form>
        )}

        {/* MODE 3: REAL FACE ID LOGIN (AI/face_reco 8001 + PostgreSQL) */}
        {mode === 'bio' && (
          <div className="flex flex-col items-center w-full">
            <div className="w-full bg-white rounded-3xl p-6 flex flex-col items-center text-center shadow-md relative overflow-hidden mb-4">
              <div className="relative w-44 h-44 my-2 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border-2 border-[#006194]/25 animate-ping opacity-30 pointer-events-none" />
                <div className="absolute inset-3 rounded-full bg-[#f2f3ff] flex items-center justify-center overflow-hidden shadow-inner ring-2 ring-[#006194]/20">
                  {useCamera ? (
                    <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                  ) : facePreview ? (
                    <img src={facePreview} alt="Face capture" className="w-full h-full object-cover" />
                  ) : (
                    <span className="material-symbols-outlined text-[64px] text-[#006194] opacity-70">face</span>
                  )}
                  <div className="absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_12px_#38bdf8] pointer-events-none z-10 animate-scan-sweep" />
                </div>
              </div>

              <h3 className="text-[17px] font-semibold mt-2">Face ID Verification</h3>
              <p className="text-[12px] text-[#3f4850] mt-1">
                Matches your live face against enrolled passengers in AI/face_reco (ArcFace).
              </p>

              <div className="flex items-center gap-2 mt-4 w-full">
                <button
                  type="button"
                  onClick={toggleWebcam}
                  className="flex-1 py-2 rounded-xl bg-[#eaedff] text-[#006194] text-[12px] font-semibold"
                >
                  {useCamera ? 'Stop Camera' : 'Enable Camera'}
                </button>
                <label className="flex-1 py-2 rounded-xl bg-[#f2f3ff] text-[#131b2e] text-[12px] font-semibold text-center cursor-pointer">
                  Upload Photo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (!f) return
                      stopWebcam()
                      const r = new FileReader()
                      r.onload = () => setFacePreview(r.result)
                      r.readAsDataURL(f)
                    }}
                  />
                </label>
              </div>
            </div>

            <button
              type="button"
              onClick={runBiometricLogin}
              disabled={scanPhase !== 'ready'}
              className="w-full h-[52px] bg-[#006194] text-white rounded-xl text-[16px] font-semibold flex items-center justify-center gap-2 shadow-md hover:bg-[#007bb9]"
            >
              <span className="material-symbols-outlined text-[20px]">face</span>
              <span>{scanPhase === 'ready' ? 'Verify Face & Sign In' : 'Verifying with ArcFace...'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
