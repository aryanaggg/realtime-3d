"""
Setup and initialization script
Run this after installation to prepare the application
"""

import sys
from pathlib import Path
from config import config
from logger import setup_logger

logger = setup_logger(__name__)


def check_python_version():
    """Check Python version compatibility"""
    if sys.version_info < (3, 8):
        logger.error(f"Python 3.8+ required (current: {sys.version_info.major}.{sys.version_info.minor})")
        return False
    
    logger.info(f"[OK] Python {sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}")
    return True


def check_dependencies():
    """Check if all dependencies are installed"""
    dependencies = ['flask', 'flask_cors', 'websockets', 'numpy', 'flask_sock']
    missing = []
    
    for dep in dependencies:
        try:
            __import__(dep.replace('-', '_'))
            logger.info(f"[OK] {dep}")
        except ImportError:
            missing.append(dep)
            logger.warning(f"[FAIL] {dep} - not installed")
    
    if missing:
        logger.error(f"Missing dependencies: {', '.join(missing)}")
        logger.info("Install with: pip install -r requirements.txt")
        return False
    
    return True


def setup_directories():
    """Create necessary directories"""
    dirs = [
        config.export.OUTPUT_DIR,
        config.export.OUTPUT_DIR / "models",
        config.export.OUTPUT_DIR / "recordings",
        config.export.OUTPUT_DIR / "logs"
    ]
    
    for d in dirs:
        d.mkdir(parents=True, exist_ok=True)
        logger.info(f"[OK] Directory: {d}")
    
    return True


def test_imports():
    """Test critical imports"""
    try:
        from app import app
        from sensor_handler import MotionTracker
        from geometry import FileExporter
        logger.info("[OK] All imports successful")
        return True
    except Exception as e:
        logger.error(f"Import error: {e}")
        return False


def main():
    """Run setup"""
    logger.info("=" * 60)
    logger.info("REALTIME 3D MOTION TRACKER - SETUP")
    logger.info("=" * 60)
    
    checks = [
        ("Python Version", check_python_version),
        ("Dependencies", check_dependencies),
        ("Directories", setup_directories),
        ("Imports", test_imports)
    ]
    
    all_passed = True
    for name, check_func in checks:
        logger.info(f"\n[{name}]")
        try:
            if not check_func():
                all_passed = False
        except Exception as e:
            logger.error(f"Error during {name}: {e}")
            all_passed = False
    
    logger.info("\n" + "=" * 60)
    
    if all_passed:
        logger.info("[SUCCESS] SETUP COMPLETE - Ready to run!")
        logger.info("\nTo start the server:")
        logger.info("  python app.py")
        logger.info("\nAccess at:")
        logger.info(f"  http://localhost:{config.server.PORT}")
    else:
        logger.error("[ERROR] SETUP FAILED - Please fix errors above")
        sys.exit(1)


if __name__ == '__main__':
    main()
