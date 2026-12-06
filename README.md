# Realtime 3D Motion Tracker

A browser-based motion-capture experiment that streams smartphone motion sensor readings to a Python server and turns the captured path into exportable 3D geometry.

The project explores how a phone's gyroscope and accelerometer can be used to reconstruct movement paths and visualize them in a browser. It is best treated as an experimental motion-tracking tool: inertial position estimates accumulate drift, so exported paths are not survey-grade or reliably accurate absolute trajectories.

## Features

- Browser-based smartphone motion-sensor capture.
- Sensor calibration and filtering.
- Live WebSocket streaming and visualization.
- Session-based capture workflows.
- Path geometry generation with optional line and position markers.
- Export to OBJ, PLY, STL, and JSON formats.
- Flask web interface and Python processing modules.

## Architecture

- `app.py` — Flask application and HTTP routes.
- `server.py` / `server_flask.py` — server implementations and supporting transport.
- `sensor_handler.py` — sensor input processing, calibration, and tracking.
- `geometry.py` — geometry creation and export.
- `config.py` — server, sensor, and export configuration.
- `templates/` and `static/` — browser interface.
- `requirements.txt` — Python dependencies.

See [API_DOCS.md](API_DOCS.md), [DEVELOPMENT.md](DEVELOPMENT.md), [QUICKSTART.md](QUICKSTART.md), and [DEPLOYMENT.md](DEPLOYMENT.md) for supporting details.

## Requirements

- Python and pip (see the project dependencies).
- A smartphone browser that supports the DeviceMotion API.
- HTTPS for sensor access in deployed browser contexts; local development may work on localhost.

## Setup

```bash
python -m venv .venv

# macOS / Linux
source .venv/bin/activate

# Windows PowerShell
.venv\Scripts\Activate.ps1

pip install -r requirements.txt
```

## Run

```bash
python app.py
```

Open the local address printed by the server and grant motion-sensor permissions when prompted. For deployment, use HTTPS and review the port configuration in `config.py`.

## Important limitation

Accelerometers measure acceleration, not absolute position. Obtaining position requires integration over time, which amplifies sensor bias and noise and causes drift. Calibration and filtering can improve the visualization but do not remove this fundamental limitation. Treat the output as a relative motion sketch, not precise 3D tracking.

## License

No license file is currently present. All rights remain with the repository owner unless a license is added.
