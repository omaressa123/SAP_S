# Smart Green Airport Ecosystem — Complete System Architecture

## 1. Architectural Principle
The passenger journey (**eKiosk Check-in → QR Pairing → Baggage Drop → Security Gate → Boarding Gate → Flight Departure/Arrival → Baggage Collection → Journey Completion**) is the central business process. All technical layers—Frontend, Mobile, Backend, PostgreSQL, AI Microservices, IoT, and Cisco Network—operate as one integrated system.

![System Architecture](diagrams/01_system_architecture.png)

## 2. Containerized Runtime Topology (`docker-compose.yml`)
Six Docker containers communicate over the `airport-network` bridge:

| Service | Container | Host Port | Role |
|---|---|---|---|
| `postgres` | `smart-airport-postgres` | `5432` | PostgreSQL 18 primary relational database (`postgres_data` volume) |
| `backend` | `smart-airport-backend` | `8000` | FastAPI v2.0.0 REST API, WebSocket hub, Multi-Agent Orchestrator |
| `face-reco` | `smart-airport-face-reco` | `8001` | OpenCV YuNet + SFace + FAISS biometric microservice |
| `btd` | `smart-airport-btd` | `8002` | YOLO11 ONNX baggage X-ray threat detection microservice |
| `unified-detection` | `smart-airport-unified-detection` | `8004` | YOLOv8n + MediaPipe Pose + RandomForest fall/scene microservice |
| `frontend` | `smart-airport-frontend` | `80` | Nginx 1.27 serving React 18 Vite build + Expo Web (`/terminals/mobile/app/`) |

## 3. Backend Architecture (`backend/app/`)
![Backend Architecture](diagrams/03_backend_architecture.png)
- **Pattern:** Modular Layered Architecture (`controllers/` → `services/` & `agents/` → `repositories/` & `models/` → PostgreSQL).
- **Middleware & Security:** `CORSMiddleware`, `X-API-KEY` (`verify_api_key`), JWT Bearer + RBAC (`require_role`), and global `AirportException` / `Exception` handlers returning a unified `{success, data, error}` JSON envelope.
- **External Integrations:** Cloudinary HTTPS storage (`StorageService` for documents/faces with `/data/` fallback) and real-time `JourneyWebSocketManager` (`/api/v1/journey/ws/{journey_id}`).

## 4. Frontend Architecture (`frontend/src/` & `Passenger_App/`)
![Frontend Architecture](diagrams/04_frontend_architecture.png)
- **Module 1 — Passenger Terminals (`/terminals/*`):** `EGateKiosk`, `BaggageDrop`, `GateBoarding`, and `PassengerMobileApp` (embeds the live `Passenger_App` Expo Web bundle).
- **Module 2 — Staff Operations (`/staff/*`):** `Monitoring`, `BaggageAI`, `Baggage`, `Flights`, `Passengers`.
- **Module 3 — Executive Admin (`/admin/*`):** `Dashboard` (6 KPIs + Live Airport Feeds), `Reports` (Operational Analytics: `passengers`, `flights`, `baggage`, `operations`), `AIMonitor` (notifications-only), and `WorkflowMonitor` (visual Multi-Agent orchestration).

## 5. IoT & Simulated Cisco Network (External Infrastructure)
- **IoT (`IOT/`):** 11 ESP32 PlatformIO/Arduino modules simulated in Wokwi, communicating over MQTT (`airport/{module}/{deviceId}/{suffix}`).
- **Cisco Network (`network/airport.pkt`):** External Cisco Packet Tracer simulation topology (`111,530` bytes) modeling segmented VLANs and routing; not physically connected to the Docker `airport-network` bridge.
