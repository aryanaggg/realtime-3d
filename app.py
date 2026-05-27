"""
Main Flask server for Realtime 3D Motion Tracking
Handles HTTP endpoints and WebSocket connections
"""

import asyncio
import json
import os
import shutil
import socket
import subprocess
import time
import urllib.request
from datetime import datetime
from pathlib import Path
from threading import Thread, Lock
from typing import Optional, Dict, Any

from flask import Flask, render_template, request, jsonify, send_file
from flask_cors import CORS
from flask_sock import Sock
import numpy as np

from config import config
from logger import setup_logger
from sensor_handler import MotionTracker
from geometry import GeometryGenerator, FileExporter

logger = setup_logger(__name__)

# Global state
tracker = MotionTracker()
exporter = FileExporter()
tracker_lock = Lock()

# Flask app
app = Flask(__name__)
CORS(app)
sock = Sock(app)

# Store sessions
sessions: Dict[str, Dict[str, Any]] = {}
ngrok_process: Optional[subprocess.Popen] = None
ngrok_public_url: Optional[str] = None


class SessionManager:
    """Manage tracking sessions"""
    
    @staticmethod
    def create_session() -> str:
        """Create new session, return session ID"""
        created_at = datetime.now()
        session_id = created_at.strftime("%Y%m%d_%H%M%S_%f")
        sessions[session_id] = {
            "created_at": created_at,
            "readings_count": 0,
            "status": "idle",
            "tracker": MotionTracker(),
            "sockets": set(),
            "devices": {}
        }
        logger.info(f"Created session: {session_id}")
        return session_id
    
    @staticmethod
    def get_session(session_id: str) -> Optional[Dict]:
        """Get session by ID"""
        return sessions.get(session_id)
    
    @staticmethod
    def list_sessions() -> list:
        """List all sessions"""
        return list(sessions.keys())
    
    @staticmethod
    def delete_session(session_id: str) -> bool:
        """Delete session"""
        if session_id in sessions:
            del sessions[session_id]
            logger.info(f"Deleted session: {session_id}")
            return True
        return False


# ============================================================================
# HTTP ENDPOINTS
# ============================================================================

def _read_ngrok_public_url() -> Optional[str]:
    """Read the active HTTPS tunnel URL from ngrok's local API."""
    try:
        with urllib.request.urlopen("http://127.0.0.1:4040/api/tunnels", timeout=1) as response:
            data = json.loads(response.read().decode("utf-8"))
    except Exception:
        return None

    for tunnel in data.get("tunnels", []):
        public_url = tunnel.get("public_url", "")
        if public_url.startswith("https://"):
            return public_url.rstrip("/")
    return None


def get_ngrok_public_url() -> Optional[str]:
    """Start ngrok if available and return its HTTPS public URL."""
    global ngrok_process, ngrok_public_url

    if os.getenv("DISABLE_NGROK", "").lower() in {"1", "true", "yes"}:
        return None

    configured_url = os.getenv("PUBLIC_URL") or os.getenv("NGROK_URL")
    if configured_url:
        return configured_url.rstrip("/")

    existing_url = _read_ngrok_public_url()
    if existing_url:
        ngrok_public_url = existing_url
        return existing_url

    def find_ngrok_executable() -> Optional[str]:
        configured_path = os.getenv("NGROK_PATH")
        if configured_path and Path(configured_path).exists():
            return configured_path

        path_candidate = shutil.which("ngrok")
        if path_candidate:
            return path_candidate

        home = Path.home()
        local_app_data = Path(os.getenv("LOCALAPPDATA", home / "AppData" / "Local"))
        candidates = [
            local_app_data / "Microsoft" / "WinGet" / "Links" / "ngrok.exe",
            local_app_data / "ngrok" / "ngrok.exe",
            home / "scoop" / "shims" / "ngrok.exe",
            Path("C:/ProgramData/chocolatey/bin/ngrok.exe"),
            Path("C:/Program Files/ngrok/ngrok.exe"),
        ]

        for candidate in candidates:
            if candidate.exists():
                return str(candidate)
        return None

    ngrok_path = find_ngrok_executable()
    if not ngrok_path:
        logger.info("ngrok executable not found; QR pairing will use LAN URL")
        return None

    if ngrok_process and ngrok_process.poll() is None:
        return ngrok_public_url

    try:
        ngrok_process = subprocess.Popen(
            [ngrok_path, "http", str(config.server.PORT)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        )
    except Exception as e:
        logger.warning(f"Unable to start ngrok: {e}")
        return None

    for _ in range(20):
        time.sleep(0.25)
        public_url = _read_ngrok_public_url()
        if public_url:
            ngrok_public_url = public_url
            logger.info(f"ngrok tunnel ready: {public_url}")
            return public_url

    logger.warning("ngrok started, but no HTTPS tunnel URL was available")
    return None

@app.route('/', methods=['GET'])
def index():
    """Serve main HTML page"""
    return render_template('index.html')


@app.route('/api/session/create', methods=['POST'])
def create_session():
    """Create new tracking session"""
    try:
        session_id = SessionManager.create_session()
        return jsonify({
            "success": True,
            "session_id": session_id
        }), 201
    except Exception as e:
        logger.error(f"Error creating session: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route('/api/network-info', methods=['GET'])
def network_info():
    """Return the server's best LAN IP for QR pairing (prefers WiFi/Ethernet over link-local)."""
    import ipaddress

    def get_best_lan_ip():
        candidates = []
        blocked_ips = set()

        override_ip = (
            os.getenv("PUBLIC_HOST")
            or os.getenv("LAN_IP")
            or os.getenv("REALTIME_3D_HOST")
        )
        if override_ip:
            try:
                addr = ipaddress.IPv4Address(override_ip)
                if not addr.is_loopback and not addr.is_link_local:
                    logger.info(f"Using configured QR pairing host: {override_ip}")
                    return override_ip
            except ValueError:
                logger.warning(f"Ignoring invalid QR pairing host override: {override_ip}")

        def is_virtual_interface(interface):
            iface = interface.lower()
            return any(term in iface for term in (
                "vethernet", "virtual", "vmware", "virtualbox", "hyper-v",
                "wsl", "docker", "loopback", "bluetooth", "tailscale", "zerotier"
            ))

        def add_candidate(ip, source="", interface=""):
            try:
                addr = ipaddress.IPv4Address(ip)
            except ValueError:
                return

            if addr.is_loopback or addr.is_link_local or not addr.is_private:
                return
            if ip in blocked_ips:
                return

            iface = interface.lower()
            score = 0
            if any(term in iface for term in ("wi-fi", "wifi", "wireless", "wlan")):
                score += 50
            if "ethernet" in iface:
                score += 30
            if ip.startswith("192.168."):
                score += 20
            elif ip.startswith("10."):
                score += 10
            elif ip.startswith("172."):
                score += 5
            if is_virtual_interface(interface):
                blocked_ips.add(ip)
                candidates[:] = [candidate for candidate in candidates if candidate[1] != ip]
                return
            if source == "default-route":
                score += 15

            candidates.append((score, ip, source, interface))

        def add_ipconfig_candidates():
            try:
                output = subprocess.check_output(
                    ["ipconfig"],
                    text=True,
                    encoding="utf-8",
                    errors="ignore",
                    timeout=3
                )
            except Exception:
                return

            current_interface = ""
            for raw_line in output.splitlines():
                line = raw_line.strip()
                if not line:
                    continue
                if line.endswith(":") and "adapter" in line.lower():
                    current_interface = line[:-1]
                    continue
                if "IPv4 Address" in line or "IPv4-adresse" in line:
                    ip = line.rsplit(":", 1)[-1].strip().split("(")[0].strip()
                    add_candidate(ip, "ipconfig", current_interface)

        add_ipconfig_candidates()

        try:
            # Enumerate all interfaces via socket
            hostname = socket.gethostname()
            infos = socket.getaddrinfo(hostname, None, socket.AF_INET)
            for info in infos:
                add_candidate(info[4][0], "hostname")
        except Exception:
            pass

        # Also try the UDP trick as a fallback
        s = None
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(('8.8.8.8', 80))
            udp_ip = s.getsockname()[0]
            add_candidate(udp_ip, "default-route")
        except Exception:
            pass
        finally:
            if s:
                s.close()

        if not candidates:
            return '127.0.0.1'

        candidates.sort(reverse=True, key=lambda item: item[0])
        logger.info(f"Network candidates for QR pairing: {candidates}")
        return candidates[0][1]

    lan_ip = get_best_lan_ip()
    port = config.server.PORT if hasattr(config, 'server') and hasattr(config.server, 'PORT') else 5000
    return jsonify({
        'lan_ip': lan_ip,
        'port': port,
        'base_url': f'http://{lan_ip}:{port}'
    })


@app.route('/api/public-url', methods=['GET'])
def public_url():
    """Return the best URL for phone pairing, preferring HTTPS ngrok when available."""
    port = config.server.PORT if hasattr(config, 'server') and hasattr(config.server, 'PORT') else 5000
    public_base_url = get_ngrok_public_url()

    if public_base_url:
        return jsonify({
            "success": True,
            "source": "ngrok",
            "base_url": public_base_url,
            "https": public_base_url.startswith("https://")
        })

    # Reuse the LAN endpoint logic as the fallback.
    lan_response = network_info().get_json()
    return jsonify({
        "success": True,
        "source": "lan",
        "base_url": lan_response.get("base_url", f"http://127.0.0.1:{port}"),
        "https": False
    })


@app.route('/api/session/<session_id>/status', methods=['GET'])
def get_session_status(session_id: str):
    """Get session status"""
    try:
        session = SessionManager.get_session(session_id)
        if not session:
            return jsonify({"success": False, "error": "Session not found"}), 404
        
        tracker_obj = session["tracker"]
        return jsonify({
            "success": True,
            "session_id": session_id,
            "status": session["status"],
            "readings_count": len(tracker_obj.get_readings()),
            "is_calibrated": tracker_obj.calibrator.is_calibrated,
            "position": tracker_obj.position.tolist(),
            "created_at": session["created_at"].isoformat()
        }), 200
    except Exception as e:
        logger.error(f"Error getting session status: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route('/api/session/<session_id>/reset', methods=['POST'])
def reset_session(session_id: str):
    """Reset session tracker"""
    try:
        session = SessionManager.get_session(session_id)
        if not session:
            return jsonify({"success": False, "error": "Session not found"}), 404
        
        session["tracker"].reset()
        session["status"] = "idle"
        return jsonify({"success": True}), 200
    except Exception as e:
        logger.error(f"Error resetting session: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route('/api/session/<session_id>/export', methods=['POST'])
def export_session(session_id: str):
    """Export session data as 3D model"""
    try:
        session = SessionManager.get_session(session_id)
        if not session:
            return jsonify({"success": False, "error": "Session not found"}), 404
        
        tracker_obj = session["tracker"]
        positions = tracker_obj.get_positions()
        
        if not positions:
            return jsonify({"success": False, "error": "No position data to export"}), 400
        
        # Get export format (guard against missing/non-JSON body)
        req_json = request.json or {}
        export_format = req_json.get("format", "obj").lower()
        include_line = req_json.get("include_line", True)
        include_spheres = req_json.get("include_spheres", False)
        
        # Generate geometry
        vertices_all = []
        faces_all = []
        
        if include_line:
            v, f = GeometryGenerator.create_path_line(positions)
            offset = len(vertices_all)
            vertices_all.extend(v)
            faces_all.extend([(ft[0] + offset, ft[1] + offset, ft[2] + offset) for ft in f])
        
        if include_spheres:
            v, f = GeometryGenerator.create_spheres(positions)
            offset = len(vertices_all)
            vertices_all.extend(v)
            faces_all.extend([(ft[0] + offset, ft[1] + offset, ft[2] + offset) for ft in f])
        
        if not vertices_all:
            return jsonify({"success": False, "error": "No geometry to export"}), 400
        
        vertices_all = np.array(vertices_all)
        
        # Export to file
        if export_format == "obj":
            filepath = exporter.export_obj(vertices_all, faces_all, f"session_{session_id}")
        elif export_format == "ply":
            filepath = exporter.export_ply(vertices_all, faces_all, f"session_{session_id}")
        elif export_format == "stl":
            filepath = exporter.export_stl(vertices_all, faces_all, f"session_{session_id}")
        elif export_format == "json":
            filepath = exporter.export_json(vertices_all, faces_all, f"session_{session_id}")
        else:
            return jsonify({"success": False, "error": f"Unsupported format: {export_format}"}), 400
        
        return jsonify({
            "success": True,
            "filepath": filepath,
            "format": export_format,
            "vertex_count": len(vertices_all),
            "face_count": len(faces_all)
        }), 200
    
    except Exception as e:
        logger.error(f"Error exporting session: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route('/api/session/<session_id>/download/<filename>', methods=['GET'])
def download_model(session_id: str, filename: str):
    """Download exported model"""
    try:
        filepath = config.export.OUTPUT_DIR / "models" / Path(filename).name
        if not filepath.exists():
            return jsonify({"success": False, "error": "File not found"}), 404
        
        return send_file(str(filepath), as_attachment=True)
    
    except Exception as e:
        logger.error(f"Error downloading model: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route('/api/session/<session_id>/readings', methods=['GET'])
def get_readings(session_id: str):
    """Get all readings from session"""
    try:
        session = SessionManager.get_session(session_id)
        if not session:
            return jsonify({"success": False, "error": "Session not found"}), 404
        
        limit = request.args.get("limit", 100, type=int)
        readings = session["tracker"].get_readings()[-limit:]
        
        return jsonify({
            "success": True,
            "count": len(readings),
            "readings": [r.to_dict() for r in readings]
        }), 200
    
    except Exception as e:
        logger.error(f"Error getting readings: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@app.route('/api/sessions', methods=['GET'])
def list_sessions():
    """List all active sessions"""
    try:
        session_ids = SessionManager.list_sessions()
        session_data = []
        
        for sid in session_ids:
            s = SessionManager.get_session(sid)
            session_data.append({
                "id": sid,
                "status": s["status"],
                "readings": len(s["tracker"].get_readings()),
                "created_at": s["created_at"].isoformat()
            })
        
        return jsonify({
            "success": True,
            "sessions": session_data
        }), 200
    
    except Exception as e:
        logger.error(f"Error listing sessions: {e}")
        return jsonify({"success": False, "error": str(e)}), 500





# ============================================================================
# WebSocket HANDLER (Flask-Sock)
# ============================================================================

@sock.route('/ws/<session_id>')
def websocket_handler(ws, session_id):
    """WebSocket handler for real-time streaming"""
    session = SessionManager.get_session(session_id)
    if not session:
        logger.warning(f"WebSocket: Session not found: {session_id}")
        return

    # Register connection
    if "sockets" not in session:
        session["sockets"] = set()
    if "devices" not in session:
        session["devices"] = {}

    session["sockets"].add(ws)
    device_name = "Unknown"

    logger.info(f"WebSocket connected - Session: {session_id} (Total: {len(session['sockets'])})")

    def broadcast_device_list():
        """Broadcast current device list to all clients in this session."""
        device_list = [
            {"name": name, "connected": True}
            for name in session["devices"].values()
        ]
        payload = json.dumps({"type": "device_list", "devices": device_list})
        dead = set()
        for client in list(session["sockets"]):
            try:
                client.send(payload)
            except Exception:
                dead.add(client)
        session["sockets"] -= dead

    def broadcast(payload):
        """Broadcast sensor payload to all connected sockets."""
        dead = set()
        for client in list(session["sockets"]):
            try:
                client.send(payload)
            except Exception:
                dead.add(client)
        session["sockets"] -= dead

    try:
        import time
        while True:
            message = ws.receive()
            if not message:
                break
            try:
                data = json.loads(message)

                # Keepalive ping
                if data.get("type") == "ping":
                    ws.send(json.dumps({"type": "pong"}))
                    continue

                # Device registration
                if data.get("type") == "register":
                    device_name = data.get("device", "Unknown")
                    session["devices"][id(ws)] = device_name
                    logger.info(f"Device registered: {device_name} (session {session_id})")
                    broadcast_device_list()
                    continue

                # Control / sync messages
                if data.get("type") and (data.get("type").startswith("control_") or data.get("type") == "point_committed"):
                    broadcast(message)
                    continue

                # Sensor data
                accel = data.get("accel", {})
                accel_includes_gravity = bool(data.get("accel_includes_gravity", False))
                gyro  = data.get("gyro", {})
                orientation = data.get("orientation", {})
                timestamp = data.get("timestamp", time.time())

                tracker_obj = session["tracker"]

                reading = None
                if accel or gyro or orientation:
                    reading = tracker_obj.add_reading(
                        timestamp,
                        accel,
                        gyro,
                        orientation,
                        accel_includes_gravity=accel_includes_gravity
                    )

                if tracker_obj.is_tracking and session["status"] != "tracking":
                    session["status"] = "tracking"
                    logger.info(f"Session {session_id} started tracking")

                # Build broadcast payload
                if reading:
                    payload = json.dumps({
                        "status": "ok",
                        "device": device_name,
                        "timestamp": reading.timestamp,
                        "position": reading.position.tolist(),
                        "orientation": reading.orientation.tolist(),
                        "accel": {
                            "x": reading.acceleration[0],
                            "y": reading.acceleration[1],
                            "z": reading.acceleration[2]
                        },
                        "calibrated": tracker_obj.calibrator.is_calibrated
                    })
                elif tracker_obj.calibrator.is_calibrated:
                    payload = json.dumps({
                        "status": "ok",
                        "device": device_name,
                        "timestamp": timestamp,
                        "position": tracker_obj.position.tolist(),
                        "orientation": tracker_obj.orientation.tolist(),
                        "calibrated": True
                    })
                else:
                    payload = json.dumps({
                        "status": "calibrating",
                        "progress": len(tracker_obj.calibrator.accel_samples) / config.sensor.CALIBRATION_SAMPLES
                    })

                broadcast(payload)

            except json.JSONDecodeError:
                logger.warning("Invalid JSON received")
            except Exception as e:
                logger.error(f"Error processing WebSocket message: {e}")
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
    finally:
        if session:
            session.get("sockets", set()).discard(ws)
            session.get("devices", {}).pop(id(ws), None)
            broadcast_device_list()
        logger.info(f"WebSocket disconnected: {device_name} (session {session_id})")


# ============================================================================
# MAIN
# ============================================================================

if __name__ == '__main__':
    logger.info(f"Starting Flask server on {config.server.HOST}:{config.server.PORT}")
    
    app.run(
        host=config.server.HOST,
        port=config.server.PORT,
        debug=config.server.DEBUG,
        threaded=True  # Required for flask-sock WebSocket + HTTP concurrency
    )
