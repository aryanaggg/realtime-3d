# Realtime 3D Motion Tracker

A production-ready web application that captures your smartphone's gyroscope and accelerometer data to create 3D models compatible with Blender for 3D modeling and animation.

## Features

✨ **Core Features:**
- Real-time sensor data capture from smartphone
- Automatic accelerometer calibration
- Double integration for accurate position tracking
- Continuous path tracing with visual markers
- Multi-format 3D export (OBJ, PLY, STL, JSON)
- Blender-compatible output
- Live data visualization with charts
- WebSocket streaming for responsive UI

🎯 **Advanced Features:**
- Session management (multiple concurrent sessions)
- Configurable export options (path line, position markers)
- Sensor data filtering and noise reduction
- Real-time calibration feedback
- Historical data tracking and download
- File format selection
- Responsive web UI

## Architecture

```
realtime-3d/
├── app.py                  # Main Flask/WebSocket server
├── config.py              # Centralized configuration
├── logger.py              # Logging setup
├── sensor_handler.py      # Sensor data processing (calibration, filtering, tracking)
├── geometry.py            # 3D geometry generation and file export
├── requirements.txt       # Python dependencies
├── templates/
│   └── index.html        # Main web interface
├── static/
│   ├── css/
│   │   └── style.css     # Styling
│   └── js/
│       └── app.js        # Frontend logic
└── output/               # Generated files
    ├── models/           # Exported 3D models
    ├── recordings/       # Session data
    └── logs/             # Application logs
```

## Installation

### Prerequisites
- Python 3.8+
- pip (Python package manager)
- Smartphone with iOS 13+ or Android 6+
- HTTPS connection (required for DeviceMotion API)

### Setup

1. **Clone and navigate to project:**
```bash
cd f:\code\projects\realtime-3d
```

2. **Create virtual environment (optional but recommended):**
```bash
python -m venv .venv
.\.venv\Scripts\Activate  # Windows
# or
source .venv/bin/activate  # Unix/Mac
```

3. **Install dependencies:**
```bash
pip install -r requirements.txt
```

## Usage

### Starting the Server

```bash
python app.py
```

The server will run on:
- HTTP: `http://localhost:5000`
- WebSocket: `ws://localhost:8765`

### Using the Application

1. **Access the Web UI:**
   - Open browser to `https://your-domain` (or `http://localhost:5000` for local testing)
   - Note: HTTPS is required for production use

2. **Create a Session:**
   - Click "New Session" to create a tracking session
   - Session ID will be automatically generated

3. **Choose Tracking Mode:**
   - **Single Capture**: One-time data recording
   - **Continuous Stream**: Continuous path tracing

4. **Configure Export Options:**
   - Enable "Path Line" for smooth line representation
   - Enable "Position Markers" for sphere markers at key points

5. **Select File Format:**
   - **OBJ** (Wavefront): Universal 3D format
   - **PLY** (Stanford): Point cloud format
   - **STL** (Stereolithography): 3D printing format
   - **JSON** (Custom): For web viewing

6. **Start Tracking:**
   - Click "Start Tracking"
   - Allow motion permission when prompted
   - Move your phone to create motion path
   - Watch real-time visualization

7. **Export and Download:**
   - Click "Export Model" to generate 3D file
   - File downloads automatically
   - Open in Blender or other 3D software

## Configuration

Edit `config.py` to customize:

```python
# Server settings
ServerConfig.HOST = "0.0.0.0"
ServerConfig.PORT = 5000
ServerConfig.WS_PORT = 8765

# Sensor calibration
SensorConfig.CALIBRATION_SAMPLES = 100
SensorConfig.ACCELERATION_THRESHOLD = 0.1

# Export options
FileExportConfig.LINE_WIDTH = 0.01  # meters
FileExportConfig.POINT_SIZE = 0.02  # meters
```

## API Reference

### HTTP Endpoints

**Create Session:**
```
POST /api/session/create
```

**Get Session Status:**
```
GET /api/session/{session_id}/status
```

**Export Model:**
```
POST /api/session/{session_id}/export
Body: {
    "format": "obj|ply|stl|json",
    "include_line": true,
    "include_spheres": false
}
```

**Download Model:**
```
GET /api/session/{session_id}/download/{filename}
```

**Get Readings:**
```
GET /api/session/{session_id}/readings?limit=100
```

**List Sessions:**
```
GET /api/sessions
```

### WebSocket Connection

**Connect:** `ws://localhost:8765/{session_id}`

**Send:** Device motion data (auto-sent by browser)
```json
{
    "timestamp": 1234567890.123,
    "accel": {"x": 0.1, "y": 0.2, "z": 9.81},
    "gyro": {"alpha": 1.5, "beta": 2.3, "gamma": 0.8}
}
```

**Receive:** Server confirmation
```json
{
    "status": "ok|calibrating",
    "position": [x, y, z],
    "progress": 0.75  // During calibration
}
```

## 3D Workflow

### Importing in Blender

1. Open Blender
2. File → Import → Select format (OBJ, PLY, or STL)
3. Browse to `output/models/` folder
4. Select your exported file
5. Click Import

### Common Blender Operations

- **Smooth the path:** Select mesh → Modifiers → Add "Subdivision Surface"
- **Create material:** Select mesh → Shading tab → Add material
- **Camera animation:** Create keyframes along path
- **Rendering:** Render as video or images

## Troubleshooting

### "Permission denied" for motion
- iPhone: Settings → Privacy → Motion & Fitness → Enable app
- Android: App Permissions → Motion → Allow

### Data seems inaccurate
- Ensure first calibration is on stable surface
- Check "Calibrated" status in UI
- Move more slowly for better tracking

### Export fails
- Ensure motion data was captured
- Check available disk space
- Try different export format

### WebSocket connection error
- Verify server is running
- Check port 8765 is not blocked
- For HTTPS, use WSS (WebSocket Secure)

## Performance Considerations

- **Buffer Size:** Limited to 1000 samples by default (configurable)
- **Sampling Rate:** ~60 Hz from device
- **Processing:** Double integration for accurate position
- **Export:** Can handle up to 10,000 points

## Production Deployment

### HTTPS Setup

For production use, configure HTTPS:

1. Obtain SSL certificate (Let's Encrypt recommended)
2. Use reverse proxy (nginx/Apache)
3. Point to localhost:5000
4. Enable HTTPS on proxy

### Docker (Optional)

Create `Dockerfile`:
```dockerfile
FROM python:3.10-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY . .
EXPOSE 5000 8765
CMD ["python", "app.py"]
```

Build and run:
```bash
docker build -t realtime-3d .
docker run -p 5000:5000 -p 8765:8765 realtime-3d
```

## Development

### Project Structure Explanation

- **config.py**: Centralized settings for all modules
- **logger.py**: Structured logging with file + console output
- **sensor_handler.py**: 
  - `SensorCalibrator`: Handles offset calibration
  - `SensorFilter`: Applies noise reduction
  - `MotionTracker`: Integrates acceleration to position
- **geometry.py**:
  - `GeometryGenerator`: Creates 3D geometry from path
  - `FileExporter`: Multi-format export (OBJ, PLY, STL, JSON)
- **app.py**: Flask + WebSocket server with session management

### Adding New Features

**Add export format:**
1. Create export method in `FileExporter` class
2. Add to `export_session` endpoint in `app.py`
3. Update UI dropdown in `templates/index.html`

**Add sensor processing:**
1. Create new filter in `sensor_handler.py`
2. Apply in `MotionTracker.add_reading()` method
3. Configure in `config.py`

## Future Enhancements

- [ ] Gyroscope integration for rotation tracking
- [ ] Point cloud visualization (Three.js)
- [ ] Real-time 3D preview in browser
- [ ] Advanced filtering algorithms
- [ ] Multi-device synchronization
- [ ] Cloud data persistence
- [ ] Animation timeline export

## License

MIT License - Feel free to use and modify

## Support

For issues or suggestions, create an issue or contact the development team.

---

Made with ❤️ for 3D creators and motion enthusiasts
