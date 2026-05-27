# Development Guide - Realtime 3D Motion Tracker

## Table of Contents
- [Development Setup](#development-setup)
- [Project Architecture](#project-architecture)
- [Code Structure](#code-structure)
- [Testing](#testing)
- [Extending Features](#extending-features)
- [Best Practices](#best-practices)
- [Debugging](#debugging)
- [Performance Optimization](#performance-optimization)

---

## Development Setup

### Environment Setup

1. **Clone repository:**
```bash
cd f:\code\projects\realtime-3d
git init
```

2. **Create virtual environment:**
```bash
python -m venv .venv
.\.venv\Scripts\Activate  # Windows
# or
source .venv/bin/activate  # Unix/Mac
```

3. **Install dependencies:**
```bash
pip install -r requirements.txt
pip install -r dev-requirements.txt  # For development tools
```

4. **Run setup validation:**
```bash
python setup.py
```

5. **Start development server:**
```bash
python app.py
# Server runs on http://localhost:5000
# WebSocket on ws://localhost:8765
```

### Development Tools

Create `dev-requirements.txt`:
```
pytest==7.4.0
pytest-cov==4.1.0
black==23.7.0
flake8==6.0.0
mypy==1.4.1
```

Install:
```bash
pip install -r dev-requirements.txt
```

---

## Project Architecture

### High-Level Overview

```
┌─────────────────────────────────────────────────────────────┐
│                   BROWSER/MOBILE CLIENT                      │
│  (HTML UI + JavaScript + DeviceMotion API)                  │
└────────────────────┬────────────────────────────────────────┘
                     │ HTTP / WebSocket
                     ▼
┌─────────────────────────────────────────────────────────────┐
│                    FLASK SERVER (app.py)                     │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  HTTP Endpoints                                      │   │
│  │  - Session management                              │   │
│  │  - Data retrieval                                  │   │
│  │  - Model export/download                          │   │
│  └──────────────────────────────────────────────────────┘   │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  WebSocket Server                                  │   │
│  │  - Real-time sensor streaming                     │   │
│  │  - Live updates                                   │   │
│  └──────────────────────────────────────────────────────┘   │
└────────────────────┬────────────────────────────────────────┘
                     │
        ┌────────────┼────────────┐
        ▼            ▼            ▼
   ┌─────────┐  ┌──────────┐  ┌─────────────┐
   │ Sensor  │  │ Geometry │  │ File Export │
   │ Handler │  │Generator │  │  (OBJ,PLY)  │
   └─────────┘  └──────────┘  └─────────────┘
        │
   ┌─────────────────┐
   │  Configuration  │
   │  & Logging      │
   └─────────────────┘
```

### Data Flow

1. **Capture Phase:**
   - Browser captures DeviceMotion events
   - Sends via WebSocket to server
   - Server receives raw sensor data

2. **Processing Phase:**
   - Calibration (if needed)
   - Noise filtering
   - Double integration (accel → velocity → position)

3. **Storage Phase:**
   - Readings stored in memory (circular buffer)
   - Session persisted until exported

4. **Export Phase:**
   - Position data converted to 3D geometry
   - Vertices and faces generated
   - Exported to requested format

---

## Code Structure

### Core Modules

#### `config.py` - Configuration Management
```python
# Usage
from config import config

# Access settings
print(config.server.PORT)
print(config.sensor.CALIBRATION_SAMPLES)
print(config.export.OUTPUT_DIR)
```

**Key Classes:**
- `ServerConfig`: Flask/WebSocket server settings
- `SensorConfig`: Sensor processing parameters
- `FileExportConfig`: Export options
- `UIConfig`: Frontend settings

---

#### `logger.py` - Logging System
```python
# Usage
from logger import setup_logger

logger = setup_logger(__name__)
logger.info("Information message")
logger.warning("Warning message")
logger.error("Error message")
```

Features:
- Console and file logging
- Structured format with timestamps
- Configurable log levels

---

#### `sensor_handler.py` - Sensor Processing

**Main Classes:**

1. **SensorCalibrator**
```python
calibrator = SensorCalibrator(samples_needed=100)

# During calibration
if calibrator.add_sample(accel, gyro):
    print("Calibration complete!")

# Apply calibration
cal_accel, cal_gyro = calibrator.calibrate_reading(accel, gyro)
```

2. **SensorFilter**
```python
filter = SensorFilter(window_size=5)

# Apply moving average + threshold
filtered_accel = filter.filter_acceleration(raw_accel)
filtered_gyro = filter.filter_gyro(raw_gyro)
```

3. **MotionTracker**
```python
tracker = MotionTracker()

# Add sensor reading
reading = tracker.add_reading(timestamp, accel_dict, gyro_dict)

# Get results
positions = tracker.get_positions()  # List of [x, y, z]
path_line = tracker.get_path_line()  # List of (x, y, z) tuples
```

---

#### `geometry.py` - 3D Geometry

**GeometryGenerator:**
```python
from geometry import GeometryGenerator

# Create path line (tube mesh)
vertices, faces = GeometryGenerator.create_path_line(positions, width=0.01)

# Create spheres at positions
vertices, faces = GeometryGenerator.create_spheres(positions, radius=0.02)

# Create point cloud
vertices, normals = GeometryGenerator.create_point_cloud(positions)
```

**FileExporter:**
```python
from geometry import FileExporter

exporter = FileExporter(output_dir="output/models")

# Export to various formats
obj_path = exporter.export_obj(vertices, faces, "my_model")
ply_path = exporter.export_ply(vertices, faces, "my_model")
stl_path = exporter.export_stl(vertices, faces, "my_model")
json_path = exporter.export_json(vertices, faces, "my_model")
```

---

#### `app.py` - Main Server

**Session Management:**
```python
# Create session
session_id = SessionManager.create_session()

# Get session
session = SessionManager.get_session(session_id)

# List all sessions
all_sessions = SessionManager.list_sessions()
```

**HTTP Endpoints:**
- `POST /api/session/create` - Create new session
- `GET /api/session/{id}/status` - Get session status
- `POST /api/session/{id}/export` - Export model
- `POST /api/session/{id}/reset` - Reset session

**WebSocket Handler:**
- Real-time sensor data streaming
- Calibration progress updates
- Position confirmation messages

---

## Testing

### Unit Testing

Create `test_sensor_handler.py`:
```python
import numpy as np
from sensor_handler import MotionTracker, SensorCalibrator

def test_calibration():
    calibrator = SensorCalibrator(samples_needed=10)
    
    for i in range(10):
        accel = np.array([0.1, 0.2, 9.81])
        gyro = np.array([0.0, 0.0, 0.0])
        calibrator.add_sample(accel, gyro)
    
    assert calibrator.is_calibrated == True

def test_motion_tracking():
    tracker = MotionTracker()
    
    # Simulate data
    for i in range(150):
        accel = {"x": 0.1, "y": 0.0, "z": 0.0}
        gyro = {"alpha": 0, "beta": 0, "gamma": 0}
        tracker.add_reading(i / 60.0, accel, gyro)
    
    positions = tracker.get_positions()
    assert len(positions) > 0
```

Run tests:
```bash
pytest test_sensor_handler.py -v
pytest --cov=. --cov-report=html  # Coverage report
```

### Integration Testing

```python
def test_export_workflow():
    from app import app
    import json
    
    client = app.test_client()
    
    # Create session
    response = client.post('/api/session/create')
    data = response.get_json()
    session_id = data['session_id']
    
    # Export (should fail - no data)
    response = client.post(
        f'/api/session/{session_id}/export',
        data=json.dumps({"format": "obj"}),
        content_type='application/json'
    )
    
    assert response.status_code == 400  # No data
```

### Manual Testing

```bash
# Test sensor handler
python -c "
from sensor_handler import MotionTracker
tracker = MotionTracker()
for i in range(150):
    tracker.add_reading(i/60, {'x': 0.1, 'y': 0, 'z': 0}, {'alpha': 0, 'beta': 0, 'gamma': 0})
print(f'Positions: {len(tracker.get_positions())}')
"

# Generate test data
python utils.py test

# Validate configuration
python utils.py validate

# Show statistics
python utils.py stats
```

---

## Extending Features

### Adding New Sensor Filter

**1. Extend `SensorFilter` in `sensor_handler.py`:**
```python
class SensorFilter:
    # ... existing code ...
    
    def filter_kalman(self, measurement, process_noise=0.01):
        """Kalman filter for smoother data"""
        # Implement Kalman filter algorithm
        pass
```

**2. Use in `MotionTracker`:**
```python
def add_reading(self, timestamp, accel_raw, gyro_raw):
    # ... existing code ...
    
    # Apply new filter
    accel_kalman = self.filter.filter_kalman(accel_filt)
```

### Adding New Export Format

**1. Add method to `FileExporter` in `geometry.py`:**
```python
def export_gltf(self, vertices, faces, name="model"):
    """Export to glTF format"""
    import json
    
    # Create glTF structure
    gltf_data = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{
            "primitives": [{
                "attributes": {"POSITION": 0},
                "indices": 1,
                "mode": 4  # Triangles
            }]
        }]
    }
    
    filepath = self._get_filepath(name, "gltf")
    with open(filepath, 'w') as f:
        json.dump(gltf_data, f)
    
    return str(filepath)
```

**2. Update app.py export handler:**
```python
elif export_format == "gltf":
    filepath = exporter.export_gltf(vertices, faces, f"session_{session_id}")
```

**3. Update UI (`static/js/app.js`):**
```javascript
// In exportFormat select
<option value="gltf">glTF (Three.js)</option>
```

### Adding New API Endpoint

**In `app.py`:**
```python
@app.route('/api/session/<session_id>/statistics', methods=['GET'])
def get_statistics(session_id: str):
    """Get detailed statistics about session"""
    try:
        session = SessionManager.get_session(session_id)
        if not session:
            return jsonify({"success": False, "error": "Not found"}), 404
        
        readings = session["tracker"].get_readings()
        
        # Calculate statistics
        positions = session["tracker"].get_positions()
        distances = [
            np.linalg.norm(positions[i+1] - positions[i]) 
            for i in range(len(positions)-1)
        ]
        
        return jsonify({
            "success": True,
            "total_distance": sum(distances),
            "max_distance_per_sample": max(distances) if distances else 0,
            "avg_velocity": np.mean(distances),
            "reading_count": len(readings)
        }), 200
    
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500
```

---

## Best Practices

### 1. Code Style

Follow PEP 8:
```bash
# Format code
black *.py

# Check style
flake8 --max-line-length=100 *.py

# Type checking
mypy app.py --ignore-missing-imports
```

Example:
```python
# Good
def process_sensor_data(readings: List[SensorReading]) -> np.ndarray:
    """Process list of sensor readings.
    
    Args:
        readings: List of sensor readings to process
        
    Returns:
        Processed position array
    """
    # Clear, concise implementation
    pass

# Bad
def process(r):
    # No type hints, no docstring
    pass
```

### 2. Error Handling

```python
# Good
try:
    result = tracker.add_reading(timestamp, accel, gyro)
except ValueError as e:
    logger.error(f"Invalid sensor data: {e}")
    return None
except Exception as e:
    logger.error(f"Unexpected error: {e}")
    raise

# Bad
try:
    result = tracker.add_reading(timestamp, accel, gyro)
except:  # Bare except
    pass
```

### 3. Logging

```python
# Good
logger.info("Session created", extra={"session_id": session_id})
logger.warning("High acceleration detected", extra={"accel": accel})

# Bad
print("Session created")  # No timestamp, no level
```

### 4. Configuration

```python
# Good - use config.py
from config import config
buffer_size = config.sensor.BUFFER_SIZE

# Bad - hardcoded values
buffer_size = 1000  # Magic number
```

### 5. Testing

```python
# Good - specific assertions
assert len(positions) == 100
assert positions[0][0] > 0  # X coordinate

# Bad - vague assertions
assert positions  # Too general
```

---

## Debugging

### Debug Mode

```bash
# Run with debug=True
export FLASK_ENV=development
export FLASK_DEBUG=1
python app.py

# Or modify app.py:
if __name__ == '__main__':
    app.run(debug=True)  # Will auto-reload on changes
```

### Logging

```python
from logger import setup_logger

logger = setup_logger(__name__)
logger.setLevel(logging.DEBUG)  # More verbose

# In code
logger.debug(f"Sensor reading: {reading}")
logger.debug(f"Position: {tracker.position}")
```

### Breakpoints (VSCode)

Create `.vscode/launch.json`:
```json
{
    "version": "0.2.0",
    "configurations": [
        {
            "name": "Python: Flask",
            "type": "python",
            "request": "launch",
            "module": "flask",
            "env": {
                "FLASK_APP": "app.py",
                "FLASK_ENV": "development"
            },
            "args": ["run"],
            "jinja": true
        }
    ]
}
```

### Browser DevTools

```javascript
// In browser console
console.log(globalState);  // Check global state
ws.send(JSON.stringify({...}));  // Send WebSocket message
```

---

## Performance Optimization

### 1. Reduce Memory Usage

```python
# In config.py
BUFFER_SIZE = 500  # Instead of 1000
CALIBRATION_SAMPLES = 50  # Instead of 100

# In sensor_handler.py
class SensorFilter:
    def __init__(self, window_size=3):  # Instead of 5
        pass
```

### 2. Optimize Export

```python
# Reduce geometry complexity
MAX_POINTS = 5000  # Limit points

# Use appropriate formats
# PLY: Good for point clouds
# OBJ: Good for meshes
# STL: Good for 3D printing
```

### 3. Caching

```python
# In app.py
from functools import lru_cache

@lru_cache(maxsize=32)
def expensive_operation(session_id):
    return SessionManager.get_session(session_id)
```

### 4. Profiling

```bash
# Profile app
pip install flask-profiler

# In app.py
from flask_profiler import Profiler
Profiler(app).init_app(app)
```

---

## Common Issues

### Issue: Sensor data not being received

**Debug:**
```javascript
// In browser console
console.log('WebSocket state:', ws.readyState);  // Should be 1 (open)
// Check browser console for errors
// Verify HTTPS/WSS if production
```

### Issue: Export fails with large datasets

**Solution:**
```python
# Reduce max points
config.export.MAX_POINTS = 5000

# Or downsample data
positions_downsampled = positions[::2]  # Every other point
```

### Issue: Calibration takes too long

**Solution:**
```python
# Reduce calibration samples
config.sensor.CALIBRATION_SAMPLES = 50

# Or increase sampling threshold
config.sensor.ACCELERATION_THRESHOLD = 0.2
```

---

For more help, see:
- README.md - User guide
- API_DOCS.md - API reference
- DEPLOYMENT.md - Production deployment
