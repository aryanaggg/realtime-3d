# Quick Start Checklist

## Installation ✓

- [ ] Python 3.8+ installed
- [ ] Virtual environment created: `python -m venv .venv`
- [ ] Virtual environment activated: `.\.venv\Scripts\Activate`
- [ ] Dependencies installed: `pip install -r requirements.txt`
- [ ] Setup validated: `python setup.py`

## First Run

- [ ] Start server: `python app.py`
- [ ] Open browser: `http://localhost:5000`
- [ ] Create new session
- [ ] Verify UI is responsive
- [ ] Check browser console for errors

## Testing

- [ ] Generate test data: `python utils.py test`
- [ ] Verify output files created in `output/models/`
- [ ] Try downloading OBJ file
- [ ] Open exported OBJ in text editor to verify format

## Mobile Testing (Production)

- [ ] Deploy with HTTPS
- [ ] Access from smartphone
- [ ] Grant motion permission when prompted
- [ ] Verify sensor data is being received
- [ ] Export and download model

## Features to Test

- [ ] Create new session
- [ ] Start/stop tracking
- [ ] Real-time acceleration chart
- [ ] Session status display
- [ ] Export to OBJ format
- [ ] Export to PLY format
- [ ] Export to STL format
- [ ] Export with path line
- [ ] Export with position markers
- [ ] Download exported file
- [ ] Reset session

## Configuration

- [ ] Review config.py settings
- [ ] Adjust calibration samples if needed
- [ ] Adjust buffer size for memory constraints
- [ ] Set appropriate export output directory

## Deployment (Optional)

- [ ] Read DEPLOYMENT.md
- [ ] Set up Docker (if using)
- [ ] Configure Nginx reverse proxy
- [ ] Set up SSL certificate
- [ ] Configure supervisor for process management
- [ ] Set up monitoring/logging

## Documentation

- [ ] Read README.md
- [ ] Review API_DOCS.md for API reference
- [ ] Check DEVELOPMENT.md for development guidelines
- [ ] Review DEPLOYMENT.md for production setup

## Known Limitations

- [ ] Understand calibration requirements
- [ ] Note memory buffer limitations
- [ ] Be aware of sensor accuracy limits
- [ ] Remember WebSocket requires modern browser

## Next Steps

### For Basic Use:
1. Start server with `python app.py`
2. Open http://localhost:5000
3. Create session and track motion
4. Export and use in Blender

### For Development:
1. Read DEVELOPMENT.md
2. Set up testing framework
3. Create custom filters/exporters
4. Extend API endpoints

### For Production:
1. Follow DEPLOYMENT.md
2. Set up SSL/HTTPS
3. Configure reverse proxy
4. Set up monitoring
5. Configure backups

## Troubleshooting

### Issue: Import errors
- Run `python setup.py`
- Verify virtual environment activated
- Check requirements.txt installed: `pip list`

### Issue: Port already in use
- Edit config.py to change PORT
- Or kill process: `lsof -i :5000` (Mac/Linux)

### Issue: No sensor data
- Check browser console
- Verify HTTPS/WSS in production
- Check motion permission granted

### Issue: Export fails
- Verify motion data captured (check readings count)
- Check disk space available
- Try different export format

## Performance Tips

- Reduce BUFFER_SIZE if memory constrained
- Reduce CALIBRATION_SAMPLES for faster calibration
- Use PLY format for faster export
- Downsample data before export for large datasets

## Security Reminders

- [ ] Use HTTPS in production
- [ ] Consider adding authentication
- [ ] Validate all input data
- [ ] Set up rate limiting
- [ ] Regular backups of exported files

---

**Total Setup Time:** ~10 minutes
**First Model Export Time:** ~2-5 minutes

Good luck! 🚀
