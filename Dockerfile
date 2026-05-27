# Dockerfile for Realtime 3D Motion Tracker
# Build with: docker build -t realtime-3d .
# Run with: docker run -p 5000:5000 -p 8765:8765 realtime-3d

FROM python:3.10-slim

# Set working directory
WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y \
    gcc \
    && rm -rf /var/lib/apt/lists/*

# Copy requirements
COPY requirements.txt .

# Install Python dependencies
RUN pip install --no-cache-dir -r requirements.txt

# Copy application
COPY . .

# Create output directories
RUN mkdir -p output/models output/recordings output/logs

# Expose ports
EXPOSE 5000 8765

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD python -c "import requests; requests.get('http://localhost:5000/')"

# Run application
CMD ["python", "app.py"]
