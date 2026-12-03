# Technology Inventory (Verified Against Repository)

| Category | Technology / Library | Verified Role in Project |
|---|---|---|
| **Languages** | Python 3.12 / 3.14, JavaScript (ES2022), TypeScript, C++ (Arduino), SQL | Backend/AI, React Web, Expo Mobile, ESP32 Firmware, PostgreSQL Schema |
| **Backend** | FastAPI, Uvicorn, Pydantic v2, pydantic-settings, SQLAlchemy, psycopg[binary], PyJWT, bcrypt, httpx, paho-mqtt, pytest | Core REST API (`:8000`), WebSocket server, ORM, JWT/API-key auth, integration tests |
| **Frontend (Web)** | React 18.3, Vite 5.4, React Router v6, Lucide React, qrcode, Nginx 1.27 | 3-portal web UI (Terminals, Staff, Admin), SVG charts, static & proxy serving |
| **Mobile** | Expo ~57, React Native 0.86, React 19, `@react-navigation/bottom-tabs`, `expo-secure-store`, `@react-native-async-storage/async-storage` | Standalone & embedded (`/terminals/mobile/app/`) Passenger Journey companion |
| **Database** | PostgreSQL 18, `pgcrypto`, PL/pgSQL triggers | Primary relational store (`49+` tables) |
| **AI / ML** | Ultralytics (YOLO11, YOLOv8n), ONNX Runtime, OpenCV (`YuNet`, `SFace`), DeepFace, TensorFlow/tf-keras, FAISS (`faiss-cpu`), MediaPipe, Scikit-Learn, Joblib, Tesseract (`pytesseract`) | X-ray contraband detection, 1-to-N face recognition, pose/fall detection, smoke/fire classification, passport OCR |
| **Cloud Storage** | Cloudinary SDK (`cloudinary`) | HTTPS storage for scanned travel documents and face images |
| **IoT** | ESP32 (`espressif32`), PlatformIO, ArduinoJson, PubSubClient, ESP32Servo, Wokwi | 11 simulated/firmware airport hardware modules over MQTT |
| **Networking** | Cisco Packet Tracer (`network/airport.pkt`) | Simulated external airport network topology (VLANs, routing, QoS) |
| **Deployment** | Docker, Docker Compose | 6-container health-gated stack (`airport-network` bridge) |
