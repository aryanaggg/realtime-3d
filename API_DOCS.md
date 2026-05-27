"""
API Documentation for Realtime 3D Motion Tracker
Complete REST and WebSocket API reference
"""

# This file documents all endpoints and their usage

API_DOCUMENTATION = """
================================================================================
REALTIME 3D MOTION TRACKER - API DOCUMENTATION
================================================================================

BASE URL (Development): http://localhost:5000
BASE URL (Production): https://yourdomain.com
WS URL: ws://localhost:8765

================================================================================
SESSION MANAGEMENT ENDPOINTS
================================================================================

1. CREATE SESSION
   POST /api/session/create
   
   Description: Create a new tracking session
   
   Request Body: {} (empty)
   
   Response (201):
   {
       "success": true,
       "session_id": "20260524_143022"
   }
   
   Error Response (500):
   {
       "success": false,
       "error": "Error message"
   }


2. GET SESSION STATUS
   GET /api/session/{session_id}/status
   
   Description: Get current session status and statistics
   
   URL Parameters:
   - session_id (string, required): Session identifier
   
   Response (200):
   {
       "success": true,
       "session_id": "20260524_143022",
       "status": "tracking|idle|stopped",
       "readings_count": 150,
       "is_calibrated": true,
       "position": [0.123, 0.456, 0.789],
       "created_at": "2026-05-24T14:30:22"
   }
   
   Error Response (404):
   {
       "success": false,
       "error": "Session not found"
   }


3. RESET SESSION
   POST /api/session/{session_id}/reset
   
   Description: Clear all data from session and prepare for new tracking
   
   URL Parameters:
   - session_id (string, required): Session identifier
   
   Response (200):
   {
       "success": true
   }
   
   Error Response (404):
   {
       "success": false,
       "error": "Session not found"
   }


4. LIST ALL SESSIONS
   GET /api/sessions
   
   Description: Get list of all active sessions
   
   Response (200):
   {
       "success": true,
       "sessions": [
           {
               "id": "20260524_143022",
               "status": "tracking",
               "readings": 150,
               "created_at": "2026-05-24T14:30:22"
           },
           {
               "id": "20260524_142000",
               "status": "idle",
               "readings": 200,
               "created_at": "2026-05-24T14:20:00"
           }
       ]
   }


================================================================================
DATA RETRIEVAL ENDPOINTS
================================================================================

5. GET READINGS
   GET /api/session/{session_id}/readings
   
   Description: Retrieve sensor readings from a session
   
   URL Parameters:
   - session_id (string, required): Session identifier
   
   Query Parameters:
   - limit (integer, optional): Max readings to return (default: 100)
   
   Response (200):
   {
       "success": true,
       "count": 50,
       "readings": [
           {
               "timestamp": 1234567890.123,
               "acceleration": [0.1, 0.2, 9.91],
               "gyro": [1.5, 2.3, 0.8],
               "position": [0.001, 0.002, 0.003]
           },
           ...
       ]
   }
   
   Error Response (404):
   {
       "success": false,
       "error": "Session not found"
   }


================================================================================
EXPORT ENDPOINTS
================================================================================

6. EXPORT MODEL
   POST /api/session/{session_id}/export
   
   Description: Generate 3D model from collected sensor data
   
   URL Parameters:
   - session_id (string, required): Session identifier
   
   Request Body:
   {
       "format": "obj|ply|stl|json",
       "include_line": true,
       "include_spheres": false
   }
   
   Parameters:
   - format (string, required): Export format
     * "obj" - Wavefront OBJ (universal)
     * "ply" - Stanford PLY (point cloud friendly)
     * "stl" - Stereolithography (3D printing)
     * "json" - JSON (web compatible)
   
   - include_line (boolean, optional): Include path line (default: true)
   - include_spheres (boolean, optional): Include position markers (default: false)
   
   Response (200):
   {
       "success": true,
       "filepath": "/path/to/output/models/session_20260524_143022_202605241430.obj",
       "format": "obj",
       "vertex_count": 2850,
       "face_count": 5600
   }
   
   Error Response (400):
   {
       "success": false,
       "error": "No position data to export"
   }
   
   Error Response (404):
   {
       "success": false,
       "error": "Session not found"
   }


7. DOWNLOAD MODEL
   GET /api/session/{session_id}/download/{filename}
   
   Description: Download exported 3D model file
   
   URL Parameters:
   - session_id (string, required): Session identifier
   - filename (string, required): Model filename
   
   Response: File download (content-type based on extension)
   
   Error Response (404):
   {
       "success": false,
       "error": "File not found"
   }


================================================================================
WEBSOCKET CONNECTION
================================================================================

8. CONNECT WEBSOCKET
   URL: ws://localhost:8765/{session_id}
   
   Description: Establish real-time connection for streaming sensor data
   
   URL Parameters:
   - session_id (string, required): Session identifier
   
   SENDING DATA:
   ---
   
   Device Motion Data:
   {
       "timestamp": 1234567890.123,
       "accel": {
           "x": 0.1,
           "y": 0.2,
           "z": 9.81
       },
       "gyro": {
           "alpha": 1.5,
           "beta": 2.3,
           "gamma": 0.8
       }
   }
   
   Fields:
   - timestamp (float): Unix timestamp in seconds
   - accel (object): Acceleration in m/s²
     * x, y, z (number): Acceleration values
   - gyro (object): Angular velocity in degrees/second
     * alpha, beta, gamma (number): Rotation rates
   
   RECEIVING DATA:
   ---
   
   Calibration Status:
   {
       "status": "calibrating",
       "progress": 0.75
   }
   
   Progress value: 0.0 to 1.0 (when status is "calibrating")
   
   
   Tracking Confirmation:
   {
       "status": "ok",
       "position": [0.123, 0.456, 0.789],
       "calibrated": true
   }
   
   Fields:
   - status (string): "ok" = tracking, "calibrating" = calibrating
   - position (array): Current [x, y, z] position in meters
   - calibrated (boolean): Whether sensor is calibrated


================================================================================
ERROR CODES & RESPONSES
================================================================================

HTTP Status Codes:
- 200: Success
- 201: Created
- 400: Bad Request (invalid data)
- 404: Not Found
- 500: Server Error

Error Response Format:
{
    "success": false,
    "error": "Description of what went wrong"
}


Common Errors:
- "Session not found" - Session ID doesn't exist
- "No position data to export" - No motion data captured
- "Unsupported format" - Export format not supported
- "Permission denied" - Motion sensor access denied
- "Invalid JSON" - Malformed request body


================================================================================
DATA TYPES & FORMATS
================================================================================

Position: [x: float, y: float, z: float] (meters)

Acceleration: {x: float, y: float, z: float} (m/s²)

Angular Velocity: {alpha: float, beta: float, gamma: float} (degrees/second)

Timestamp: float (Unix timestamp in seconds)


================================================================================
USAGE EXAMPLES
================================================================================

EXAMPLE 1: Complete Workflow (cURL)
---

# 1. Create session
curl -X POST http://localhost:5000/api/session/create

# 2. Get session status
curl http://localhost:5000/api/session/{session_id}/status

# 3. Export model
curl -X POST http://localhost:5000/api/session/{session_id}/export \\
  -H "Content-Type: application/json" \\
  -d '{"format": "obj", "include_line": true}'

# 4. Download model
curl http://localhost:5000/api/session/{session_id}/download/filename.obj \\
  -o my_model.obj


EXAMPLE 2: WebSocket Connection (JavaScript)
---

// Connect
const ws = new WebSocket('ws://localhost:8765/session_id');

ws.onopen = () => {
    console.log('Connected');
};

ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    console.log('Position:', data.position);
};

// Send sensor data
window.addEventListener('devicemotion', (event) => {
    const data = {
        timestamp: Date.now() / 1000,
        accel: {
            x: event.acceleration.x,
            y: event.acceleration.y,
            z: event.acceleration.z
        },
        gyro: {
            alpha: event.rotationRate.alpha,
            beta: event.rotationRate.beta,
            gamma: event.rotationRate.gamma
        }
    };
    ws.send(JSON.stringify(data));
});


EXAMPLE 3: Python API Client
---

import requests
import json

BASE_URL = "http://localhost:5000"

# Create session
response = requests.post(f"{BASE_URL}/api/session/create")
session_data = response.json()
session_id = session_data['session_id']

# Get status
response = requests.get(f"{BASE_URL}/api/session/{session_id}/status")
print(response.json())

# Export model
response = requests.post(
    f"{BASE_URL}/api/session/{session_id}/export",
    json={"format": "obj", "include_line": True}
)
export_data = response.json()
print(f"Exported: {export_data['filepath']}")


================================================================================
RATE LIMITING & QUOTAS
================================================================================

Current Limits (can be modified in config):
- Sensor readings: 1000 per session (buffer size)
- Export points: 10000 maximum
- File size: Unlimited
- Sessions: Unlimited (limited by memory)


================================================================================
AUTHENTICATION & SECURITY
================================================================================

Current Version: No authentication required (suitable for local/trusted networks)

Production Recommendations:
- Implement JWT or OAuth2 authentication
- Add rate limiting per user
- Implement CORS restrictions
- Use HTTPS/WSS only
- Add API key verification


================================================================================
VERSION & CHANGELOG
================================================================================

API Version: 1.0
Last Updated: 2026-05-24

See DEVELOPMENT.md for extension guidelines
"""

if __name__ == '__main__':
    print(API_DOCUMENTATION)
