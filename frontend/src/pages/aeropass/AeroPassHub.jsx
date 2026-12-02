import React, { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { api } from '../../services/api'
import AirportMapTab from './AirportMapTab'

export default function AeroPassHub({ session, onLogout }) {
  const [tab, setTab] = useState('flights') // 'home' | 'baggage' | 'pass' | 'wayfinding' | 'flights'
  const [allFlights, setAllFlights] = useState([])
  const [flightSearch, setFlightSearch] = useState('')
  const [flightFilter, setFlightFilter] = useState('all') // 'all' | 'mine' | 'boarding'
  const [activeFlight, setActiveFlight] = useState(null)
  const [processState, setProcessState] = useState(null)
  const [bags, setBags] = useState([])
  const [bagHistories, setBagHistories] = useState({})
  const [notifications, setNotifications] = useState([])
  const [showNotifs, setShowNotifs] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [linkForm, setLinkForm] = useState({ bookingReference: '', passportNumber: session?.user?.passportNumber || '' })
  const [actionMsg, setActionMsg] = useState('')
  const [actionErr, setActionErr] = useState('')
  const [routeResult, setRouteResult] = useState(null)
  const [selectedGate, setSelectedGate] = useState(null)

  const user = session?.user || {}
  const token = session?.token

  async function loadAllData() {
    if (token) localStorage.setItem('token', token)

    // 1. Live flights from PostgreSQL
    try {
      const fList = await api('/api/v1/flights/all')
      if (Array.isArray(fList)) setAllFlights(fList)
    } catch {
      setAllFlights([])
    }

    // 2. Logged-in passenger's active flight booking
    try {
      const curr = await api('/api/v1/passenger/flights/current')
      setActiveFlight(curr?.activeBooking || null)
    } catch {
      setActiveFlight(null)
    }

    // 3. Real airport journey progress from PostgreSQL
    try {
      const proc = await api('/api/v1/passenger/process')
      setProcessState(proc || null)
    } catch {
      setProcessState(null)
    }

    // 4. Real baggage belonging to this passenger + checkpoint history
    try {
      const allBags = await api('/api/v1/baggage-tracking/all')
      if (Array.isArray(allBags) && user?.passengerId) {
        const mine = allBags.filter((b) => Number(b.passengerId) === Number(user.passengerId))
        setBags(mine)
        const histories = {}
        await Promise.all(
          mine.map(async (b) => {
            try {
              const h = await api(`/api/v1/baggage-tracking/history/${b.bagId}`)
              histories[b.bagId] = h?.timeline || []
            } catch {
              histories[b.bagId] = []
            }
          })
        )
        setBagHistories(histories)
      }
    } catch {
      setBags([])
    }

    // 5. Real notifications for this passenger
    if (user?.passengerId) {
      try {
        const n = await api(`/api/v1/passenger/notifications?passengerId=${user.passengerId}`)
        if (Array.isArray(n)) setNotifications(n)
      } catch {
        setNotifications([])
      }
    }
  }

  useEffect(() => {
    loadAllData()
  }, [user?.passengerId])

  useEffect(() => {
    if (!activeFlight) {
      setQrDataUrl('')
      return
    }
    const payload = `AEROPASS|PID:${user.passengerId}|BK:${activeFlight.bookingId}|FLT:${activeFlight.flightNumber}|GATE:${activeFlight.boardingGate?.gateNumber || 'TBD'}`
    QRCode.toDataURL(payload, { width: 220, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => {})
  }, [activeFlight, user.passengerId])

  async function handleBookFlight(flightId) {
    setActionMsg('')
    setActionErr('')
    try {
      const res = await api('/api/v1/passenger/bookings/book', {
        method: 'POST',
        body: JSON.stringify({ flightId, bookingClass: 'Economy' }),
      })
      setActionMsg(`Booked flight ${res.flightNumber} (Ref: ${res.bookingReference}, Seat: ${res.seatNumber}).`)
      await loadAllData()
      setTab('home')
    } catch (err) {
      setActionErr(err.message || 'Could not book flight.')
    }
  }

  async function handleLinkBooking(e) {
    e.preventDefault()
    setActionMsg('')
    setActionErr('')
    try {
      await api('/api/v1/passenger/bookings/link', {
        method: 'POST',
        body: JSON.stringify(linkForm),
      })
      setActionMsg('Booking linked to your account.')
      await loadAllData()
    } catch (err) {
      setActionErr(err.message || 'Could not link booking.')
    }
  }

  async function calculateRoute(gateNum, targetId) {
    setSelectedGate(gateNum)
    try {
      const out = await api('/api/v1/passenger/navigation/route', {
        method: 'POST',
        body: JSON.stringify({
          currentLocation: { xCoord: 20, yCoord: 15, zoneId: 1 },
          destinationType: 'gate',
          targetGateId: Number(targetId || 1),
        }),
      })
      setRouteResult(out)
    } catch {
      setRouteResult(null)
    }
  }

  const filteredFlights = allFlights.filter((f) => {
    if (flightFilter === 'mine' && activeFlight?.flightId !== f.flightId) return false
    if (flightFilter === 'boarding' && !String(f.status || '').toLowerCase().includes('board')) return false
    if (flightSearch.trim()) {
      const q = flightSearch.toLowerCase()
      return (
        String(f.flightNumber || '').toLowerCase().includes(q) ||
        String(f.destinationCity || '').toLowerCase().includes(q) ||
        String(f.destinationAirport || '').toLowerCase().includes(q) ||
        String(f.airline || '').toLowerCase().includes(q)
      )
    }
    return true
  })

  const journeySteps = [
    { label: 'Account & Passport Registered', done: processState?.registered },
    { label: 'Flight Booked / Confirmed', done: processState?.hasBooking },
    { label: 'Check-In Completed', done: processState?.checkedIn },
    { label: `Baggage Drop (${processState?.baggageCount || 0} bag${(processState?.baggageCount || 0) === 1 ? '' : 's'})`, done: processState?.baggageDropped },
    { label: `X-Ray Security Screening ${processState?.baggageStatus ? `(${processState.baggageStatus})` : ''}`, done: processState?.baggageScreened },
    { label: 'Biometric Security Gate Cleared', done: processState?.securityCleared },
    { label: 'Boarded Aircraft', done: processState?.boarded },
  ]

  return (
    <div className="bg-[#faf8ff] text-[#131b2e] min-h-full flex flex-col">
      {/* Top App Bar */}
      <header className="px-4 py-3 bg-white border-b border-[#e2e7ff] flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#e2e7ff] text-[#006194] flex items-center justify-center font-bold text-[13px]">
            AP
          </div>
          <div>
            <div className="text-[13px] font-bold leading-tight">{user.fullName}</div>
            <div className="text-[11px] text-[#3f4850]">
              {activeFlight ? `Flight ${activeFlight.flightNumber} · Gate ${activeFlight.boardingGate?.gateNumber || 'TBD'}` : 'No active flight'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowNotifs(!showNotifs)}
            className="relative w-9 h-9 rounded-full bg-[#f2f3ff] flex items-center justify-center text-[#131b2e]"
            title="Notifications"
          >
            <span className="material-symbols-outlined text-[19px]">notifications</span>
            {notifications.length > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#ba1a1a]" />
            )}
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="px-2.5 py-1.5 rounded-lg bg-[#f2f3ff] text-[11px] font-semibold text-[#131b2e]"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Notifications Drawer */}
      {showNotifs && (
        <div className="mx-4 mt-3 p-3.5 rounded-2xl bg-white border border-[#e2e7ff] shadow-md">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[13px] font-bold">Notifications ({notifications.length})</span>
            <button type="button" onClick={() => setShowNotifs(false)} className="text-[11px] text-[#006194] font-semibold">Close</button>
          </div>
          {notifications.length === 0 ? (
            <div className="text-[12px] text-[#3f4850]">No notifications for your account yet.</div>
          ) : (
            <div className="flex flex-col gap-2">
              {notifications.map((n, i) => (
                <div key={i} className="p-2.5 rounded-xl bg-[#f2f3ff] text-[12px]">
                  <div className="font-semibold">{n.title}</div>
                  <div className="text-[#3f4850]">{n.content}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {actionMsg && (
        <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-[#6cf8bb] text-[#002113] text-[12px] font-semibold">
          {actionMsg}
        </div>
      )}
      {actionErr && (
        <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-[#ffdad6] text-[#93000a] text-[12px] font-semibold">
          {actionErr}
        </div>
      )}

      {/* Main Tab Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 pb-24">
        {/* TAB 1: MY TRIP & JOURNEY PROCESS */}
        {tab === 'home' && (
          <div className="flex flex-col gap-4">
            {activeFlight ? (
              <>
                <div className="rounded-3xl bg-gradient-to-br from-[#006194] to-[#071739] text-white p-5 shadow-lg">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-mono text-[13px] font-bold bg-white/15 px-2.5 py-0.5 rounded-full">
                      {activeFlight.flightNumber}
                    </span>
                    <span className="text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-[#6ffbbe] text-[#002113]">
                      {activeFlight.flightStatus}
                    </span>
                  </div>
                  <div className="text-[12px] text-white/80">
                    Departure: {activeFlight.scheduledDeparture ? new Date(activeFlight.scheduledDeparture).toLocaleString() : '—'}
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-3 mt-3 border-t border-white/15">
                    <div>
                      <div className="text-[10px] text-white/70 uppercase">Boarding Gate</div>
                      <div className="font-mono text-[18px] font-bold">{activeFlight.boardingGate?.gateNumber || 'TBD'}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-white/70 uppercase">Booking Ref</div>
                      <div className="font-mono text-[14px] font-bold">{processState?.bookingReference || `#${activeFlight.bookingId}`}</div>
                    </div>
                  </div>
                </div>

                {/* Real Airport Process Tracker */}
                <div className="bg-white rounded-3xl p-4 shadow-sm border border-[#e2e7ff]">
                  <div className="flex items-center justify-between mb-3">
                    <div className="text-[15px] font-bold">Airport Journey Process</div>
                    <button
                      type="button"
                      onClick={() => setTab('wayfinding')}
                      className="text-[11px] font-bold text-[#006194] bg-[#eaedff] px-2.5 py-1 rounded-full"
                    >
                      Guide Me on Map →
                    </button>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {(() => {
                      const nextIdx = journeySteps.findIndex((st) => !st.done)
                      return journeySteps.map((s, idx) => {
                        const isNext = idx === nextIdx
                        return (
                          <div key={idx} className={`flex items-center justify-between gap-2 p-2 rounded-xl ${isNext ? 'bg-[#f2f3ff] border border-[#cce5ff]' : ''}`}>
                            <div className="flex items-center gap-3">
                              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-bold flex-shrink-0 ${
                                s.done ? 'bg-[#006c49] text-white' : isNext ? 'bg-[#006194] text-white' : 'bg-[#eaedff] text-[#707881]'
                              }`}>
                                {s.done ? '✓' : idx + 1}
                              </span>
                              <div>
                                <div className={`text-[13px] ${s.done ? 'font-semibold text-[#131b2e]' : isNext ? 'font-bold text-[#006194]' : 'text-[#707881]'}`}>
                                  {s.label}
                                </div>
                                {isNext && <div className="text-[10px] font-semibold text-[#006194]">NEXT STEP</div>}
                              </div>
                            </div>
                            {isNext && (
                              <button
                                type="button"
                                onClick={() => setTab('wayfinding')}
                                className="px-2.5 py-1 rounded-lg bg-[#006194] text-white text-[11px] font-semibold whitespace-nowrap"
                              >
                                How to go →
                              </button>
                            )}
                          </div>
                        )
                      })
                    })()}
                  </div>
                </div>
              </>
            ) : (
              <div className="bg-white rounded-3xl p-5 shadow-sm border border-[#e2e7ff] text-center">
                <span className="material-symbols-outlined text-[40px] text-[#006194]">flight</span>
                <div className="text-[16px] font-bold mt-2">No Flight Booked Yet</div>
                <p className="text-[13px] text-[#3f4850] mt-1 mb-4">
                  Book a flight from Live Flights or link an existing booking reference to follow your airport journey and track baggage.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('flights')}
                  className="w-full h-11 rounded-xl bg-[#006194] text-white text-[14px] font-semibold"
                >
                  Browse Live Flights
                </button>
              </div>
            )}

            {/* Link Existing Booking */}
            <form onSubmit={handleLinkBooking} className="bg-white rounded-2xl p-4 shadow-sm border border-[#e2e7ff] flex flex-col gap-2.5">
              <div className="font-semibold text-[14px]">Link Existing Booking Reference</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Booking Ref"
                  value={linkForm.bookingReference}
                  onChange={(e) => setLinkForm({ ...linkForm, bookingReference: e.target.value })}
                  className="bg-[#f2f3ff] rounded-xl px-3 h-10 text-[12px] border border-[#bfc7d2]/40"
                />
                <input
                  required
                  placeholder="Passport #"
                  value={linkForm.passportNumber}
                  onChange={(e) => setLinkForm({ ...linkForm, passportNumber: e.target.value })}
                  className="bg-[#f2f3ff] rounded-xl px-3 h-10 text-[12px] border border-[#bfc7d2]/40"
                />
              </div>
              <button type="submit" className="h-10 rounded-xl bg-[#071739] text-white text-[13px] font-semibold">
                Link Booking
              </button>
            </form>
          </div>
        )}

        {/* TAB 2: BAGGAGE TRACKING */}
        {tab === 'baggage' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="font-bold text-[17px]">My Checked Baggage</div>
              <button type="button" onClick={loadAllData} className="text-[12px] text-[#006194] font-semibold">Refresh</button>
            </div>
            {!activeFlight ? (
              <div className="bg-white rounded-2xl p-5 shadow-sm border border-[#e2e7ff] text-[13px] text-[#3f4850]">
                Book or link a flight first to check in and track your baggage.
              </div>
            ) : bags.length === 0 ? (
              <div className="bg-white rounded-2xl p-5 shadow-sm border border-[#e2e7ff] text-[13px] text-[#3f4850]">
                No checked bags recorded for your account yet. Drop your bag at the Self Baggage Drop terminal to track it live here.
              </div>
            ) : (
              bags.map((b) => {
                const timeline = bagHistories[b.bagId] || []
                return (
                  <div key={b.bagId} className="bg-white rounded-2xl p-4 shadow-sm border border-[#e2e7ff]">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-[14px]">{b.qrCode || b.rfidTag}</span>
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#6cf8bb] text-[#00714d]">
                        {b.currentStatus}
                      </span>
                    </div>
                    <div className="text-[12px] text-[#3f4850] mt-1">
                      Location: {b.currentLocation} · Weight: {b.weightKg} kg
                    </div>
                    {timeline.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-col gap-1.5">
                        {timeline.map((t, idx) => (
                          <div key={idx} className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-[#131b2e]">{t.type} · {t.location}</span>
                            <span className="text-[#707881] font-mono">
                              {t.time ? new Date(t.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        )}

        {/* TAB 3: DIGITAL BOARDING PASS */}
        {tab === 'pass' && (
          !activeFlight ? (
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-[#e2e7ff] text-center">
              <div className="text-[16px] font-bold">No Active Boarding Pass</div>
              <p className="text-[13px] text-[#3f4850] mt-1 mb-4">Book a flight in the Flights tab to generate your digital boarding pass.</p>
              <button type="button" onClick={() => setTab('flights')} className="px-4 py-2.5 rounded-xl bg-[#006194] text-white text-[13px] font-semibold">
                Go to Flights
              </button>
            </div>
          ) : (
            <div className="bg-white rounded-3xl p-6 shadow-md border border-[#e2e7ff] flex flex-col items-center text-center">
              <div className="text-[12px] font-bold uppercase tracking-wider text-[#006194]">Digital Boarding Pass</div>
              <div className="font-mono text-[24px] font-bold mt-1">{activeFlight.flightNumber}</div>
              <div className="text-[13px] text-[#3f4850] mb-4">{user.fullName}</div>

              {qrDataUrl && (
                <div className="p-3 rounded-2xl bg-[#f2f3ff] border border-[#dae2fd] mb-4">
                  <img src={qrDataUrl} alt="Boarding Pass QR" className="w-48 h-48" />
                </div>
              )}

              <div className="w-full grid grid-cols-3 gap-2 pt-3 border-t border-slate-100">
                <div>
                  <div className="text-[10px] text-[#707881] uppercase">Gate</div>
                  <div className="font-mono font-bold text-[15px]">{activeFlight.boardingGate?.gateNumber || 'TBD'}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#707881] uppercase">Status</div>
                  <div className="font-bold text-[13px] text-[#006c49]">{activeFlight.flightStatus}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#707881] uppercase">Auth</div>
                  <div className="font-bold text-[12px] text-[#006194]">{user.authMethod}</div>
                </div>
              </div>
            </div>
          )
        )}

        {/* TAB 4: TERMINAL WAYFINDING MAP */}
        {tab === 'wayfinding' && (
          <AirportMapTab
            activeFlight={activeFlight}
            processState={processState}
            allFlights={allFlights}
          />
        )}

        {/* TAB 5: LIVE FLIGHTS (FIDS FROM POSTGRESQL) */}
        {tab === 'flights' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold text-[#006194] uppercase">Live Airport Schedule</div>
                <h2 className="text-[22px] font-bold leading-tight">Flight Information</h2>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#e2e7ff] text-[11px] font-semibold text-[#006c49]">
                <span className="w-2 h-2 rounded-full bg-[#006c49]" />
                Live FIDS
              </span>
            </div>

            <input
              type="text"
              value={flightSearch}
              onChange={(e) => setFlightSearch(e.target.value)}
              placeholder="Search flight, city, or airline..."
              className="w-full bg-white rounded-2xl px-4 h-11 text-[13px] border border-[#e2e7ff] shadow-xs focus:outline-none focus:border-[#006194]"
            />

            <div className="flex items-center gap-2 overflow-x-auto">
              <button
                type="button"
                onClick={() => setFlightFilter('all')}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap ${
                  flightFilter === 'all' ? 'bg-[#006194] text-white' : 'bg-white text-[#3f4850] border border-[#e2e7ff]'
                }`}
              >
                All ({allFlights.length})
              </button>
              <button
                type="button"
                onClick={() => setFlightFilter('mine')}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap ${
                  flightFilter === 'mine' ? 'bg-[#006194] text-white' : 'bg-white text-[#3f4850] border border-[#e2e7ff]'
                }`}
              >
                My Flight {activeFlight ? `(${activeFlight.flightNumber})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setFlightFilter('boarding')}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap ${
                  flightFilter === 'boarding' ? 'bg-[#006194] text-white' : 'bg-white text-[#3f4850] border border-[#e2e7ff]'
                }`}
              >
                Boarding Now
              </button>
            </div>

            {filteredFlights.length === 0 ? (
              <div className="bg-white rounded-2xl p-5 text-center text-[13px] text-[#3f4850] border border-[#e2e7ff]">
                No flights match your filter.
              </div>
            ) : (
              filteredFlights.map((f) => {
                const isMine = activeFlight?.flightId === f.flightId
                const depTime = f.scheduledDeparture
                  ? new Date(f.scheduledDeparture).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                  : '—'
                const isBoarding = String(f.status || '').toLowerCase().includes('board')

                return (
                  <div
                    key={f.flightId}
                    className={`bg-white rounded-2xl p-4 shadow-sm border ${
                      isMine ? 'border-[#006194] ring-2 ring-[#006194]/15' : 'border-[#e2e7ff]'
                    }`}
                  >
                    {isMine && (
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#006194] mb-1.5">
                        ★ Your Flight
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-mono text-[22px] font-bold leading-none">{depTime}</div>
                        <div className="text-[11px] text-[#707881] mt-1">Scheduled</div>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[16px] font-bold truncate">
                          {f.destinationCity || f.destinationAirport}{' '}
                          <span className="text-[12px] font-normal text-[#3f4850]">{f.destinationAirport}</span>
                        </div>
                        <div className="text-[12px] text-[#3f4850] truncate">
                          {f.flightNumber} · {f.airline}
                        </div>
                        <div className="mt-1.5">
                          <span className={`inline-block text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full ${
                            isBoarding ? 'bg-[#6ffbbe] text-[#002113]' : 'bg-[#eaedff] text-[#006194]'
                          }`}>
                            {f.status}
                          </span>
                        </div>
                      </div>
                      <div className="bg-[#006194] text-white rounded-xl px-3 py-2 text-center min-w-[64px]">
                        <div className="text-[9px] uppercase opacity-80">Gate</div>
                        <div className="font-mono text-[18px] font-bold leading-tight">{f.boardingGate || 'TBD'}</div>
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-[11px] text-[#3f4850]">
                        {f.originAirport} → {f.destinationAirport}
                      </span>
                      {isMine ? (
                        <button
                          type="button"
                          onClick={() => setTab('home')}
                          className="px-3 py-1.5 rounded-lg bg-[#6ffbbe] text-[#002113] text-[12px] font-bold"
                        >
                          Follow Process →
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleBookFlight(f.flightId)}
                          className="px-3 py-1.5 rounded-lg bg-[#006194] text-white text-[12px] font-semibold"
                        >
                          Book Flight
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>

      {/* Bottom 5-Tab Navigation Bar */}
      <nav className="sticky bottom-0 bg-white border-t border-[#e2e7ff] grid grid-cols-5 py-2 px-1">
        {[
          { id: 'home', icon: 'explore', label: 'My Trip' },
          { id: 'baggage', icon: 'luggage', label: 'Baggage' },
          { id: 'pass', icon: 'qr_code_2', label: 'Digital Pass' },
          { id: 'wayfinding', icon: 'map', label: 'Map' },
          { id: 'flights', icon: 'schedule', label: 'Flights' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl ${
              tab === item.id ? 'text-[#006194] font-bold' : 'text-[#707881]'
            }`}
          >
            <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
            <span className="text-[10px]">{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
