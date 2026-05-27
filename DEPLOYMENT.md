# Production deployment guide for Realtime 3D Motion Tracker

## Prerequisites
- Linux server (Ubuntu 20.04+ recommended)
- Python 3.8+
- Nginx or Apache
- SSL certificate (Let's Encrypt)

## Deployment Steps

### 1. Server Setup
```bash
# Update system
sudo apt update && sudo apt upgrade -y

# Install Python and dependencies
sudo apt install python3 python3-pip python3-venv nginx supervisor -y

# Clone repository
cd /var/www
git clone <repository> realtime-3d
cd realtime-3d

# Create virtual environment
python3 -m venv venv
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Run setup
python setup.py
```

### 2. Configure Supervisor (Process Manager)
Create `/etc/supervisor/conf.d/realtime-3d.conf`:
```ini
[program:realtime-3d]
directory=/var/www/realtime-3d
command=/var/www/realtime-3d/venv/bin/python app.py
autostart=true
autorestart=true
redirect_stderr=true
stdout_logfile=/var/log/realtime-3d.log
environment=FLASK_ENV=production
```

Start supervisor:
```bash
sudo systemctl start supervisor
sudo supervisorctl reread
sudo supervisorctl update
sudo supervisorctl start realtime-3d
```

### 3. Configure Nginx (Reverse Proxy)
Create `/etc/nginx/sites-available/realtime-3d`:
```nginx
upstream realtime3d {
    server 127.0.0.1:5000;
}

map $http_upgrade $connection_upgrade {
    default upgrade;
    '' close;
}

server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name yourdomain.com www.yourdomain.com;

    ssl_certificate /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;
    
    # SSL best practices
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    client_max_body_size 100M;

    location / {
        proxy_pass http://realtime3d;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /ws {
        proxy_pass http://realtime3d;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_read_timeout 86400;
    }

    location /static {
        alias /var/www/realtime-3d/static;
        expires 30d;
        add_header Cache-Control "public, immutable";
    }
}
```

Enable site:
```bash
sudo ln -s /etc/nginx/sites-available/realtime-3d /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

### 4. SSL Certificate (Let's Encrypt)
```bash
sudo apt install certbot python3-certbot-nginx -y
sudo certbot certonly --nginx -d yourdomain.com -d www.yourdomain.com
```

Auto-renewal:
```bash
sudo systemctl enable certbot.timer
sudo systemctl start certbot.timer
```

### 5. Monitoring & Logging
```bash
# Check application status
sudo supervisorctl status realtime-3d

# View logs
sudo tail -f /var/log/realtime-3d.log

# Check Nginx
sudo tail -f /var/log/nginx/error.log
sudo tail -f /var/log/nginx/access.log
```

### 6. Backup Strategy
Create `/usr/local/bin/backup-realtime3d.sh`:
```bash
#!/bin/bash
BACKUP_DIR="/backups/realtime-3d"
mkdir -p $BACKUP_DIR

# Backup output files
tar -czf "$BACKUP_DIR/models_$(date +%Y%m%d).tar.gz" /var/www/realtime-3d/output/models/

# Upload to cloud storage (optional)
# aws s3 sync $BACKUP_DIR s3://your-bucket/backups/
```

Make executable:
```bash
chmod +x /usr/local/bin/backup-realtime3d.sh
```

Add to crontab (daily backup at 2 AM):
```bash
0 2 * * * /usr/local/bin/backup-realtime3d.sh
```

## Performance Tuning

### Flask Configuration
In `config.py`:
```python
app.config['JSON_SORT_KEYS'] = False
app.config['JSONIFY_PRETTYPRINT_REGULAR'] = False
app.config['PREFERRED_URL_SCHEME'] = 'https'
```

### Nginx Caching
Add to nginx config:
```nginx
proxy_cache_path /var/cache/nginx levels=1:2 keys_zone=api_cache:10m;

location ~ ^/api/session/[^/]+/readings {
    proxy_cache api_cache;
    proxy_cache_valid 200 1m;
}
```

## Security Measures

### 1. Firewall
```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

### 2. Rate Limiting
Add to nginx:
```nginx
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=30r/s;
limit_req zone=api_limit burst=100 nodelay;
```

### 3. Security Headers
Add to nginx:
```nginx
add_header X-Frame-Options "SAMEORIGIN" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-XSS-Protection "1; mode=block" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
```

### 4. Monitoring
Install and configure monitoring:
```bash
sudo apt install prometheus grafana-server -y
```

## Troubleshooting

### Application won't start
```bash
sudo supervisorctl restart realtime-3d
sudo tail -f /var/log/realtime-3d.log
```

### WebSocket connection fails
Check Nginx configuration and SSL certificate validity

### High memory usage
Configure buffer size in `config.py`:
```python
BUFFER_SIZE = 500  # Reduce from 1000
```

### Slow exports
Enable disk caching and increase file buffer:
```python
MAX_POINTS = 5000  # Reduce for faster export
```

## Scaling

### Load Balancing
Use Nginx upstream with multiple Flask instances:
```nginx
upstream realtime3d {
    least_conn;
    server 127.0.0.1:5000;
    server 127.0.0.1:5001;
    server 127.0.0.1:5002;
}
```

Start multiple instances with different ports in supervisor

### Database (Optional)
For persistent session storage:
```bash
pip install sqlalchemy
# Add database models in app.py
```

---

For detailed support, refer to main README.md
