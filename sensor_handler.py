"""
Sensor data processing and calibration module
Handles acceleration, gyro data, filtering, and position calculation
"""

import numpy as np
from typing import List, Dict, Tuple, Optional
from collections import deque
from dataclasses import dataclass, asdict
from datetime import datetime
import json
from config import config
from logger import setup_logger


logger = setup_logger(__name__)


@dataclass
class SensorReading:
    """Single sensor reading"""
    timestamp: float
    acceleration: np.ndarray  # [x, y, z] in m/s²
    gyro: np.ndarray  # [alpha, beta, gamma] in deg/s
    position: Optional[np.ndarray] = None  # Calculated position [x, y, z]
    orientation: Optional[np.ndarray] = None  # 3x3 local-to-world orientation matrix
    
    def to_dict(self) -> Dict:
        """Convert to dictionary"""
        return {
            "timestamp": self.timestamp,
            "acceleration": self.acceleration.tolist(),
            "gyro": self.gyro.tolist(),
            "position": self.position.tolist() if self.position is not None else None,
            "orientation": self.orientation.tolist() if self.orientation is not None else None
        }


class SensorCalibrator:
    """Calibrate sensor data"""
    
    def __init__(self, samples_needed: int = None):
        self.samples_needed = samples_needed or config.sensor.CALIBRATION_SAMPLES
        self.accel_samples: List[np.ndarray] = []
        self.gyro_samples: List[np.ndarray] = []
        self.is_calibrated = False
        
        # Calibration offsets
        self.accel_offset = np.array([0.0, 0.0, 0.0])
        self.gyro_offset = np.array([0.0, 0.0, 0.0])
        self.gravity_baseline = np.array([0.0, 0.0, 0.0])
    
    def add_sample(self, accel: np.ndarray, gyro: np.ndarray) -> bool:
        """
        Add calibration sample
        
        Returns:
            True if calibration complete
        """
        if self.is_calibrated:
            return True
        
        self.accel_samples.append(accel.copy())
        self.gyro_samples.append(gyro.copy())
        
        if len(self.accel_samples) >= self.samples_needed:
            self._calculate_offsets()
            self.is_calibrated = True
            logger.info(f"Calibration complete. Accel offset: {self.accel_offset}, Gyro offset: {self.gyro_offset}")
            return True
        
        return False
    
    def _calculate_offsets(self):
        """Calculate offset means"""
        accel_array = np.array(self.accel_samples)
        gyro_array = np.array(self.gyro_samples)
        
        self.gravity_baseline = np.mean(accel_array, axis=0)
        self.accel_offset = self.gravity_baseline.copy()
        self.gyro_offset = np.mean(gyro_array, axis=0)
        
        # Remove gravity: subtract 9.81 from whichever axis has the largest mean
        # (handles any phone orientation during calibration)
        dominant_axis = int(np.argmax(np.abs(self.accel_offset)))
        self.accel_offset[dominant_axis] -= np.sign(self.accel_offset[dominant_axis]) * 9.81
    
    def calibrate_reading(self, accel: np.ndarray, gyro: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        """Apply calibration to sensor readings"""
        if not self.is_calibrated:
            return accel, gyro
        
        calibrated_accel = accel - self.accel_offset
        calibrated_gyro = gyro - self.gyro_offset
        
        return calibrated_accel, calibrated_gyro
    
    def reset(self):
        """Reset calibrator"""
        self.accel_samples.clear()
        self.gyro_samples.clear()
        self.is_calibrated = False
        self.gravity_baseline = np.array([0.0, 0.0, 0.0])


class SensorFilter:
    """Apply filtering to sensor data"""
    
    def __init__(self, window_size: int = 5):
        self.window_size = window_size
        self.accel_buffer = deque(maxlen=window_size)
        self.gyro_buffer = deque(maxlen=window_size)
    
    def filter_acceleration(self, accel: np.ndarray) -> np.ndarray:
        """Apply moving average filter to acceleration"""
        self.accel_buffer.append(accel.copy())
        filtered = np.mean(list(self.accel_buffer), axis=0)
        
        # Apply threshold to reduce noise
        threshold = config.sensor.ACCELERATION_THRESHOLD
        filtered[np.abs(filtered) < threshold] = 0
        
        return filtered
    
    def filter_gyro(self, gyro: np.ndarray) -> np.ndarray:
        """Apply moving average filter to gyro"""
        self.gyro_buffer.append(gyro.copy())
        filtered = np.mean(list(self.gyro_buffer), axis=0)
        
        # Apply threshold to reduce noise
        threshold = config.sensor.GYRO_THRESHOLD
        filtered[np.abs(filtered) < threshold] = 0
        
        return filtered
    
    def reset(self):
        """Clear buffers"""
        self.accel_buffer.clear()
        self.gyro_buffer.clear()


class MotionTracker:
    """Track motion in 3D space"""
    
    def __init__(self):
        self.position = np.array([0.0, 0.0, 0.0])
        self.velocity = np.array([0.0, 0.0, 0.0])
        self.acceleration = np.array([0.0, 0.0, 0.0])
        self.orientation = np.eye(3)
        
        self.calibrator = SensorCalibrator()
        self.filter = SensorFilter()
        
        self.readings: deque = deque(maxlen=config.sensor.BUFFER_SIZE)
        self.last_timestamp: Optional[float] = None
        self.gravity_world_samples: List[np.ndarray] = []
        self.gravity_world = np.array([0.0, 0.0, 0.0])
        self.has_gravity_world = False
        self.has_orientation = False
        
        self.is_tracking = False
    
    def add_reading(self, timestamp: float, accel_raw: Dict, gyro_raw: Dict,
                    orientation_raw: Optional[Dict] = None,
                    accel_includes_gravity: bool = False) -> Optional[SensorReading]:
        """
        Add raw sensor reading and process
        
        Args:
            timestamp: Timestamp in seconds
            accel_raw: {"x": float, "y": float, "z": float}
            gyro_raw: {"alpha": float, "beta": float, "gamma": float}
        
        Returns:
            Processed SensorReading or None if calibrating
        """
        try:
            # Convert to numpy arrays
            accel = np.array([
                accel_raw.get("x", 0),
                accel_raw.get("y", 0),
                accel_raw.get("z", 0)
            ])
            gyro = np.array([
                gyro_raw.get("alpha", 0),
                gyro_raw.get("beta", 0),
                gyro_raw.get("gamma", 0)
            ])
            orientation_matrix = self._orientation_matrix_from_device(orientation_raw)
            
            # Calibrate if needed
            if not self.calibrator.is_calibrated:
                if accel_includes_gravity and orientation_matrix is not None:
                    self.gravity_world_samples.append(orientation_matrix @ accel)

                if self.calibrator.add_sample(accel, gyro):
                    if self.gravity_world_samples:
                        self.gravity_world = np.mean(np.array(self.gravity_world_samples), axis=0)
                        self.has_gravity_world = True
                        logger.info(f"World gravity baseline: {self.gravity_world}")
                    logger.info("Calibration complete, starting tracking")
                    self.is_tracking = True
                return None
            
            # Apply calibration and filtering. Some browsers only provide
            # accelerationIncludingGravity; remove gravity before integration
            # even if DeviceOrientation is unavailable or arrives late.
            _, gyro_cal = self.calibrator.calibrate_reading(accel, gyro)
            if accel_includes_gravity:
                accel_filt = accel.astype(float)
            else:
                accel_cal, _ = self.calibrator.calibrate_reading(accel, gyro)
                accel_filt = self.filter.filter_acceleration(accel_cal)
            
            # Update motion
            if self.last_timestamp is not None:
                dt = min(timestamp - self.last_timestamp, 0.25)
                if dt > 0:
                    if orientation_matrix is not None:
                        self.orientation = orientation_matrix
                        self.has_orientation = True
                    else:
                        # Update orientation using gyroscope angular velocity as a fallback.
                        # gyro_cal contains [alpha, beta, gamma] in deg/sec.
                        omega = np.radians(np.array([gyro_cal[1], gyro_cal[2], gyro_cal[0]]))
                        omega_len = np.linalg.norm(omega)
                        if omega_len > 1e-5:
                            axis = omega / omega_len
                            theta = omega_len * dt
                            K = np.array([
                                [0, -axis[2], axis[1]],
                                [axis[2], 0, -axis[0]],
                                [-axis[1], axis[0], 0]
                            ])
                            dR = np.eye(3) + np.sin(theta) * K + (1 - np.cos(theta)) * (K @ K)
                        else:
                            dR = np.eye(3)

                        self.orientation = self.orientation @ dR
                        u, _, vh = np.linalg.svd(self.orientation)
                        self.orientation = u @ vh
                    
                    accel_global = self._linear_acceleration_world(accel_filt, accel_includes_gravity)
                    
                    # Update velocity and position using kinematics
                    self.velocity += accel_global * dt
                    if np.linalg.norm(accel_global) < max(config.sensor.ACCELERATION_THRESHOLD, 0.18):
                        self.velocity *= 0.92
                    else:
                        self.velocity *= 0.985
                    self.position += self.velocity * dt
                else:
                    accel_global = self._linear_acceleration_world(accel_filt, accel_includes_gravity)
            else:
                if orientation_matrix is not None:
                    self.orientation = orientation_matrix
                    self.has_orientation = True
                accel_global = self._linear_acceleration_world(accel_filt, accel_includes_gravity)
            
            self.last_timestamp = timestamp
            self.acceleration = accel_global
            
            # Create reading record
            reading = SensorReading(
                timestamp=timestamp,
                acceleration=accel_global,
                gyro=gyro_cal,
                position=self.position.copy(),
                orientation=self.orientation.copy()
            )
            
            self.readings.append(reading)
            return reading
        
        except Exception as e:
            logger.error(f"Error processing reading: {e}")
            return None

    def _linear_acceleration_world(self, accel: np.ndarray, includes_gravity: bool) -> np.ndarray:
        """Return gravity-free acceleration in the tracker/world frame."""
        if includes_gravity:
            if self.has_gravity_world:
                linear_world = (self.orientation @ accel) - self.gravity_world
            elif self.has_orientation:
                gravity_norm = np.linalg.norm(self.calibrator.gravity_baseline)
                linear_world = (self.orientation @ accel) - np.array([0.0, 0.0, gravity_norm])
            else:
                linear_device = accel - self.calibrator.gravity_baseline
                linear_world = self.orientation @ linear_device
            return self.filter.filter_acceleration(linear_world)

        return self.orientation @ accel

    def _orientation_matrix_from_device(self, orientation_raw: Optional[Dict]) -> Optional[np.ndarray]:
        """Convert DeviceOrientation alpha/beta/gamma degrees to a local-to-world matrix."""
        if not orientation_raw:
            return None

        try:
            alpha = float(orientation_raw.get("alpha", 0.0))
            beta = float(orientation_raw.get("beta", 0.0))
            gamma = float(orientation_raw.get("gamma", 0.0))
        except (TypeError, ValueError):
            return None

        if not np.all(np.isfinite([alpha, beta, gamma])):
            return None

        a, b, g = np.radians([alpha, beta, gamma])
        rz = np.array([
            [np.cos(a), -np.sin(a), 0],
            [np.sin(a), np.cos(a), 0],
            [0, 0, 1]
        ])
        rx = np.array([
            [1, 0, 0],
            [0, np.cos(b), -np.sin(b)],
            [0, np.sin(b), np.cos(b)]
        ])
        ry = np.array([
            [np.cos(g), 0, np.sin(g)],
            [0, 1, 0],
            [-np.sin(g), 0, np.cos(g)]
        ])

        return rz @ rx @ ry
    
    def reset(self):
        """Reset tracker"""
        self.position = np.array([0.0, 0.0, 0.0])
        self.velocity = np.array([0.0, 0.0, 0.0])
        self.acceleration = np.array([0.0, 0.0, 0.0])
        self.orientation = np.eye(3)
        self.calibrator.reset()
        self.filter.reset()
        self.readings.clear()
        self.last_timestamp = None
        self.gravity_world_samples.clear()
        self.gravity_world = np.array([0.0, 0.0, 0.0])
        self.has_gravity_world = False
        self.has_orientation = False
        self.is_tracking = False
    
    def get_readings(self) -> List[SensorReading]:
        """Get all recorded readings"""
        return list(self.readings)
    
    def get_positions(self) -> List[np.ndarray]:
        """Get all recorded positions"""
        return [r.position for r in self.readings if r.position is not None]
    
    def get_path_line(self) -> List[Tuple[float, float, float]]:
        """Get path as list of (x, y, z) tuples"""
        return [tuple(r.position) for r in self.readings if r.position is not None]
    
    def export_readings(self, filepath: str):
        """Export readings to JSON"""
        data = {
            "readings": [r.to_dict() for r in self.readings],
            "final_position": self.position.tolist(),
            "total_samples": len(self.readings)
        }
        
        with open(filepath, 'w') as f:
            json.dump(data, f, indent=2)
        
        logger.info(f"Readings exported to {filepath}")
