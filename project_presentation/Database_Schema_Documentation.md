# PostgreSQL Database Schema Documentation

![PostgreSQL Schema Architecture](diagrams/02_postgres_schema.png)

## 1. Overview & Rationale
- **Engine:** PostgreSQL 18 (`smart_airport` database), initialized via `database/schema.sql` and SQLAlchemy `Base.metadata.create_all()` (`backend/init_db.py`).
- **Why PostgreSQL:** ACID transactions for boarding, baggage chain-of-custody, and Saga compensations; strict foreign-key referential integrity across 49+ tables; PL/pgSQL `set_updated_at()` triggers; partial/composite indexes; and `pgcrypto` support.
- **Cleanup Applied:** Legacy orphan tables `iotcommandlog`, `iottelemetrylog`, and `disruptionproposal` were dropped from PostgreSQL.

## 2. Domain-by-Domain Table Inventory

### Domain 1: Identity, Biometrics & Passenger Devices (`models/identity.py`)
- `country` (`country_code` PK, `country_name`)
- `passenger` (`passenger_id` PK, `full_name`, `email` UNIQUE, `password_hash`, `nationality_country_code` FK, `biometric_consent`, `is_active`, trigger `trg_passenger_updated`)
- `traveldocument` (`document_id` PK, `passenger_id` FK, `document_type`, `document_number` UNIQUE, `issuing_country_code` FK, `expiry_date`, `mrz_hash`, `document_image_url`)
- `faceenrollment` (`enrollment_id` PK, `passenger_id` FK, `document_id` FK, `equipment_id` FK, `face_embedding_ref`, `embedding_model`, `status`)
- `faceverificationlog` (`verification_id` PK, `passenger_id` FK, `enrollment_id` FK, `equipment_id` FK, `checkpoint_type`, `cosine_similarity` DECIMAL(6,4), `match_threshold`, `verification_status`, `timestamp`)
- `passengerdevice` (`device_id` PK, `passenger_id` FK, `device_type`, `push_token`, `app_version`, `last_active`)

### Domain 2: Flights, Bookings & Passenger Journey (`models/flights.py`, `models/journey.py`)
- `airline` (`airline_id` PK, `name`, `iata_code` UNIQUE)
- `airport` (`airport_id` PK, `iata_code` UNIQUE, `city`, `country_code` FK)
- `flight` (`flight_id` PK, `flight_number`, `airline_id` FK, `origin_airport_id` FK, `destination_airport_id` FK, `scheduled_departure`, `actual_departure`, `boarding_gate_id` FK, `status`)
- `booking` (`booking_id` PK, `passenger_id` FK, `flight_id` FK, `booking_reference` UNIQUE, `seat_number`, `booking_class`, `booking_status`)
- `notification` (`notification_id` PK, `passenger_id` FK, `staff_id` FK, `channel`, `notification_type`, `content`, `sent_at`, `read_at`)
- `passengerjourney` (`journey_id` PK, `passenger_id` FK, `booking_id` FK, `flight_id` FK, `checkin_id` FK, `boarding_pass_code` UNIQUE, `current_stage`, `journey_status`, `paired_device_id` FK, `baggage_carousel`)
- `journeypairingtoken` (`token_id` PK, `token` UNIQUE, `journey_id` FK, `passenger_id` FK, `expires_at`, `used_at`, `paired_device_uuid`, `is_revoked`)
- `journeytouchpointevent` (`event_id` PK, `journey_id` FK, `passenger_id` FK, `stage`, `status`, `idempotency_key` UNIQUE, `location`, `details_json`, `occurred_at`)

### Domain 3: Check-in, Baggage & X-Ray Screening (`models/check_in.py`, `models/baggage_security_screening.py`)
- `checkinrecord` (`checkin_id` PK, `booking_id` FK, `passenger_id` FK, `equipment_id` FK, `checkin_time`, trigger `trg_checkin_updated`)
- `bag` (`bag_id` PK, `booking_id` FK, `passenger_id` FK, `checkin_id` FK, `rfid_tag` UNIQUE, `qr_code` UNIQUE, `weight_kg` DECIMAL(5,2), `current_status`, `current_location`, trigger `trg_bag_updated`)
- `bagcheckpointlog` (`checkpoint_log_id` PK, `bag_id` FK, `checkpoint_type`, `equipment_id` FK, `location`, `timestamp`)
- `baggageinspection` (`inspection_id` PK, `bag_id` FK, `result`, `scan_time`, `ai_model_version`)
- `detecteditem` (`item_id` PK, `inspection_id` FK, `item_type`, `confidence_score`)

### Domain 4: Gates, Security & CCTV (`models/security.py`, `models/admin_cameras.py`)
- `securitygate`, `securitygatelog`, `boardinggate`, `boardinglog`
- `useraccount`, `camera`, `monitoringalert`, `emergencyevent`, `auditlog`

### Domain 5: Multi-Agent Orchestration, Saga & HITL (`models/agents.py`, `models/saga.py`, `models/hitl.py`)
- `agentdefinition`, `agenttask`, `agenteexecution`, `airportevent`, `workflowexecution`, `decisionaudit`
- `sagainstance`, `sagastep`, `sagacompensation`, `hitlreview`
- `agentdeployment` (`deployment_id` PK, `agent_name`, `agent_type`, `model_id`, `device_id` FK `equipment`, `status`, `processing_status`, `health_url`)
- `agentnotification` (`notification_id` PK, `deployment_id` FK, `agent_name`, `model_name`, `device_id`, `severity`, `event_kind`, `description`, `is_read`, `status`)

### Domain 6: Staff RBAC, Wayfinding, Devices & Sustainability (`models/staff.py`, `wayfinding.py`, `devices.py`, `sustainability.py`)
- `department`, `staff`, `role`, `permission`, `rolepermission` (composite PK), `staffrole` (composite PK), `k9unit`
- `zone`, `mapnode`, `mapedge`
- `equipment` (`serial_number` UNIQUE, trigger `trg_equipment_updated`), `equipmenthealthcheck`
- `powersource`, `solarinstallation`, `energygenerationlog`, `energystorage`, `energyconsumptionlog`
