from typing import Optional, Dict, Any, List, Tuple
from sqlalchemy.orm import Session

from ..models.flights import Flight, Airline, Airport, Booking
from ..models.security import BoardingGate


def _flight_priority(flight: Flight) -> Tuple[int, int]:
    """Rank active boarding/scheduled flights ahead of departed/cancelled ones."""
    status = (flight.status or "").strip().lower()
    if status == "boarding":
        rank = 3
    elif status in ("open", "scheduled", "delayed"):
        rank = 2
    else:
        rank = 1
    return (rank, flight.flight_id or 0)


def format_flight_info(db: Session, flight: Optional[Flight]) -> Optional[Dict[str, Any]]:
    if not flight:
        return None
    airline = db.query(Airline).filter(Airline.airline_id == flight.airline_id).first() if flight.airline_id else None
    origin = db.query(Airport).filter(Airport.airport_id == flight.origin_airport_id).first() if flight.origin_airport_id else None
    dest = db.query(Airport).filter(Airport.airport_id == flight.destination_airport_id).first() if flight.destination_airport_id else None
    return {
        "flightId": flight.flight_id,
        "flightNumber": flight.flight_number,
        "airline": airline.name if airline else "Unknown",
        "airlineCode": airline.iata_code if airline else "",
        "originAirport": origin.iata_code if origin else "CAI",
        "originCity": origin.city if origin else "Cairo",
        "destinationAirport": dest.iata_code if dest else "DOH",
        "destinationCity": dest.city if dest else "Doha",
        "destinationLabel": f"{dest.city} ({dest.iata_code})" if dest else "Doha (DOH)",
        "status": flight.status or "SCHEDULED",
        "scheduledDeparture": flight.scheduled_departure.isoformat() + "Z" if flight.scheduled_departure else None,
        "boardingGateId": flight.boarding_gate_id,
    }


def get_gates_with_flights(db: Session) -> List[Dict[str, Any]]:
    """Return all boarding gates with their connected flight from PostgreSQL."""
    gates = db.query(BoardingGate).order_by(BoardingGate.gate_number.asc()).all()
    results = []
    for g in gates:
        gate_flights = db.query(Flight).filter(Flight.boarding_gate_id == g.boarding_gate_id).all()
        gate_flights.sort(key=_flight_priority, reverse=True)
        primary_flight = gate_flights[0] if gate_flights else None
        results.append({
            "boardingGateId": g.boarding_gate_id,
            "gateCode": g.gate_number,
            "gateLabel": f"Gate {g.gate_number}",
            "status": g.status or "open",
            "connectedFlight": format_flight_info(db, primary_flight),
            "allFlights": [format_flight_info(db, f) for f in gate_flights],
        })

    # Put active boarding/open gates (like B22, C14) first
    results.sort(
        key=lambda item: (
            1 if (item["connectedFlight"] and (item["connectedFlight"]["status"] or "").lower() == "boarding") else 0,
            1 if item["gateCode"] in ("B22", "C14") else 0,
            item["gateCode"],
        ),
        reverse=True,
    )
    return results


def resolve_gate_and_flight(
    db: Session,
    boarding_gate_id: Optional[int] = None,
    gate_code: Optional[str] = None,
    flight_number: Optional[str] = None,
) -> Tuple[Optional[BoardingGate], Optional[Flight]]:
    """
    Resolve the selected BoardingGate and its connected Flight.
    If boarding_gate_id or gate_code is provided, always resolve the gate first and
    bring its connected flight (unless flight_number is also at that gate).
    """
    gate: Optional[BoardingGate] = None
    if gate_code:
        cleaned = gate_code.strip().upper().replace("GATE ", "")
        gate = db.query(BoardingGate).filter(BoardingGate.gate_number.ilike(cleaned)).first()
    if not gate and boarding_gate_id:
        gate = db.query(BoardingGate).filter(BoardingGate.boarding_gate_id == boarding_gate_id).first()
        # Handle legacy frontend default boardingGateId=22 meaning Gate B22
        if not gate and boarding_gate_id == 22:
            gate = db.query(BoardingGate).filter(BoardingGate.gate_number == "B22").first()

    flight: Optional[Flight] = None
    if gate:
        gate_flights = db.query(Flight).filter(Flight.boarding_gate_id == gate.boarding_gate_id).all()
        if flight_number:
            for f in gate_flights:
                if f.flight_number and f.flight_number.upper() == flight_number.strip().upper():
                    flight = f
                    break
        if not flight and gate_flights:
            gate_flights.sort(key=_flight_priority, reverse=True)
            flight = gate_flights[0]

    if not flight and flight_number:
        flight = db.query(Flight).filter(Flight.flight_number.ilike(flight_number.strip())).first()
        if flight and not gate and flight.boarding_gate_id:
            gate = db.query(BoardingGate).filter(BoardingGate.boarding_gate_id == flight.boarding_gate_id).first()

    if not gate:
        gate = db.query(BoardingGate).filter(BoardingGate.gate_number == "B22").first() or db.query(BoardingGate).first()
    if not flight and gate:
        gate_flights = db.query(Flight).filter(Flight.boarding_gate_id == gate.boarding_gate_id).all()
        if gate_flights:
            gate_flights.sort(key=_flight_priority, reverse=True)
            flight = gate_flights[0]
    if not flight:
        flight = db.query(Flight).filter(Flight.flight_number == "QR-082").first() or db.query(Flight).first()

    return gate, flight


def check_passenger_gate_access(
    db: Session,
    passenger_id: int,
    gate: Optional[BoardingGate],
    gate_flight: Optional[Flight],
) -> Dict[str, Any]:
    """
    Decide whether passenger_id has access to enter the selected gate based on
    the gate's connected flight.
    """
    bookings = (
        db.query(Booking)
        .filter(Booking.passenger_id == passenger_id)
        .order_by(Booking.booking_id.desc())
        .all()
    )

    if not gate_flight:
        return {
            "allowed": False,
            "reason": "no_flight_at_gate",
            "booking": bookings[0] if bookings else None,
            "passengerFlight": None,
            "assignedGate": None,
        }

    # Check if passenger has a booking on the gate's connected flight
    for b in bookings:
        if b.flight_id == gate_flight.flight_id:
            return {
                "allowed": True,
                "reason": "matched_flight",
                "booking": b,
                "passengerFlight": gate_flight,
                "assignedGate": gate,
            }

    # Not booked on this gate's flight -> find their actual flight & gate
    latest_booking = bookings[0] if bookings else None
    p_flight = (
        db.query(Flight).filter(Flight.flight_id == latest_booking.flight_id).first()
        if latest_booking
        else None
    )
    assigned_gate = (
        db.query(BoardingGate).filter(BoardingGate.boarding_gate_id == p_flight.boarding_gate_id).first()
        if p_flight and p_flight.boarding_gate_id
        else None
    )
    return {
        "allowed": False,
        "reason": "wrong_gate" if p_flight else "no_booking",
        "booking": latest_booking,
        "passengerFlight": p_flight,
        "assignedGate": assigned_gate,
    }
