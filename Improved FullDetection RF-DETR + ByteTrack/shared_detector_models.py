"""
Shared Detector - RF-DETR + ByteTrack
--------------------------------------
Detects people + baggage and raises 2 alerts:
  - Overcrowding
  - Unattended baggage

Works on: a photo, a video file, a webcam, or an RTSP/CCTV stream.
No CSV files are written.

Install (Python 3.10+):
    pip install rfdetr supervision trackers opencv-python numpy

Choose the model with --model:
  rfdetr-n   Nano    (fastest)
  rfdetr-s   Small   (default, good balance)
  rfdetr-m   Medium
  rfdetr-l   Large   (most accurate, needs a GPU for smooth video)

Examples:
    python shared_detector_models.py --source 0
    python shared_detector_models.py --source video.mp4 --model rfdetr-m
    python shared_detector_models.py --source photo.jpg
    python shared_detector_models.py --source 0 --all      # show every object type

Quit: q / Esc, or close the window.
"""

import argparse
import os
import time
from dataclasses import dataclass
from datetime import datetime

import cv2
import numpy as np

# ----------------------------------------------------------------------------
# CONFIG
# ----------------------------------------------------------------------------
MODELS = {
    "rfdetr-n": "RFDETRNano",
    "rfdetr-s": "RFDETRSmall",
    "rfdetr-m": "RFDETRMedium",
    "rfdetr-l": "RFDETRLarge",
}

PERSON_NAMES = {"person"}
BAG_NAMES = {"backpack", "handbag", "suitcase"}

CONF_THRESHOLD = 0.4

# Overcrowding
MAX_PEOPLE = 15
CROWD_SECONDS = 3

# Unattended baggage
OWNER_RADIUS_FACTOR = 2.5
STATIONARY_PX = 25
UNATTENDED_SECONDS = 20

PRINT_COOLDOWN = 5      # seconds before the same alert is printed again


# ----------------------------------------------------------------------------
# DETECTION + TRACKING
# ----------------------------------------------------------------------------
@dataclass
class Detection:
    track_id: int
    name: str
    cat: str            # "person" | "bag" | "other"
    conf: float
    box: tuple

    @property
    def center(self):
        x1, y1, x2, y2 = self.box
        return ((x1 + x2) / 2, (y1 + y2) / 2)

    @property
    def width(self):
        return self.box[2] - self.box[0]


def categorize(name):
    n = name.lower()
    if n in PERSON_NAMES:
        return "person"
    if n in BAG_NAMES:
        return "bag"
    return "other"


class ByteTrackWrapper:
    """ByteTrack from the 'trackers' package, or from 'supervision' as fallback."""
    def __init__(self):
        try:
            from trackers import ByteTrackTracker
            self.impl, self.kind = ByteTrackTracker(), "trackers"
        except Exception:
            import supervision as sv
            self.impl, self.kind = sv.ByteTrack(), "supervision"

    def update(self, detections):
        if self.kind == "trackers":
            return self.impl.update(detections)
        return self.impl.update_with_detections(detections)


class SharedDetector:
    """RF-DETR detector + ByteTrack tracker. Runs once per frame."""
    def __init__(self, model_name, conf, show_all):
        import rfdetr
        try:
            from rfdetr.assets.coco_classes import COCO_CLASSES
        except ImportError:
            from rfdetr.util.coco_classes import COCO_CLASSES

        if model_name not in MODELS:
            raise SystemExit(f"Unknown model '{model_name}'. Choose: {', '.join(MODELS)}")
        self.classes = COCO_CLASSES
        self.model = getattr(rfdetr, MODELS[model_name])()
        self.conf = conf
        self.show_all = show_all
        self.tracker = ByteTrackWrapper()
        self.track_ok = True

    def detect(self, frame):
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)        # RF-DETR expects RGB
        det = self.model.predict(rgb, threshold=self.conf)

        # keep only people / baggage (or everything with --all) BEFORE tracking
        if len(det) > 0:
            keep = np.array([
                self.show_all or categorize(self.classes.get(int(c), "")) != "other"
                for c in det.class_id
            ], dtype=bool)
            det = det[keep]

        if self.track_ok:
            try:
                det = self.tracker.update(det)
            except Exception as e:
                print("Tracker failed, continuing without tracking:", e)
                self.track_ok = False

        out = []
        ids = getattr(det, "tracker_id", None)
        for i in range(len(det)):
            name = self.classes.get(int(det.class_id[i]), str(det.class_id[i]))
            tid = -1
            if ids is not None and ids[i] is not None and int(ids[i]) >= 0:
                tid = int(ids[i])
            out.append(Detection(
                track_id=tid,
                name=name,
                cat=categorize(name),
                conf=float(det.confidence[i]),
                box=tuple(map(float, det.xyxy[i])),
            ))
        return out


# ----------------------------------------------------------------------------
# RULES (each returns a list of alert messages)
# ----------------------------------------------------------------------------
class OvercrowdingRule:
    def __init__(self):
        self.since = None

    def update(self, dets, now):
        n = sum(d.cat == "person" for d in dets)
        if n > MAX_PEOPLE:
            self.since = self.since or now
            if now - self.since >= CROWD_SECONDS:
                return [f"OVERCROWDING: {n} people (limit {MAX_PEOPLE})"]
        else:
            self.since = None
        return []


@dataclass
class BagState:
    anchor: tuple
    still_since: float
    last_owner_seen: float


class UnattendedBaggageRule:
    def __init__(self):
        self.bags = {}

    def update(self, dets, now):
        people = [d for d in dets if d.cat == "person"]
        bags = [d for d in dets if d.cat == "bag" and d.track_id != -1]
        alerts, seen = [], set()

        for bag in bags:
            seen.add(bag.track_id)
            radius = max(bag.width * OWNER_RADIUS_FACTOR, 60)
            owner_near = any(
                np.hypot(p.center[0] - bag.center[0], p.center[1] - bag.center[1]) < radius
                for p in people
            )
            st = self.bags.get(bag.track_id)
            if st is None:
                st = self.bags[bag.track_id] = BagState(bag.center, now, now)

            if np.hypot(bag.center[0] - st.anchor[0], bag.center[1] - st.anchor[1]) > STATIONARY_PX:
                st.anchor, st.still_since = bag.center, now
            if owner_near:
                st.last_owner_seen = now

            alone_for = now - st.last_owner_seen
            if alone_for >= UNATTENDED_SECONDS and now - st.still_since >= UNATTENDED_SECONDS:
                alerts.append(
                    f"UNATTENDED {bag.name.upper()} (id {bag.track_id}) ~{int(alone_for)}s"
                )

        for tid in list(self.bags):
            if tid not in seen:
                del self.bags[tid]
        return alerts


# ----------------------------------------------------------------------------
# DRAWING + MAIN
# ----------------------------------------------------------------------------
COLORS = {"person": (0, 200, 0), "bag": (255, 160, 0), "other": (0, 200, 255)}


def draw(frame, dets, alerts):
    for d in dets:
        x1, y1, x2, y2 = map(int, d.box)
        color = COLORS[d.cat]
        cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
        tag = f"{d.name} #{d.track_id}" if d.track_id != -1 else d.name
        cv2.putText(frame, tag, (x1, max(y1 - 6, 12)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 1)
    for i, a in enumerate(alerts):
        cv2.putText(frame, a, (10, 25 + i * 24),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 0, 255), 2)
    return frame


def run_image(detector, img, path, no_display):
    """Detect people/bags in ONE photo, save <name>_result.jpg and show it."""
    dets = detector.detect(img)
    people = sum(d.cat == "person" for d in dets)
    bags = sum(d.cat == "bag" for d in dets)
    print(f"People: {people} | Bags: {bags}")
    out = draw(img, dets, [f"People: {people}  Bags: {bags}"])
    out_path = os.path.splitext(path)[0] + "_result.jpg"
    cv2.imwrite(out_path, out)
    print("Saved:", out_path)
    if not no_display:
        cv2.imshow("Shared Detector", out)
        print("Press any key or close the window to exit.")
        while True:
            if cv2.waitKey(100) != -1:
                break
            if cv2.getWindowProperty("Shared Detector", cv2.WND_PROP_VISIBLE) < 1:
                break
        cv2.destroyAllWindows()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default="0",
                    help="0 = webcam, photo/video file path, or RTSP url")
    ap.add_argument("--model", default="rfdetr-s", help="rfdetr-n | rfdetr-s | rfdetr-m | rfdetr-l")
    ap.add_argument("--conf", type=float, default=CONF_THRESHOLD)
    ap.add_argument("--all", action="store_true",
                    help="show every object type, not just people and baggage")
    ap.add_argument("--no-display", action="store_true")
    args = ap.parse_args()

    detector = SharedDetector(args.model, args.conf, args.all)
    rules = [OvercrowdingRule(), UnattendedBaggageRule()]

    # A photo instead of a video/webcam: detect once, save result, show it
    if os.path.isfile(args.source):
        img = cv2.imread(args.source)          # returns None for videos
        if img is not None:
            run_image(detector, img, args.source, args.no_display)
            return

    src = int(args.source) if args.source.isdigit() else args.source
    cap = cv2.VideoCapture(src)
    if not cap.isOpened():
        raise SystemExit(f"Cannot open source: {args.source}")

    last_printed = {}
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            now = time.time()

            dets = detector.detect(frame)
            alerts = [a for r in rules for a in r.update(dets, now)]

            for a in alerts:
                if now - last_printed.get(a, 0) >= PRINT_COOLDOWN:
                    last_printed[a] = now
                    print(datetime.now().strftime("%H:%M:%S"), a)

            if not args.no_display:
                cv2.imshow("Shared Detector", draw(frame, dets, alerts))
                key = cv2.waitKey(1) & 0xFF
                if key in (ord("q"), 27):
                    break
                if cv2.getWindowProperty("Shared Detector", cv2.WND_PROP_VISIBLE) < 1:
                    break
    finally:
        cap.release()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
