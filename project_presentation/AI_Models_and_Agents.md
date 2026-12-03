# AI Models & Multi-Agent System Documentation

## 1. Individual AI/ML Models (`AI/`)

| Model | Category | Input | Output | Source Location | Optimization Status (`AI/AI_optimized/`) |
|---|---|---|---|---|---|
| **BTD (`best.onnx`)** | Trained YOLO11 Object Detector | 640×640 RGB X-Ray image | Bounding boxes + scores for 12 threat classes (`baton, bullet, gun, hammer, handcuffs, knife, lighter, pliers, powerbank, scissors, sprayer, wrench`) | `AI/BTD/inference_server.py` | FP16 ONNX: 36.2 MB → 18.15 MB (-49.9%); INT8 rejected on CPU |
| **Face Recognition** | Pretrained CNNs (YuNet + SFace) + FAISS `IndexFlatIP` | Image bytes / Base64 | Face bbox, 512-D embedding, `verified`, `cosine_similarity` | `AI/face_reco/`, `backend/app/services/biometric_service.py` | YuNet FP16: 227 KB → 126 KB; SFace kept FP32 (OpenCV NaryEltwise FP16 incompatibility) |
| **Baggage & Person Detector** | Pretrained YOLOv8n (COCO) | Video/image frame | Person, backpack, handbag, suitcase detections + tracking IDs | `AI/Baggage_And_Person_Detector/Detector.py` | FP16 ONNX: 12.23 MB → 6.15 MB (-49.7%), 81ms → 71ms |
| **Smoke & Fire Detection** | Trained YOLO Classifier (`smoke_fire_v1/weights/best.pt`) | Camera frame | 4 classes: `fire`, `fog`, `normal`, `smoke` | `AI/smoke_fire_detection/` | FP16 ONNX: 19.4 MB → 9.71 MB (-49.9%), 9.56ms |
| **Fall Detection** | Hybrid MediaPipe Pose Landmarker Lite + Scikit-Learn RandomForest | Video frame → 33 landmarks → 12 geometric features | Fall vs. Normal classification with temporal confirmation | `AI/fulldetection/src/Realtime_infer.py`, `AI/unified_detection/` | Joblib gzip-9: 960 KB → 169.2 KB (-82.4%), 0% accuracy loss |

*(Traditional algorithms: Tesseract OCR + regex MRZ parsing in `passport_ocr_service.py`; rule-based thresholds in `IOT/`.)*

## 2. From AI Model to Intelligent AI Agent
![From AI Model to Agent](diagrams/05_ai_model_to_agent.png)

1. **Raw Model:** Runs inference in isolation (`:8001`, `:8002`, `:8004`, or local ONNX).
2. **Typed Adapter (`app/agents/adapters/`):** `FaceVerificationAdapter`, `BaggageThreatAdapter`, `SafetyAdapter` handle HTTP timeouts, retries, and enforce the **No-False-SAFE** policy (`service_unavailable=True`).
3. **Agent Contract (`app/agents/base.py`):** `AgentInterface` defines `AgentCapability`, `validate_input()`, `handle_event()`, and `execute_with_guard()`.
4. **Orchestration (`registry.py`, `orchestrator.py`, `saga.py`, `hitl.py`):** `AgentRegistry` tracks live agents; `AgentOrchestrator` routes `AirportEvent`s; `SagaWorkflowEngine` coordinates multi-step workflows with compensating actions; `HitlManager` pauses high-risk decisions for human approval.
5. **Device-Bound Deployment (`orchestration_controller.py`):** `AgentDeployment` binds models to compatible `Equipment` devices; `AgentNotification` surfaces failures/recoveries in `/admin/ai-monitor`.

## 3. Registered Domain Agents & Stories
1. **`identity_agent`:** Receives `identity_verify` → validates passport & face via `FaceVerificationAdapter` (`:8001`) → outputs `verified` / `retry` / `review` → logs `FaceVerificationLog` & `DecisionAudit`.
2. **`baggage_agent`:** Receives `baggage_scan` → `BaggageThreatAdapter` (`:8002`) detects e.g. `knife` (0.93) → outputs `MANUAL_REVIEW`, holds `Bag` stationary, creates `DetectedItem`, `EmergencyEvent`, and `HitlReview`.
3. **`safety_agent`:** Receives `fall_detected` / `smoke_fire` from `:8004` → creates `EmergencyEvent` + `MonitoringAlert`.
4. **`flight_ops_agent`:** Monitors flight statuses and gate reassignments.
5. **`maintenance_agent`:** Ingests `/api/v1/maintenance/telemetry` → scores `Equipment` health & logs `EquipmentHealthCheck`.
6. **`notification_agent`:** Dispatches passenger/staff notifications to `Notification` table.
7. **`sustainability_agent`:** Optimizes solar/battery/HVAC setpoints against sustainability tables.
