/**
 * Realtime 3D Motion Tracker — Frontend Application
 * Multi-device sync | Mobile sensor view | Desktop dashboard
 */

// ─── Global State ───────────────────────────────────────────────────────────
const state = {
    sessionId: null,
    ws: null,
    isTracking: false,
    mode: 'single',
    lastUpdate: 0,
    chart: null,
    accelData: { x: [], y: [], z: [] },
    isMobile: false,
    pingInterval: null,
    connectedDevices: [],   // [{id, type, name, online}]
    motionListenerAttached: false,
    orientationListenerAttached: false,
    latestOrientation: null,
    sensorEventsSeen: 0,
    lastPlottedPosition: null,
    markerCursor: [0, 0, 0],
    markerCount: 0,
    markerBaselineHeading: null,
    pendingMarkerCapture: false,
    lastMarkerTimestamp: null,
    latestServerOrientation: null,
    latestServerTimestamp: null,
    timelineStart: null,
    playbackTimer: null,
    livePhoneStart: null
};

// Chart.js colors
const COLORS = {
    x: 'rgb(239,68,68)',
    y: 'rgb(16,185,129)',
    z: 'rgb(99,102,241)'
};

const HEADERS = {
    'Content-Type': 'application/json',
    'ngrok-skip-browser-warning': 'true'
};

const MARKER_STEP_METERS = 0.35;
const MARKER_BURST_SECONDS = 0.35;

// ─── Init ────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    // Detect device type (< 1024px = mobile)
    state.isMobile = window.innerWidth < 1024;
    console.log('[App] Device mode:', state.isMobile ? 'Mobile Sensor' : 'Desktop Dashboard');

    // Show/hide views based on device type
    const desktopView = document.getElementById('desktopView');
    const mobileView = document.getElementById('mobileView');
    if (desktopView) desktopView.style.display = state.isMobile ? 'none' : 'flex';
    if (mobileView) mobileView.style.display = state.isMobile ? 'flex' : 'none';

    // Initialize 3D renderer
    if (typeof ThreeRenderer !== 'undefined') {
        if (!state.isMobile) {
            ThreeRenderer.init('viewer3D');
        } else {
            ThreeRenderer.init('mobileViewer3D');
        }
    }

    // Check for session ID in URL (mobile paired from QR)
    const urlParams = new URLSearchParams(window.location.search);
    const urlSession = urlParams.get('session');

    if (urlSession) {
        state.sessionId = urlSession;
        setSessionBadge(urlSession);
        connectWebSocket('Mobile Sensor');
        enableControls(true);
        showToast('📱 Paired with desktop session', false);
        loadExistingPoints(); // Load history
    } else {
        createNewSession();
    }
});

// ─── Session ─────────────────────────────────────────────────────────────────
async function loadExistingPoints() {
    if (!state.sessionId || typeof ThreeRenderer === 'undefined') return;
    
    try {
        const res = await fetch(`/api/session/${state.sessionId}/readings?limit=500`, { headers: HEADERS });
        const data = await res.json();
        
        if (data.success && data.readings.length > 0) {
            console.log(`[App] Loading ${data.readings.length} existing points`);
            data.readings.forEach(r => {
                if (r.position) {
                    const scenePos = ThreeRenderer.sensorToSceneVector
                        ? ThreeRenderer.sensorToSceneVector(r.position)
                        : new THREE.Vector3(r.position[0], r.position[1], r.position[2]);
                    ThreeRenderer.addPoint(scenePos, r.timestamp);
                    state.lastPlottedPosition = r.position;
                }
            });
            updateTimelineControls(ThreeRenderer.getPointCount(), data.readings[data.readings.length-1].timestamp);
        }
    } catch (err) {
        console.warn('[App] Failed to load existing points:', err);
    }
}

async function createNewSession() {
    try {
        clearScene();

        const res  = await fetch('/api/session/create', { method: 'POST', headers: HEADERS });
        const data = await res.json();

        if (data.success) {
            state.sessionId = data.session_id;
            setSessionBadge(data.session_id);

            // Update URL with session ID for easier sharing/pairing
            const newUrl = `${window.location.protocol}//${window.location.host}${window.location.pathname}?session=${data.session_id}`;
            window.history.pushState({ path: newUrl }, '', newUrl);

            if (!state.isMobile) {
                // Prefer HTTPS ngrok for iPhone sensors, fallback to LAN IP.
                let baseUrl = window.location.origin;
                try {
                    const publicRes = await fetch('/api/public-url', { headers: HEADERS });
                    const publicData = await publicRes.json();
                    if (publicData.base_url) {
                        baseUrl = publicData.base_url;
                        if (publicData.source === 'ngrok') {
                            showToast('HTTPS tunnel ready for iPhone sensors', false);
                        }
                    }
                } catch (_) {}

                const pairUrl = `${baseUrl}/?session=${data.session_id}`;
                generateQr(pairUrl);
                document.getElementById('qrUrl').textContent = pairUrl;
                connectWebSocket('Desktop Dashboard');
            } else {
                connectWebSocket('Mobile Sensor');
            }

            enableControls(true);
            setStatus('Ready');
            showToast('✨ New session created', false);
        }
    } catch (err) {
        console.error('[App] createNewSession error:', err);
        showToast('❌ Failed to create session', true);
    }
}

function setSessionBadge(id) {
    const el = document.getElementById(state.isMobile ? 'mobileSessionBadge' : 'sessionId');
    if (el) el.value !== undefined ? el.value = id : el.textContent = id;
    // desktop input
    const inp = document.getElementById('sessionId');
    if (inp) inp.value = id;
}

// ─── QR Code ──────────────────────────────────────────────────────────────────
function generateQr(url) {
    console.log('[App] Generating QR code for:', url);
    const canvas = document.getElementById('qrCanvas');
    if (!canvas) {
        console.warn('[App] qrCanvas element not found!');
        return;
    }
    
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (typeof QRious === 'undefined') {
        console.error('[App] QRious library is not loaded!');
        ctx.fillStyle = '#ef4444';
        ctx.font = '12px sans-serif';
        ctx.fillText('QR Code Error', 20, 70);
        return;
    }

    try {
        new QRious({
            element: canvas,
            value: url,
            size: 130,
            background: '#ffffff',
            foreground: '#000000',
            level: 'M'
        });
        console.log('[App] QR Code generated successfully.');
    } catch (e) {
        console.error('[App] QR code generation failed:', e);
        ctx.fillStyle = '#ef4444';
        ctx.font = '12px sans-serif';
        ctx.fillText('QR Render Error', 20, 70);
    }
}

function generateQrCode(sessionId) {
    const url = `${window.location.origin}/?session=${sessionId}`;
    generateQr(url);
}

// ─── WebSocket ────────────────────────────────────────────────────────────────
function connectWebSocket(deviceName) {
    if (state.ws) {
        state.ws.onclose = null;
        state.ws.onerror = null;
        state.ws.close();
    }

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url   = `${proto}//${location.host}/ws/${state.sessionId}`;
    state.ws    = new WebSocket(url);

    state.ws.onopen = () => {
        console.log('[WS] Connected as', deviceName);

        // Register device with server
        state.ws.send(JSON.stringify({
            type:   'register',
            device: deviceName || (state.isMobile ? 'Mobile Sensor' : 'Desktop Dashboard')
        }));

        setupDeviceMotion();
        startPing();
        setStatus('Connected');
        flashConfirm();
    };

    state.ws.onmessage = ({ data }) => {
        try {
            const msg = JSON.parse(data);
            handleServerMessage(msg);
        } catch (e) {
            console.warn('[WS] Bad JSON:', e);
        }
    };

    state.ws.onerror = (e) => {
        console.error('[WS] Error:', e);
        showToast('❌ Connection error', true);
    };

    state.ws.onclose = () => {
        console.log('[WS] Disconnected');
        stopPing();
        setStatus('Disconnected');
        setBadgeInactive();
    };
}

function startPing() {
    stopPing();
    state.pingInterval = setInterval(() => {
        if (state.ws && state.ws.readyState === WebSocket.OPEN) {
            state.ws.send(JSON.stringify({ type: 'ping' }));
        }
    }, 15000);
}

function stopPing() {
    if (state.pingInterval) { clearInterval(state.pingInterval); state.pingInterval = null; }
}

// ─── Message Handler ──────────────────────────────────────────────────────────
function handleServerMessage(msg) {
    if (msg.type === 'pong') return;

    // Device registry update from server
    if (msg.type === 'device_list') {
        state.connectedDevices = msg.devices || [];
        renderDeviceList(state.connectedDevices);
        return;
    }

    // Sensor data / calibration status
    // Sync state controls and committed points across devices
    if (msg.type === 'control_set_mode') {
        const desktopModeInput = document.querySelector(`input[name="mode"][value="${msg.mode}"]`);
        const mobileModeInput = document.querySelector(`input[name="mobileMode"][value="${msg.mode}"]`);
        if (desktopModeInput) desktopModeInput.checked = true;
        if (mobileModeInput) mobileModeInput.checked = true;
        setMode(msg.mode);
        return;
    }
    if (msg.type === 'control_start') {
        if (!state.isTracking) {
            state.isTracking = true;
            setTrackingBtns(true);
            setStatus('Tracking');
        }
        return;
    }
    if (msg.type === 'control_stop') {
        if (state.isTracking) {
            stopTracking();
        }
        return;
    }
    if (msg.type === 'control_reset') {
        clearScene();
        setCalib(null);
        setStatus('Ready');
        setPos([0,0,0]);
        const rc = document.getElementById('readingsContainer');
        if (rc) rc.innerHTML = '<div class="table-empty">Waiting for sensor data…</div>';
        return;
    }
    if (msg.type === 'point_committed') {
        const displayOrientation = getBaselineAlignedOrientation(msg.orientation);
        updatePosition(msg.position, displayOrientation, msg.timestamp, { plotPoint: true });
        showToast('Point marked', false);
        return;
    }

    if (msg.status === 'calibrating') {
        const pct = Math.round((msg.progress || 0) * 100);
        setStatus(`Calibrating ${pct}%`);
        setCalib(false, `${pct}%`);
        setReferenceText('Calibrating');
    } else if (msg.status === 'ok') {
        state.latestServerOrientation = msg.orientation;
        state.latestServerTimestamp = msg.timestamp;
        const mode = getSelectedMode();
        const livePosition = mode === 'single'
            ? getLiveMarkerPreviewPosition(msg.orientation)
            : msg.position;
        const displayOrientation = mode === 'single'
            ? getBaselineAlignedOrientation(msg.orientation)
            : msg.orientation;

        updateLivePhoneHud(msg, livePosition);
        updatePosition(livePosition, displayOrientation, msg.timestamp, { plotPoint: mode !== 'single' });

        if (mode === 'single' && state.pendingMarkerCapture) {
            tryCommitPendingMarker(msg.orientation, msg.timestamp, displayOrientation);
        }
        setStatus('Tracking');
        setCalib(true);
        setBadgeActive();

        // Desktop: update chart from broadcast data
        if (!state.isMobile && msg.accel) {
            updateChart(msg.accel);
        }

        if (false && mode === 'single' && state.isTracking && state.isMobile) {
            stopTracking();
            showToast('🎯 Position captured!', false);
        }
    }
}

function getLiveMarkerPreviewPosition(orientation) {
    if (!Array.isArray(state.markerCursor)) return [0, 0, 0];
    getRelativeHeadingRadians(orientation);
    if (state.markerCount === 0) return [...state.markerCursor];

    const heading = getRelativeHeadingRadians(orientation);
    return [
        state.markerCursor[0] + Math.cos(heading) * MARKER_STEP_METERS,
        state.markerCursor[1] + Math.sin(heading) * MARKER_STEP_METERS,
        state.markerCursor[2]
    ];
}

function commitMarkedPositionFromHeading(orientation, timestamp) {
    const ts = Number(timestamp);
    if (
        Number.isFinite(ts) &&
        state.lastMarkerTimestamp !== null &&
        Math.abs(ts - state.lastMarkerTimestamp) < MARKER_BURST_SECONDS
    ) {
        return null;
    }

    let next = state.markerCursor ? [...state.markerCursor] : [0, 0, 0];

    if (state.markerCount > 0) {
        next = getLiveMarkerPreviewPosition(orientation);
    }

    state.markerCursor = next;
    state.markerCount += 1;
    state.lastMarkerTimestamp = Number.isFinite(ts) ? ts : Date.now() / 1000;
    return next;
}

function getRelativeHeadingRadians(orientation) {
    const heading = getHeadingRadiansFromOrientation(orientation);
    if (!Number.isFinite(heading)) return 0;
    if (state.markerBaselineHeading === null && Number.isFinite(heading)) {
        state.markerBaselineHeading = heading;
        setReferenceText('Origin set');
    }

    if (state.markerBaselineHeading === null) return 0;
    return normalizeRadians(heading - state.markerBaselineHeading);
}

function getBaselineAlignedOrientation(orientation) {
    if (
        state.markerBaselineHeading === null ||
        !Array.isArray(orientation) ||
        orientation.length !== 3
    ) {
        return orientation;
    }

    const c = Math.cos(-state.markerBaselineHeading);
    const s = Math.sin(-state.markerBaselineHeading);
    const yaw = [
        [c, -s, 0],
        [s, c, 0],
        [0, 0, 1]
    ];

    return yaw.map(row => [0, 1, 2].map(col => (
        row[0] * Number(orientation[0]?.[col] || 0) +
        row[1] * Number(orientation[1]?.[col] || 0) +
        row[2] * Number(orientation[2]?.[col] || 0)
    )));
}

function getHeadingRadiansFromOrientation(orientation) {
    if (!Array.isArray(orientation) || orientation.length !== 3) return NaN;

    const xAxisX = Number(orientation[0]?.[0]);
    const xAxisY = Number(orientation[1]?.[0]);
    if (!Number.isFinite(xAxisX) || !Number.isFinite(xAxisY)) return NaN;

    return Math.atan2(xAxisY, xAxisX);
}

function normalizeRadians(value) {
    return Math.atan2(Math.sin(value), Math.cos(value));
}

function updateLivePhoneHud(msg, displayPosition = msg.position) {
    if (state.isMobile) return;

    const deviceName = msg.device || 'Mobile Sensor';
    const pos = Array.isArray(displayPosition) ? displayPosition.map(Number) : [0, 0, 0];
    const timestamp = Number(msg.timestamp);

    if (state.livePhoneStart === null && Number.isFinite(timestamp)) {
        state.livePhoneStart = timestamp;
    }

    const elapsed = Number.isFinite(timestamp) && state.livePhoneStart !== null
        ? Math.max(0, timestamp - state.livePhoneStart)
        : 0;

    const heading = getHeadingFromOrientation(msg.orientation);

    const updates = {
        livePhoneName: deviceName,
        livePhonePosition: `${pos[0].toFixed(2)} / ${pos[1].toFixed(2)} / ${pos[2].toFixed(2)}`,
        livePhoneHeading: heading,
        livePhoneTime: `${elapsed.toFixed(1)}s`
    };

    Object.entries(updates).forEach(([id, value]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    });
}

function getHeadingFromOrientation(orientation) {
    if (!Array.isArray(orientation) || orientation.length !== 3) return '--';

    const heading = getRelativeHeadingRadians(orientation);
    if (!Number.isFinite(heading)) return '--';

    const degrees = (heading * 180 / Math.PI + 360) % 360;
    return `${Math.round(degrees)} deg`;
}

// ─── Device List Rendering ────────────────────────────────────────────────────
function renderDeviceList(devices) {
    const lists = [];
    if (!state.isMobile) lists.push(document.getElementById('deviceList'));
    else lists.push(document.getElementById('mobileDeviceList'));

    lists.forEach(container => {
        if (!container) return;
        container.innerHTML = '';

        if (!devices || devices.length === 0) {
            container.innerHTML = '<span class="device-chip offline">No devices</span>';
            return;
        }

        devices.forEach(dev => {
            const chip = document.createElement('span');
            const typeClass = dev.name?.toLowerCase().includes('mobile') ? 'mobile-sensor' : 'online';
            chip.className = `device-chip ${dev.connected ? typeClass : 'offline'}`;
            chip.textContent = dev.name || 'Unknown';
            chip.title = `${dev.name} — ${dev.connected ? 'Online' : 'Offline'}`;
            container.appendChild(chip);
        });
    });
}

// ─── Tracking Controls ────────────────────────────────────────────────────────
async function startTracking() {
    if (!state.sessionId) { showToast('❌ No session', true); return; }

    try {
        state.mode = getSelectedMode();
        if (state.isTracking && state.mode === 'single') {
            requestMarkerCapture();
            return;
        }

        if (state.isMobile && !window.isSecureContext) {
            showToast('❌ iPhone sensors need HTTPS. Use ngrok or a secure tunnel.', true);
            setStatus('HTTPS Required');
            return;
        }

        const permissions = [];
        if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
            permissions.push(DeviceMotionEvent.requestPermission());
        }
        if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
            permissions.push(DeviceOrientationEvent.requestPermission());
        }

        for (const perm of await Promise.all(permissions)) {
            if (perm !== 'granted') {
                showToast('❌ Sensor permission denied', true);
                return;
            }
        }

        if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
            connectWebSocket(state.isMobile ? 'Mobile Sensor' : 'Desktop Dashboard');
        }

        // Broadcast start command to sync state on desktop/mobile
        if (state.ws && state.ws.readyState === WebSocket.OPEN) {
            state.ws.send(JSON.stringify({ type: 'control_start' }));
        }

        state.isTracking = true;
        state.sensorEventsSeen = 0;
        state.pendingMarkerCapture = state.mode === 'single';
        setupDeviceOrientation();
        setupDeviceMotion();
        setTrackingBtns(true);
        setStatus('Tracking');
        flashConfirm();
        showToast('▶ Streaming active', false);

        if (state.isMobile) {
            setTimeout(() => {
                if (state.isTracking && state.sensorEventsSeen === 0) {
                    showToast('❌ No motion events. Check Safari motion access.', true);
                    setStatus('No Sensors');
                }
            }, 2500);
        }
    } catch (err) {
        console.error('[App] startTracking error:', err);
        showToast('❌ Sensor error', true);
    }
}

function requestMarkerCapture() {
    state.pendingMarkerCapture = true;
    updateTrackingButtonLabels();

    const marked = tryCommitPendingMarker(
        state.latestServerOrientation,
        state.latestServerTimestamp || Date.now() / 1000
    );
    if (!marked) showToast('Mark queued', false);
}

function tryCommitPendingMarker(orientation, timestamp, displayOrientation = null) {
    if (!state.pendingMarkerCapture || !orientation) return false;

    const markerPosition = commitMarkedPositionFromHeading(orientation, timestamp);
    if (!markerPosition) return false;

    const shownOrientation = displayOrientation || getBaselineAlignedOrientation(orientation);
    updatePosition(markerPosition, shownOrientation, timestamp, { plotPoint: true });
    state.pendingMarkerCapture = false;
    updateTrackingButtonLabels();
    showToast('Point marked', false);

    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({
            type: 'point_committed',
            position: markerPosition,
            orientation,
            timestamp
        }));
    }

    return true;
}

async function stopTracking() {
    state.isTracking = false;
    state.pendingMarkerCapture = false;
    setTrackingBtns(false);
    if (typeof ThreeRenderer !== 'undefined') ThreeRenderer.saveHistory?.();
    setStatus('Stopped');
    showToast('■ Stream stopped', false);

    // Broadcast stop command to sync other view
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({ type: 'control_stop' }));
    }
}

async function resetSession() {
    if (!state.sessionId) return;
    try {
        const res = await fetch(`/api/session/${state.sessionId}/reset`, { method: 'POST', headers: HEADERS });
        if (res.ok) {
            clearScene();
            setCalib(null);
            setStatus('Ready');
            setPos([0,0,0]);
            const rc = document.getElementById('readingsContainer');
            if (rc) rc.innerHTML = '<div class="table-empty">Waiting for sensor data…</div>';
            flashConfirm();
            showToast('↺ Session reset', false);

            // Broadcast reset to sync other view
            if (state.ws && state.ws.readyState === WebSocket.OPEN) {
                state.ws.send(JSON.stringify({ type: 'control_reset' }));
            }
        }
    } catch (err) {
        showToast('❌ Reset failed', true);
    }
}

function setMode(mode) {
    state.mode = mode;
    console.log('[App] Mode:', mode);
    updateTrackingButtonLabels();

    // Broadcast mode selection to sync other view
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({ type: 'control_set_mode', mode: mode }));
    }
}

function getSelectedMode() {
    const selector = state.isMobile ? 'input[name="mobileMode"]:checked' : 'input[name="mode"]:checked';
    const selected = document.querySelector(selector);
    state.mode = selected ? selected.value : state.mode;
    return state.mode;
}

// ─── Device Motion ────────────────────────────────────────────────────────────
function setupDeviceMotion() {
    if (state.motionListenerAttached) return;
    state.motionListenerAttached = true;

    window.addEventListener('devicemotion', (e) => {
        if (!state.isTracking || !state.ws || state.ws.readyState !== WebSocket.OPEN) return;
        const now = Date.now();
        if (now - state.lastUpdate < 50) return;
        state.lastUpdate = now;
        state.sensorEventsSeen += 1;

        const linearAcceleration = e.acceleration || {};
        const gravityAcceleration = e.accelerationIncludingGravity || {};
        const rotationRate = e.rotationRate || {};
        const hasLinearAcceleration = [linearAcceleration.x, linearAcceleration.y, linearAcceleration.z]
            .every(value => value !== null && value !== undefined);
        const accelSource = hasLinearAcceleration ? linearAcceleration : gravityAcceleration;

        const frame = {
            timestamp: now / 1000,
            accel: {
                x: accelSource.x ?? 0,
                y: accelSource.y ?? 0,
                z: accelSource.z ?? 0
            },
            accel_includes_gravity: !hasLinearAcceleration,
            gyro: {
                alpha: rotationRate.alpha || 0,
                beta:  rotationRate.beta  || 0,
                gamma: rotationRate.gamma || 0
            },
            orientation: state.latestOrientation || {}
        };

        state.ws.send(JSON.stringify(frame));

        // Local chart on desktop (shouldn't happen since sensor is on mobile, but just in case)
        if (!state.isMobile) updateChart(frame.accel);
    }, false);
}

function setupDeviceOrientation() {
    if (state.orientationListenerAttached) return;
    state.orientationListenerAttached = true;

    window.addEventListener('deviceorientation', (e) => {
        state.latestOrientation = {
            alpha: e.alpha ?? 0,
            beta: e.beta ?? 0,
            gamma: e.gamma ?? 0,
            absolute: Boolean(e.absolute)
        };
    }, true);
}

// ─── Chart ────────────────────────────────────────────────────────────────────
function initChart() {
    const ctx = document.getElementById('accelChart');
    if (!ctx) return;

    state.chart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: [],
            datasets: [
                { label: 'X', data: [], borderColor: COLORS.x, backgroundColor: COLORS.x+'12', tension: 0.4, borderWidth: 2, pointRadius: 0 },
                { label: 'Y', data: [], borderColor: COLORS.y, backgroundColor: COLORS.y+'12', tension: 0.4, borderWidth: 2, pointRadius: 0 },
                { label: 'Z', data: [], borderColor: COLORS.z, backgroundColor: COLORS.z+'12', tension: 0.4, borderWidth: 2, pointRadius: 0 }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false, animation: false,
            scales: {
                x: { display: false },
                y: { grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#64748b', font: { size: 10 } }, min: -15, max: 15 }
            },
            plugins: {
                legend: { labels: { color: '#94a3b8', boxWidth: 10, font: { family: 'Outfit', size: 11 } } }
            }
        }
    });
}

function updateChart(accel) {
    if (!state.chart) return;
    const sample = Array.isArray(accel)
        ? { x: accel[0], y: accel[1], z: accel[2] }
        : (accel || {});
    const max = 40;
    state.accelData.x.push(Number(sample.x) || 0);
    state.accelData.y.push(Number(sample.y) || 0);
    state.accelData.z.push(Number(sample.z) || 0);
    if (state.accelData.x.length > max) {
        state.accelData.x.shift(); state.accelData.y.shift(); state.accelData.z.shift();
    }
    const len = state.accelData.x.length;
    state.chart.data.labels             = Array.from({length: len}, (_,i) => i);
    state.chart.data.datasets[0].data   = state.accelData.x;
    state.chart.data.datasets[1].data   = state.accelData.y;
    state.chart.data.datasets[2].data   = state.accelData.z;
    state.chart.update('none');
}

// ─── Position ─────────────────────────────────────────────────────────────────
function updatePosition(pos, orientation, timestamp = Date.now() / 1000, options = {}) {
    if (!Array.isArray(pos) || pos.length < 3) return;
    const plotPoint = options.plotPoint !== false;
    const nextPos = pos.slice(0, 3).map(Number);
    if (nextPos.some(value => !Number.isFinite(value))) return;

    setPos(nextPos);

    if (typeof ThreeRenderer !== 'undefined') {
        const scenePosition = ThreeRenderer.sensorToSceneVector
            ? ThreeRenderer.sensorToSceneVector(nextPos)
            : new THREE.Vector3(nextPos[0], nextPos[1], nextPos[2]);
        const sceneOrientation = ThreeRenderer.sensorToSceneOrientation
            ? ThreeRenderer.sensorToSceneOrientation(orientation)
            : orientation;

        ThreeRenderer.updateLiveCamera?.(scenePosition, sceneOrientation);

        const last = state.lastPlottedPosition;
        const dx = last ? nextPos[0] - last[0] : Infinity;
        const dy = last ? nextPos[1] - last[1] : Infinity;
        const dz = last ? nextPos[2] - last[2] : Infinity;
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

        if (plotPoint && (!last || distance > 0.001)) {
            ThreeRenderer.addPoint(scenePosition.clone(), timestamp);
            state.lastPlottedPosition = nextPos;
            updateTimelineControls(ThreeRenderer.getPointCount?.() || 0, timestamp);
        }
    }

    // Update point count on both views
    const pts = typeof ThreeRenderer !== 'undefined' ? (ThreeRenderer.getPointCount?.() || 0) : 0;
    ['pointCount', 'mobilePointCount'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = pts;
    });
    const histEl = document.getElementById('historyDepth');
    if (histEl) histEl.textContent = typeof ThreeRenderer !== 'undefined' ? (ThreeRenderer.getHistoryDepth?.() || 0) : 0;
}

function updateTimelineControls(pointCount, timestamp) {
    const slider = document.getElementById('timelineSlider');
    const mobileSlider = document.getElementById('mobileTimelineSlider');
    const currentIndex = Math.max(0, pointCount - 1);

    if (pointCount === 0) {
        state.timelineStart = null;
        [slider, mobileSlider].forEach(el => {
            if (!el) return;
            el.max = '0';
            el.value = '0';
            el.disabled = true;
        });
        setTimelineTime(0);
        return;
    }

    if (state.timelineStart === null && Number.isFinite(timestamp)) {
        state.timelineStart = timestamp;
    }

    [slider, mobileSlider].forEach(el => {
        if (!el) return;
        el.max = String(currentIndex);
        el.value = String(currentIndex);
        el.disabled = pointCount === 0;
    });

    setTimelineTime(currentIndex);
}

function setTimelineTime(index) {
    const timestamp = typeof ThreeRenderer !== 'undefined' ? ThreeRenderer.getTimestamp?.(index) : null;
    const elapsed = timestamp !== null && state.timelineStart !== null
        ? Math.max(0, timestamp - state.timelineStart)
        : 0;
    const label = `${elapsed.toFixed(1)}s`;

    ['timelineTime', 'mobileTimelineTime'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = label;
    });
}

// ─── Export ───────────────────────────────────────────────────────────────────
async function exportModel() {
    if (!state.sessionId) { showToast('❌ No session', true); return; }
    try {
        const format  = document.getElementById('exportFormat').value;
        const incLine = document.getElementById('includeLine').checked;
        const incSph  = document.getElementById('includeSpheres').checked;

        showToast('⏳ Generating model…', false);

        const res  = await fetch(`/api/session/${state.sessionId}/export`, {
            method: 'POST', headers: HEADERS,
            body: JSON.stringify({ format, include_line: incLine, include_spheres: incSph })
        });
        const data = await res.json();

        if (data.success) {
            showToast(`✅ Exported ${data.vertex_count} vertices`, false);
            const fname = data.filepath.split(/[/\\]/).pop();
            setTimeout(() => downloadModel(fname), 600);
        } else {
            showToast('❌ ' + data.error, true);
        }
    } catch (err) {
        showToast('❌ Export failed', true);
    }
}

function downloadModel(filename) {
    if (!state.sessionId) return;
    const a = document.createElement('a');
    a.href     = `/api/session/${state.sessionId}/download/${filename}`;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

// ─── Fetch readings (desktop, polled) ─────────────────────────────────────────
async function fetchReadings() {
    if (!state.sessionId || state.isMobile) return;
    try {
        const res  = await fetch(`/api/session/${state.sessionId}/readings?limit=10`, { headers: HEADERS });
        const data = await res.json();
        if (!data.success || data.count === 0) return;

        const container = document.getElementById('readingsContainer');
        if (!container) return;
        container.innerHTML = '';

        data.readings.slice(-10).reverse().forEach(r => {
            const row = document.createElement('div');
            row.className = 'table-row';
            const a = r.acceleration, g = r.gyro, p = r.position;
            row.innerHTML = `
                <div class="table-cell">${(+r.timestamp).toFixed(1)}s</div>
                <div class="table-cell">${a[0].toFixed(1)}, ${a[1].toFixed(1)}, ${a[2].toFixed(1)}</div>
                <div class="table-cell">${g[0].toFixed(0)}, ${g[1].toFixed(0)}, ${g[2].toFixed(0)}</div>
                <div class="table-cell coord-mono">${p ? `${p[0].toFixed(2)}, ${p[1].toFixed(2)}, ${p[2].toFixed(2)}` : 'N/A'}</div>
            `;
            container.appendChild(row);
        });

        // Also update chart from readings (fallback when sensor data isn't reaching desktop directly)
        if (data.readings.length > 0) {
            const last = data.readings[data.readings.length - 1];
            if (last.acceleration) updateChart({ x: last.acceleration[0], y: last.acceleration[1], z: last.acceleration[2] });
        }
    } catch (err) {
        console.warn('[App] fetchReadings error:', err);
    }
}

setInterval(() => {
    if (state.sessionId && !state.isMobile) fetchReadings();
}, 800);

// ─── 3D viewer controls ───────────────────────────────────────────────────────
function undo3D() {
    if (typeof ThreeRenderer === 'undefined') return;
    ThreeRenderer.undo?.();
    showToast('↶ Undo', false);
}
function redo3D() {
    if (typeof ThreeRenderer === 'undefined') return;
    ThreeRenderer.redo?.();
    showToast('↷ Redo', false);
}
function setViewerMode(mode) {
    if (typeof ThreeRenderer === 'undefined') return;
    ThreeRenderer.setControlMode?.(mode);
    updateFollowButtons(false);
    document.querySelectorAll('[data-viewer-mode]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.viewerMode === mode);
    });
}
function setViewerFollow(enabled = true) {
    if (typeof ThreeRenderer === 'undefined') return;
    ThreeRenderer.setFollowMode?.(enabled);
    updateFollowButtons(enabled);
    if (enabled) {
        document.querySelectorAll('[data-viewer-mode]').forEach(btn => btn.classList.remove('is-active'));
    }
}
function updateFollowButtons(enabled) {
    document.querySelectorAll('[data-viewer-follow]').forEach(btn => {
        btn.classList.toggle('is-active', Boolean(enabled));
    });
}
function zoomViewer(direction) {
    if (typeof ThreeRenderer === 'undefined') return;
    updateFollowButtons(false);
    if (direction === 'in') ThreeRenderer.zoomIn?.();
    else ThreeRenderer.zoomOut?.();
}
function fitViewer() {
    if (typeof ThreeRenderer === 'undefined') return;
    updateFollowButtons(false);
    ThreeRenderer.fitToScene?.();
    showToast('View fitted', false);
}
function topView() {
    if (typeof ThreeRenderer === 'undefined') return;
    updateFollowButtons(false);
    ThreeRenderer.topDownView?.();
    showToast('Top view', false);
}
function scrubTimeline(value) {
    if (typeof ThreeRenderer === 'undefined') return;
    stopTimelinePlayback();
    const index = Number(value) || 0;
    ThreeRenderer.setPlaybackIndex?.(index);
    syncTimelineSliders(index);
    setTimelineTime(index);
}
function syncTimelineSliders(index) {
    ['timelineSlider', 'mobileTimelineSlider'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = String(index);
    });
}
function toggleTimelinePlayback() {
    if (state.playbackTimer) {
        stopTimelinePlayback();
        return;
    }

    const slider = document.getElementById(state.isMobile ? 'mobileTimelineSlider' : 'timelineSlider')
        || document.getElementById('timelineSlider')
        || document.getElementById('mobileTimelineSlider');
    if (!slider || Number(slider.max) <= 0) return;

    setPlaybackButtons(true);
    state.playbackTimer = setInterval(() => {
        const max = Number(slider.max) || 0;
        let next = (Number(slider.value) || 0) + 1;
        if (next > max) next = 0;
        ThreeRenderer.setPlaybackIndex?.(next);
        syncTimelineSliders(next);
        setTimelineTime(next);
    }, 120);
}
function stopTimelinePlayback() {
    if (state.playbackTimer) {
        clearInterval(state.playbackTimer);
        state.playbackTimer = null;
    }
    setPlaybackButtons(false);
}
function setPlaybackButtons(isPlaying) {
    ['timelinePlayBtn', 'mobileTimelinePlayBtn'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = isPlaying ? 'Pause' : 'Play';
    });
}
function clearViewer3D() {
    if (typeof ThreeRenderer === 'undefined') return;
    if (!confirm('Clear the 3D scene?')) return;
    stopTimelinePlayback();
    ThreeRenderer.clearAll?.();
    state.lastPlottedPosition = null;
    resetMarkerPath();
    updateTimelineControls(0, 0);
    ['clearBtn', 'mobileClearBtn'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.disabled = true;
    });
    showToast('✕ Scene cleared', false);
}
function updateVisualization() {
    if (typeof ThreeRenderer === 'undefined') return;
    ThreeRenderer.toggleLineVisibility?.(document.getElementById('showLine')?.checked);
    ThreeRenderer.togglePointsVisibility?.(document.getElementById('showSpheres')?.checked);
    ThreeRenderer.toggleGridVisibility?.(document.getElementById('showGrid')?.checked);
}
function resetCamera() {
    if (typeof ThreeRenderer === 'undefined') return;
    updateFollowButtons(false);
    ThreeRenderer.resetCamera?.();
    showToast('⟳ Camera reset', false);
}
function clearScene() {
    stopTimelinePlayback();
    if (typeof ThreeRenderer !== 'undefined') {
        ThreeRenderer.clearAll?.();
        ThreeRenderer.resetCamera?.();
    }
    state.lastPlottedPosition = null;
    resetMarkerPath();
    state.timelineStart = null;
    state.livePhoneStart = null;
    updateTimelineControls(0, 0);
}

// ─── UI helpers ───────────────────────────────────────────────────────────────
function resetMarkerPath() {
    state.markerCursor = [0, 0, 0];
    state.markerCount = 0;
    state.markerBaselineHeading = null;
    state.pendingMarkerCapture = false;
    state.lastMarkerTimestamp = null;
    state.latestServerOrientation = null;
    state.latestServerTimestamp = null;
    setReferenceText('Waiting');
    updateTrackingButtonLabels();
}

function setStatus(status) {
    // Map status → CSS class
    const cls = status === 'Tracking'        ? 'text-success status-active'
              : status === 'Stopped'         ? 'text-danger  status-error'
              : status.startsWith('Calib')   ? 'text-warning status-calib'
              : status === 'Connected'       ? 'text-info'
              : status === 'Disconnected'    ? 'text-danger'
              : '';

    ['statusText', 'mobileStatusText'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = status;
        const baseClass = id === 'mobileStatusText' ? 'status-tile-value' : 'tele-value';
        el.className   = `${baseClass} ${cls}`.trim();
    });
}

function setCalib(ok, label) {
    const text = ok === true ? 'Yes ✓' : ok === false ? (label || 'In Progress') : 'Pending';
    const cls  = ok === true ? 'badge-calibrated-true' : ok === false ? 'badge-calibrated-false' : '';

    ['calibratedText', 'mobileCalibText'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = text;
        const baseClass = id === 'mobileCalibText' ? 'status-tile-value' : 'tele-value';
        el.className   = `${baseClass} ${cls}`.trim();
    });
}

function setPos(pos) {
    const str = `${pos[0].toFixed(2)} · ${pos[1].toFixed(2)} · ${pos[2].toFixed(2)}`;
    ['positionText', 'mobilePosText'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = str;
    });
}

function setReferenceText(text) {
    ['livePhoneReference', 'mobileReferenceText'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    });
}

function enableControls(isSynced) {
    const btns = ['startBtn', 'resetBtn', 'mobileStartBtn', 'mobileResetBtn'];
    btns.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.disabled = false;
    });
    ['exportBtn', 'clearBtn', 'mobileClearBtn'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.disabled = true;
    });
    ['stopBtn', 'mobileStopBtn', 'undoBtn', 'redoBtn'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.disabled = true;
    });
}

function setTrackingBtns(isTracking) {
    const starts = ['startBtn', 'mobileStartBtn'];
    const stops  = ['stopBtn',  'mobileStopBtn'];
    const singleMode = getSelectedMode() === 'single';

    starts.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.disabled = isTracking && !singleMode;
    });
    stops.forEach(id  => { const el = document.getElementById(id); if (el) el.disabled = !isTracking; });
    updateTrackingButtonLabels();

    // Enable export/clear when data flows
    if (isTracking) {
        ['exportBtn', 'clearBtn', 'mobileClearBtn', 'undoBtn'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.disabled = false;
        });
    }
}

function updateTrackingButtonLabels() {
    const singleMode = getSelectedMode() === 'single';
    const label = state.isTracking && singleMode
        ? (state.pendingMarkerCapture ? 'Marking...' : 'Mark Point')
        : 'Start Streaming';
    const subLabel = state.isTracking && singleMode
        ? 'Tap after moving to save'
        : 'Tap to send sensors';

    [
        { id: 'startBtn', text: label },
        { id: 'mobileStartBtn', text: label, subText: subLabel }
    ].forEach(({ id, text, subText }) => {
        const el = document.getElementById(id);
        if (!el) return;
        const labelEl = el.querySelector('.action-label');
        const subEl = el.querySelector('.action-sub');
        if (labelEl) labelEl.textContent = text;
        else el.textContent = text;
        if (subEl) subEl.textContent = subText;
    });
}

function setBadgeActive() {
    const b = document.getElementById('liveBadge');
    if (b) b.classList.remove('inactive');
}
function setBadgeInactive() {
    const b = document.getElementById('liveBadge');
    if (b) b.classList.add('inactive');
}

function flashConfirm() {
    // Visual "action confirmed" flash on key elements
    const targets = state.isMobile
        ? [document.getElementById('mobileStartBtn')]
        : [document.querySelector('.control-panel')];
    targets.forEach(el => {
        if (!el) return;
        el.classList.remove('confirm-flash');
        void el.offsetWidth; // reflow
        el.classList.add('confirm-flash');
    });
}

// ─── Toast ────────────────────────────────────────────────────────────────────
function showToast(message, isError = false) {
    let toast = document.getElementById('_toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = '_toast';
        Object.assign(toast.style, {
            position: 'fixed', bottom: '28px', left: '50%',
            transform: 'translateX(-50%)',
            padding: '12px 22px', borderRadius: '10px',
            fontSize: '0.88em', color: '#fff', zIndex: '99999',
            transition: 'all 0.35s cubic-bezier(0.175,0.885,0.32,1.275)',
            pointerEvents: 'none', maxWidth: '90vw', textAlign: 'center',
            fontFamily: 'Outfit, sans-serif', fontWeight: '600',
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)'
        });
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.background    = isError ? 'rgba(239,68,68,0.92)' : 'rgba(30,38,60,0.95)';
    toast.style.backdropFilter = 'blur(12px)';
    toast.style.border         = isError
        ? '1px solid rgba(239,68,68,0.4)'
        : '1px solid rgba(99,102,241,0.3)';
    toast.style.opacity   = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';

    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
        toast.style.opacity   = '0';
        toast.style.transform = 'translateX(-50%) translateY(8px)';
    }, 3000);
}

function showError(msg)   { showToast('❌ ' + msg, true);  }
function showSuccess(msg) { showToast('✨ ' + msg, false); }
