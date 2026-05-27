"""
Configuration module for Realtime 3D Motion Tracking
Centralized settings for all components
"""

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass
class ServerConfig:
    """Server configuration"""
    HOST: str = "0.0.0.0"
    PORT: int = 5000
    WS_PORT: int = 8765
    DEBUG: bool = False
    LOG_LEVEL: str = "INFO"


@dataclass
class SensorConfig:
    """Sensor and data processing configuration"""
    # Accelerometer calibration (gravity offset)
    GRAVITY_OFFSET: tuple = (0.0, 0.0, 9.81)
    
    # Noise filtering
    ACCELERATION_THRESHOLD: float = 0.1  # m/s²
    GYRO_THRESHOLD: float = 0.5  # degrees/second
    
    # Data collection
    SAMPLING_RATE: float = 60.0  # Hz (typical for device motion)
    BUFFER_SIZE: int = 1000  # Max samples in memory
    
    # Calibration
    CALIBRATION_SAMPLES: int = 100
    CALIBRATION_TIMEOUT: float = 5.0  # seconds


@dataclass
class FileExportConfig:
    """File export configuration"""
    OUTPUT_DIR: Path = Path("output")
    MAX_POINTS: int = 10000
    
    # File formats
    EXPORT_FORMATS: tuple = ("obj", "ply", "stl", "json")
    
    # Mesh generation
    LINE_WIDTH: float = 0.01  # meters
    POINT_SIZE: float = 0.02  # meters


@dataclass
class UIConfig:
    """Frontend UI configuration"""
    REFRESH_RATE: int = 60  # Hz
    GRAPH_HISTORY: int = 500  # samples to display
    THEME: str = "dark"


class Config:
    """Unified configuration"""
    
    def __init__(self):
        self.server = ServerConfig()
        self.sensor = SensorConfig()
        self.export = FileExportConfig()
        self.ui = UIConfig()
        self._ensure_directories()
    
    def _ensure_directories(self):
        """Create necessary directories"""
        self.export.OUTPUT_DIR.mkdir(exist_ok=True)
        (self.export.OUTPUT_DIR / "models").mkdir(exist_ok=True)
        (self.export.OUTPUT_DIR / "recordings").mkdir(exist_ok=True)


config = Config()
