import React, { useEffect, useMemo, useState } from 'react'
import { api } from '../../services/api'

const AIRPORT_POIS = [
  { id: 'checkin', label: 'Check-In Hall', short: 'Check-In', x: 52, y: 235, zoneId: 1, icon: 'confirmation_number', category: 'Process' },
  { id: 'bagdrop', label: 'Self Bag Drop', short: 'Bag Drop', x: 52, y: 195, zoneId: 1, icon: 'luggage', category: 'Process' },
  { id: 'security', label: 'Fast-Track Security', short: 'Fast-Track', x: 118, y: 185, zoneId: 2, icon: 'verified_user', category: 'Security' },
  { id: 'dutyfree', label: 'Duty Free Galleria', short: 'Duty Free', x: 185, y: 78, zoneId: 2, icon: 'shopping_bag', category: 'Amenity' },
  { id: 'cafe', label: 'Sky Cafe', short: 'Sky Cafe', x: 232, y: 108, zoneId: 2, icon: 'local_cafe', category: 'Amenity' },
  { id: 'lounge', label: 'AeroGreen Lounge', short: 'Lounge', x: 288, y: 78, zoneId: 3, icon: 'weekend', category: 'Amenity' },
  { id: 'restroom', label: 'Restrooms & Water', short: 'Restrooms', x: 280, y: 165, zoneId: 3, icon: 'wc', category: 'Amenity' },
  { id: 'bagclaim', label: 'Baggage Claim', short: 'Bag Claim', x: 105, y: 235, zoneId: 4, icon: 'conveyor_belt', category: 'Baggage' },
]

function buildGateNodes(allFlights, activeFlight) {
  const seen = new Set()
  const gates = []
  const coords = [
    { x: 230, y: 36 },
    { x: 295, y: 36 },
    { x: 356, y: 42 },
    { x: 356, y: 110 },
    { x: 356, y: 175 },
    { x: 295, y: 215 },
  ]
  const prioritized = []
  if (activeFlight?.boardingGate?.gateNumber) {
    prioritized.push({
      gateNumber: activeFlight.boardingGate.gateNumber,
      flightNumber: activeFlight.flightNumber,
      status: activeFlight.flightStatus,
      flightId: activeFlight.flightId,
      isMine: true,
    })
    seen.add(activeFlight.boardingGate.gateNumber)
  }
  for (const f of allFlights) {
    const g = f.boardingGate
    if (g && !seen.has(g) && prioritized.length < 6) {
      seen.add(g)
      prioritized.push({
        gateNumber: g,
        flightNumber: f.flightNumber,
        status: f.status,
        flightId: f.flightId,
        isMine: false,
      })
    }
  }
  prioritized.forEach((item, idx) => {
    const pos = coords[idx % coords.length]
    gates.push({
      id: `gate-${item.gateNumber}`,
      label: `Gate ${item.gateNumber}`,
      short: `GATE ${item.gateNumber}`,
      gateNumber: item.gateNumber,
      flightNumber: item.flightNumber,
      status: item.status,
      flightId: item.flightId,
      isMine: item.isMine,
      x: pos.x,
      y: pos.y,
      zoneId: 3,
      category: 'Gate',
    })
  })
  return gates
}

export default function AirportMapTab({ activeFlight, processState, allFlights }) {
  const gateNodes = useMemo(() => buildGateNodes(allFlights, activeFlight), [allFlights, activeFlight])
  const allTargets = useMemo(() => [...gateNodes, ...AIRPORT_POIS], [gateNodes])

  // Determine current passenger position & recommended next step from real DB processState
  const currentPos = useMemo(() => {
    if (!processState?.hasBooking) return AIRPORT_POIS[0] // Check-In Hall
    if (!processState?.checkedIn) return AIRPORT_POIS[0]
    if (!processState?.baggageDropped) return AIRPORT_POIS[1] // Self Bag Drop
    if (!processState?.securityCleared) return AIRPORT_POIS[2] // Fast-Track Security
    return { id: 'concourse', label: 'Concourse B', x: 175, y: 128 }
  }, [processState])

  const recommendedNext = useMemo(() => {
    if (!processState?.hasBooking) return gateNodes[0] || AIRPORT_POIS[0]
    if (!processState?.checkedIn) return AIRPORT_POIS[0]
    if (!processState?.baggageDropped) return AIRPORT_POIS[1]
    if (!processState?.securityCleared) return AIRPORT_POIS[2]
    return gateNodes.find((g) => g.isMine) || gateNodes[0] || AIRPORT_POIS[5]
  }, [processState, gateNodes])

  const [selectedId, setSelectedId] = useState(null)
  const target = useMemo(
    () => allTargets.find((t) => t.id === selectedId) || recommendedNext,
    [allTargets, selectedId, recommendedNext]
  )

  const [zoom, setZoom] = useState(1)
  const [routeResult, setRouteResult] = useState(null)
  const [stepIdx, setStepIdx] = useState(0)
  const [liveGuidance, setLiveGuidance] = useState(false)
  const [showAllTurns, setShowAllTurns] = useState(false)
  const [showStops, setShowStops] = useState(false)

  useEffect(() => {
    if (!target) return
    setStepIdx(0)
    api('/api/v1/passenger/navigation/route', {
      method: 'POST',
      body: JSON.stringify({
        currentLocation: { xCoord: currentPos.x, yCoord: currentPos.y, zoneId: target.zoneId || 1 },
        destinationType: target.category === 'Gate' ? 'gate' : 'amenity',
        targetGateId: Number(target.flightId || 1),
      }),
    })
      .then((res) => setRouteResult(res))
      .catch(() => setRouteResult(null))
  }, [target?.id, currentPos.x, currentPos.y])

  const turns = useMemo(() => {
    // Specific, step-by-step directions tailored to the current position and target step
    if (target.id === 'security') {
      return [
        {
          step: 1,
          zoneName: currentPos.label,
          instruction: `From ${currentPos.label}, walk 35m east along the main concourse past the Check-In counters.`,
        },
        {
          step: 2,
          zoneName: 'Security Approach · AeroPass Lane',
          instruction: 'Turn left at the green "AeroPass Biometric Fast-Track" overhead sign before the standard queue.',
        },
        {
          step: 3,
          zoneName: 'Fast-Track Biometric Security Gate',
          instruction: 'Step up to the E-Gate camera arch for Face ID verification and pass through security screening.',
        },
      ]
    }
    if (target.id === 'bagdrop') {
      return [
        {
          step: 1,
          zoneName: currentPos.label,
          instruction: 'Head 25m north from the Check-In Hall toward Row B Self-Service Baggage Drop.',
        },
        {
          step: 2,
          zoneName: 'Self Bag Drop B2',
          instruction: 'Scan your Digital Boarding Pass QR at kiosk B2, place your bag on the belt, and wait for X-Ray clearance.',
        },
      ]
    }
    if (target.id === 'checkin') {
      return [
        {
          step: 1,
          zoneName: 'Terminal Entrance',
          instruction: 'Enter Terminal 2 Departures and proceed straight 20m to Check-In Desks 1–6.',
        },
        {
          step: 2,
          zoneName: 'Check-In & E-Kiosk',
          instruction: 'Complete check-in at Desk 4 or the AeroPass Self-Service Kiosk.',
        },
      ]
    }
    if (target.category === 'Gate') {
      return [
        {
          step: 1,
          zoneName: currentPos.label,
          instruction: `Exit ${currentPos.label} and follow overhead signs for Concourse B Gates.`,
        },
        {
          step: 2,
          zoneName: 'Duty Free Galleria & Sky Cafe',
          instruction: 'Walk straight 120m through Duty Free Galleria, passing Sky Cafe on your right.',
        },
        {
          step: 3,
          zoneName: target.label,
          instruction: `Continue 60m ahead and arrive at ${target.label}${target.flightNumber ? ` for Flight ${target.flightNumber}` : ''}.`,
        },
      ]
    }
    const apiTurns = routeResult?.pathWaypoints || []
    if (apiTurns.length > 0) {
      return apiTurns.map((w, idx) => ({
        step: idx + 1,
        zoneName: w.zoneName,
        instruction:
          idx === apiTurns.length - 1
            ? `Arrive at ${target.label}`
            : w.instruction,
      }))
    }
    return [
      { step: 1, zoneName: currentPos.label, instruction: `Leave ${currentPos.label} and head toward the central concourse.` },
      { step: 2, zoneName: 'Central Concourse', instruction: `Follow terminal signage toward ${target.label}.` },
      { step: 3, zoneName: target.label, instruction: `Arrive at ${target.label}.` },
    ]
  }, [routeResult, target, currentPos])

  useEffect(() => {
    if (!liveGuidance) return
    const timer = setInterval(() => {
      setStepIdx((prev) => (prev + 1 < turns.length ? prev + 1 : 0))
    }, 3000)
    return () => clearInterval(timer)
  }, [liveGuidance, turns.length])

  // Build SVG polyline path from currentPos -> midpoints -> target
  const pathPoints = useMemo(() => {
    const pts = [[currentPos.x, currentPos.y]]
    if (currentPos.y > 140 && target.y < 140) {
      pts.push([145, currentPos.y])
      pts.push([155, 115])
      pts.push([235, 115])
    } else {
      pts.push([(currentPos.x + target.x) / 2, currentPos.y])
    }
    pts.push([target.x, target.y])
    return pts.map((p) => p.join(',')).join(' ')
  }, [currentPos, target])

  const currentTurn = turns[stepIdx] || turns[0]
  const walkMins = routeResult?.estimatedWalkingTimeMinutes || Math.max(2, Math.round(Math.hypot(target.x - currentPos.x, target.y - currentPos.y) / 45))
  const distMeters = routeResult?.totalDistanceMeters || Math.round(walkMins * 68)

  return (
    <div className="flex flex-col gap-3">
      {/* Interactive SVG Airport Terminal Map */}
      <div className="bg-white rounded-3xl overflow-hidden shadow-sm border border-[#e2e7ff] relative">
        <div className="relative w-full h-[250px] bg-[#f8faff] overflow-hidden">
          <svg
            viewBox="0 0 400 265"
            className="w-full h-full transition-transform duration-300"
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
          >
            {/* Terminal Building Outline */}
            <path
              d="M 20 160 L 115 160 L 145 55 L 380 55 L 380 245 L 20 245 Z"
              fill="#ffffff"
              stroke="#cbd5e1"
              strokeWidth="2.5"
            />
            <rect x="25" y="165" width="90" height="75" rx="8" fill="#f1f5f9" stroke="#e2e8f0" />
            <rect x="160" y="62" width="60" height="34" rx="6" fill="#fff7ed" stroke="#fed7aa" />
            <text x="190" y="82" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#9a3412">DUTY FREE</text>

            <rect x="260" y="62" width="58" height="34" rx="6" fill="#ecfdf5" stroke="#a7f3d0" />
            <text x="289" y="82" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#065f46">LOUNGE</text>

            {/* Animated Route Path */}
            <polyline
              points={pathPoints}
              fill="none"
              stroke="#007bb9"
              strokeWidth="4"
              strokeDasharray="6 4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Airport POIs */}
            {AIRPORT_POIS.map((p) => {
              const isSelected = target.id === p.id
              return (
                <g key={p.id} onClick={() => setSelectedId(p.id)} style={{ cursor: 'pointer' }}>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={isSelected ? 8 : 6}
                    fill={isSelected ? '#006194' : '#006c49'}
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                  <rect x={p.x - 24} y={p.y + 8} width="48" height="12" rx="4" fill={isSelected ? '#006194' : '#ffffff'} stroke="#cbd5e1" strokeWidth="0.8" />
                  <text
                    x={p.x}
                    y={p.y + 16.5}
                    textAnchor="middle"
                    fontSize="5.8"
                    fontWeight="700"
                    fill={isSelected ? '#ffffff' : '#131b2e'}
                  >
                    {p.short}
                  </text>
                </g>
              )
            })}

            {/* Real Boarding Gates */}
            {gateNodes.map((g) => {
              const isSelected = target.id === g.id
              return (
                <g key={g.id} onClick={() => setSelectedId(g.id)} style={{ cursor: 'pointer' }}>
                  <rect
                    x={g.x - 24}
                    y={g.y - 11}
                    width="48"
                    height="22"
                    rx="5"
                    fill={isSelected ? '#006194' : g.isMine ? '#006c49' : '#eaedff'}
                    stroke={isSelected || g.isMine ? '#071739' : '#94a3b8'}
                    strokeWidth="1.2"
                  />
                  <text
                    x={g.x}
                    y={g.y + 2}
                    textAnchor="middle"
                    fontSize="7"
                    fontWeight="800"
                    fill={isSelected || g.isMine ? '#ffffff' : '#131b2e'}
                  >
                    {g.short}
                  </text>
                </g>
              )
            })}

            {/* Live "YOU ARE HERE" Marker */}
            <g>
              <circle cx={currentPos.x} cy={currentPos.y} r="12" fill="#007bb9" fillOpacity="0.2" />
              <circle cx={currentPos.x} cy={currentPos.y} r="5.5" fill="#006194" stroke="#ffffff" strokeWidth="2" />
              <rect x={currentPos.x - 26} y={currentPos.y - 22} width="52" height="12" rx="5" fill="#071739" />
              <text x={currentPos.x} y={currentPos.y - 14} textAnchor="middle" fontSize="5.5" fontWeight="800" fill="#ffffff">
                YOU ARE HERE
              </text>
            </g>
          </svg>

          {/* Map Zoom Controls */}
          <div className="absolute right-2.5 top-2.5 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
              className="w-8 h-8 rounded-full bg-white shadow border border-[#e2e7ff] font-bold text-[#131b2e]"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.85, Number((z - 0.15).toFixed(2))))}
              className="w-8 h-8 rounded-full bg-white shadow border border-[#e2e7ff] font-bold text-[#131b2e]"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="w-8 h-8 rounded-full bg-[#e2e7ff] shadow text-[#006194] flex items-center justify-center"
              title="Reset zoom"
            >
              <span className="material-symbols-outlined text-[16px]">my_location</span>
            </button>
          </div>
        </div>

        <div className="px-4 py-2 bg-[#f8faff] border-t border-[#e2e7ff] flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 font-semibold text-[#006c49]">
            <span className="w-2 h-2 rounded-full bg-[#006c49]" />
            Next Step: {recommendedNext?.label}
          </span>
          <button type="button" onClick={() => { setZoom(1); setSelectedId(recommendedNext?.id) }} className="font-bold text-[#006194]">
            Center Path
          </button>
        </div>
      </div>

      {/* Quick Airport Destination Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {allTargets.slice(0, 8).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSelectedId(t.id)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
              target.id === t.id ? 'bg-[#006194] text-white' : 'bg-white text-[#3f4850] border border-[#e2e7ff]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Destination & Upcoming Step Card */}
      <div className="bg-white rounded-3xl p-4 shadow-sm border border-[#e2e7ff]">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <div className="text-[20px] font-bold leading-tight">{target.label}</div>
            <div className="text-[12px] text-[#3f4850] mt-0.5">
              From {currentPos.label} · <strong className="text-[#006c49]">{walkMins} min walk</strong> · {distMeters}m
            </div>
          </div>
          {target.flightNumber && (
            <span className="px-2.5 py-1 rounded-full bg-[#6ffbbe] text-[#002113] text-[10px] font-bold uppercase">
              {target.flightNumber} · {target.status || 'OPEN'}
            </span>
          )}
        </div>

        {/* Upcoming Step Box */}
        <div className="bg-[#f2f3ff] rounded-2xl p-3.5 mb-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#006194] mb-1">
            <span>UPCOMING STEP</span>
            <span className="bg-white px-2 py-0.5 rounded-full">{stepIdx + 1} / {turns.length}</span>
          </div>
          <div className="text-[14px] font-bold text-[#131b2e]">{currentTurn?.instruction}</div>
          <div className="flex items-center justify-between mt-3 pt-2 border-t border-[#dae2fd] text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              disabled={stepIdx === 0}
              className="text-[#3f4850] disabled:opacity-40"
            >
              ‹ Previous Step
            </button>
            <span className="text-[#707881] truncate max-w-[140px]">{currentTurn?.zoneName}</span>
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(turns.length - 1, i + 1))}
              disabled={stepIdx >= turns.length - 1}
              className="text-[#006194] disabled:opacity-40"
            >
              Next Step ›
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setLiveGuidance(!liveGuidance)}
          className={`w-full h-11 rounded-xl text-[14px] font-semibold flex items-center justify-center gap-2 shadow-sm ${
            liveGuidance ? 'bg-[#006c49] text-white' : 'bg-[#006194] text-white'
          }`}
        >
          <span className="material-symbols-outlined text-[18px]">navigation</span>
          <span>{liveGuidance ? 'Live Guidance Active (Tap to Pause)' : 'Start Live Step-by-Step Guidance'}</span>
        </button>

        <div className="grid grid-cols-2 gap-2 mt-2.5">
          <button
            type="button"
            onClick={() => { setShowAllTurns(!showAllTurns); setShowStops(false) }}
            className="h-9 rounded-xl bg-[#f2f3ff] text-[12px] font-semibold text-[#131b2e]"
          >
            All {turns.length} Turns
          </button>
          <button
            type="button"
            onClick={() => { setShowStops(!showStops); setShowAllTurns(false) }}
            className="h-9 rounded-xl bg-[#f2f3ff] text-[12px] font-semibold text-[#131b2e]"
          >
            Airport Places ({AIRPORT_POIS.length})
          </button>
        </div>

        {showAllTurns && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-col gap-2">
            {turns.map((t, i) => (
              <div key={i} className="flex items-start gap-2 text-[12px]">
                <span className="w-5 h-5 rounded-full bg-[#cce5ff] text-[#001d31] font-bold flex items-center justify-center flex-shrink-0">
                  {t.step}
                </span>
                <div>
                  <div className="font-semibold">{t.zoneName}</div>
                  <div className="text-[#3f4850]">{t.instruction}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {showStops && (
          <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2">
            {AIRPORT_POIS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => { setSelectedId(p.id); setShowStops(false) }}
                className="p-2.5 rounded-xl bg-[#f8faff] border border-[#e2e7ff] text-left text-[12px] hover:border-[#006194]"
              >
                <div className="font-bold text-[#131b2e]">{p.label}</div>
                <div className="text-[10px] text-[#3f4850]">{p.category} · Tap to route</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
