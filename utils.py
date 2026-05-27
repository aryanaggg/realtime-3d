"""
Utility script for testing and managing the application
Run various tasks for development and production
"""

import argparse
import sys
import json
import asyncio
from pathlib import Path
from datetime import datetime
import numpy as np

from config import config
from logger import setup_logger
from sensor_handler import MotionTracker, SensorReading
from geometry import GeometryGenerator, FileExporter

logger = setup_logger(__name__)


def generate_test_data():
    """Generate synthetic motion data for testing"""
    logger.info("Generating test motion data...")
    
    tracker = MotionTracker()
    exporter = FileExporter()
    
    # Simulate a circular motion
    num_samples = 500
    positions = []
    
    for i in range(num_samples):
        angle = (2 * np.pi * i) / num_samples
        
        # Circular motion with some noise
        x = 0.5 * np.cos(angle) + np.random.normal(0, 0.01)
        y = 0.3 * i / num_samples  # Slight upward motion
        z = 0.5 * np.sin(angle) + np.random.normal(0, 0.01)
        
        # Simulate accelerometer readings
        accel = {
            'x': 2 * np.sin(angle) + np.random.normal(0, 0.1),
            'y': 0.3 + np.random.normal(0, 0.05),
            'z': 2 * np.cos(angle) + np.random.normal(0, 0.1)
        }
        
        gyro = {
            'alpha': np.random.normal(0, 1),
            'beta': np.random.normal(0, 1),
            'gamma': np.random.normal(0, 1)
        }
        
        # Add reading
        tracker.add_reading(i / 60.0, accel, gyro)
    
    # Get positions
    positions = tracker.get_positions()
    
    if positions:
        # Generate 3D model
        vertices, faces = GeometryGenerator.create_path_line(positions)
        
        # Export
        obj_path = exporter.export_obj(vertices, faces, "test_circular")
        ply_path = exporter.export_ply(vertices, faces, "test_circular")
        stl_path = exporter.export_stl(vertices, faces, "test_circular")
        
        logger.info(f"Test data generated successfully!")
        logger.info(f"  - OBJ: {obj_path}")
        logger.info(f"  - PLY: {ply_path}")
        logger.info(f"  - STL: {stl_path}")
    else:
        logger.error("No position data generated")


def cleanup_old_files(days: int = 7):
    """Clean up old export files"""
    logger.info(f"Cleaning up files older than {days} days...")
    
    output_dir = config.export.OUTPUT_DIR / "models"
    if not output_dir.exists():
        logger.info("No output directory found")
        return
    
    cutoff_time = datetime.now().timestamp() - (days * 24 * 3600)
    deleted_count = 0
    
    for file in output_dir.iterdir():
        if file.is_file():
            file_time = file.stat().st_mtime
            if file_time < cutoff_time:
                file.unlink()
                logger.info(f"Deleted: {file.name}")
                deleted_count += 1
    
    logger.info(f"Cleanup complete. Deleted {deleted_count} files.")


def show_stats():
    """Show application statistics"""
    logger.info("=== Application Statistics ===")
    
    output_dir = config.export.OUTPUT_DIR
    
    # Count files
    model_count = len(list((output_dir / "models").glob("*.*"))) if (output_dir / "models").exists() else 0
    log_count = len(list((output_dir / "logs").glob("*.*"))) if (output_dir / "logs").exists() else 0
    recording_count = len(list((output_dir / "recordings").glob("*.*"))) if (output_dir / "recordings").exists() else 0
    
    logger.info(f"Output directory: {output_dir}")
    logger.info(f"Exported models: {model_count}")
    logger.info(f"Log files: {log_count}")
    logger.info(f"Recordings: {recording_count}")
    
    # Calculate sizes
    total_size = 0
    for file in output_dir.rglob("*"):
        if file.is_file():
            total_size += file.stat().st_size
    
    logger.info(f"Total disk usage: {total_size / 1024 / 1024:.2f} MB")


def validate_config():
    """Validate configuration"""
    logger.info("Validating configuration...")
    
    try:
        logger.info(f"[OK] Server: {config.server.HOST}:{config.server.PORT}")
        logger.info(f"[OK] WebSocket: {config.server.HOST}:{config.server.WS_PORT}")
        logger.info(f"[OK] Output dir: {config.export.OUTPUT_DIR}")
        logger.info(f"[OK] Calibration samples: {config.sensor.CALIBRATION_SAMPLES}")
        logger.info(f"[OK] Buffer size: {config.sensor.BUFFER_SIZE}")
        logger.info(f"[OK] Export formats: {', '.join(config.export.EXPORT_FORMATS)}")
        
        logger.info("Configuration is valid!")
    except Exception as e:
        logger.error(f"Configuration error: {e}")


def main():
    parser = argparse.ArgumentParser(
        description="Realtime 3D Motion Tracker - Utility Script"
    )
    
    parser.add_argument(
        'command',
        choices=['test', 'cleanup', 'stats', 'validate'],
        help='Command to execute'
    )
    
    parser.add_argument(
        '--days',
        type=int,
        default=7,
        help='Number of days for cleanup (default: 7)'
    )
    
    args = parser.parse_args()
    
    try:
        if args.command == 'test':
            generate_test_data()
        elif args.command == 'cleanup':
            cleanup_old_files(args.days)
        elif args.command == 'stats':
            show_stats()
        elif args.command == 'validate':
            validate_config()
    except Exception as e:
        logger.error(f"Error: {e}")
        sys.exit(1)


if __name__ == '__main__':
    main()
