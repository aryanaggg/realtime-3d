/**
 * 3D Renderer Module - Handles Three.js visualization
 * Features: Real-time point rendering, undo/redo, camera controls
 */

let ThreeRenderer = {
    // Three.js objects
    scene: null,
    camera: null,
    renderer: null,
    target: null,
    controlMode: 'orbit',
    followLiveView: false,
    
    // Visualization objects
    points: [],
    lineGeometry: null,
    line: null,
    spheres: [],
    rings: [],
    timestamps: [],
    playbackIndex: null,
    liveCamera: null,
    originMarker: null,
    
    // History for undo/redo
    history: [],
    historyIndex: -1,
    MAX_HISTORY: 50,
    
    // Configuration
    config: {
        pointColor: 0x6366f1,
        lineColor: 0x6366f1,
        sphereColor: 0x10b981,
        gridColor: 0x334155,
        pointSize: 0.025,
        lineWidth: 0.01,
        minZoom: 0.12,
        maxZoom: 10
    },
    
    /**
     * Initialize Three.js scene
     */
    init(containerId) {
        const container = document.getElementById(containerId || 'viewer3D');
        if (!container) return;
        this._containerId = containerId || 'viewer3D';
        
        // Scene setup
        this.scene = new THREE.Scene();
        this.scene.background = null; // Transparent background to show container gradient
        
        // Camera
        let width = container.clientWidth;
        let height = container.clientHeight;
        if (!width || !height) {
            width = window.innerWidth || 300;
            height = window.innerHeight ? (window.innerHeight * 0.45) : 300;
        }
        this.camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
        this.camera.position.set(0.5, 0.5, 0.5);
        this.target = new THREE.Vector3(0, 0, 0);
        this.camera.lookAt(this.target);
        
        // Renderer
        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.renderer.setSize(width, height);
        this.renderer.setPixelRatio(window.devicePixelRatio);
        container.appendChild(this.renderer.domElement);
        
        // Controls
        this.setupControls();
        
        // Scene elements
        this.addGrid();
        this.addAxesHelper();
        this.addLighting();
        
        // Initialize history
        this.saveHistory();
        
        // Handle resize
        window.addEventListener('resize', () => this.onWindowResize());
        
        // Animation loop
        this.animate();
        
        console.log('3D Renderer initialized');
    },
    
    /**
     * Setup camera controls (mouse interaction)
     */
    setupControls() {
        const canvas = this.renderer.domElement;
        
        let isDragging = false;
        let previousMousePosition = { x: 0, y: 0 };
        let previousTouchDistance = 0;
        let previousTouchCenter = null;
        
        canvas.addEventListener('mousedown', (e) => {
            isDragging = true;
            previousMousePosition = { x: e.clientX, y: e.clientY };
        });
        
        canvas.addEventListener('mousemove', (e) => {
            if (!isDragging) return;
            
            const deltaX = e.clientX - previousMousePosition.x;
            const deltaY = e.clientY - previousMousePosition.y;

            this.setFollowMode(false);
            
            if (e.buttons === 2 || this.controlMode === 'pan') {
                this.pan(deltaX, deltaY);
            } else if (e.buttons === 1) {
                this.orbit(deltaX, deltaY);
            }
            
            previousMousePosition = { x: e.clientX, y: e.clientY };
        });
        
        canvas.addEventListener('mouseup', () => {
            isDragging = false;
        });
        
        // Scroll to zoom
        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            this.setFollowMode(false);
            this.zoom(e.deltaY > 0 ? 1 : -1);
        }, { passive: false });

        // Touch support: one finger follows selected mode, two fingers pan + pinch zoom.
        canvas.addEventListener('touchstart', (e) => {
            e.preventDefault();
            if (e.touches.length === 1) {
                isDragging = true;
                previousMousePosition = { x: e.touches[0].clientX, y: e.touches[0].clientY };
                previousTouchDistance = 0;
                previousTouchCenter = null;
            } else if (e.touches.length === 2) {
                isDragging = false;
                previousTouchDistance = this.getTouchDistance(e.touches);
                previousTouchCenter = this.getTouchCenter(e.touches);
            }
        }, { passive: false });

        canvas.addEventListener('touchmove', (e) => {
            e.preventDefault();
            if (e.touches.length === 1 && isDragging) {
                const deltaX = e.touches[0].clientX - previousMousePosition.x;
                const deltaY = e.touches[0].clientY - previousMousePosition.y;
                this.setFollowMode(false);
                if (this.controlMode === 'pan') {
                    this.pan(deltaX, deltaY);
                } else {
                    this.orbit(deltaX, deltaY);
                }
                previousMousePosition = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            } else if (e.touches.length === 2) {
                const distance = this.getTouchDistance(e.touches);
                const center = this.getTouchCenter(e.touches);
                this.setFollowMode(false);
                if (previousTouchDistance) {
                    this.zoom(distance > previousTouchDistance ? -1 : 1, 0.045);
                }
                if (previousTouchCenter) {
                    this.pan(center.x - previousTouchCenter.x, center.y - previousTouchCenter.y);
                }
                previousTouchDistance = distance;
                previousTouchCenter = center;
            }
        }, { passive: false });

        canvas.addEventListener('touchend', () => {
            isDragging = false;
            previousTouchDistance = 0;
            previousTouchCenter = null;
        }, { passive: true });
        
        // Right-click menu suppression
        canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    },

    getTouchDistance(touches) {
        const dx = touches[0].clientX - touches[1].clientX;
        const dy = touches[0].clientY - touches[1].clientY;
        return Math.sqrt(dx * dx + dy * dy);
    },

    getTouchCenter(touches) {
        return {
            x: (touches[0].clientX + touches[1].clientX) / 2,
            y: (touches[0].clientY + touches[1].clientY) / 2
        };
    },

    orbit(deltaX, deltaY) {
        const offset = this.camera.position.clone().sub(this.target);
        const yaw = -deltaX * 0.006;
        const pitch = -deltaY * 0.006;
        const right = new THREE.Vector3().crossVectors(this.camera.up, offset).normalize();

        offset.applyAxisAngle(this.camera.up, yaw);
        offset.applyAxisAngle(right, pitch);
        this.camera.position.copy(this.target).add(offset);
        this.camera.lookAt(this.target);
    },

    pan(deltaX, deltaY) {
        const distance = this.camera.position.distanceTo(this.target);
        const panScale = Math.max(0.0015, distance * 0.0015);
        const forward = this.target.clone().sub(this.camera.position).normalize();
        const right = new THREE.Vector3().crossVectors(forward, this.camera.up).normalize();
        const up = new THREE.Vector3().crossVectors(right, forward).normalize();
        const movement = right.multiplyScalar(-deltaX * panScale).add(up.multiplyScalar(deltaY * panScale));

        this.camera.position.add(movement);
        this.target.add(movement);
        this.camera.lookAt(this.target);
    },

    zoom(direction, step = 0.08) {
        const offset = this.camera.position.clone().sub(this.target);
        const distance = offset.length();
        const nextDistance = THREE.MathUtils.clamp(
            distance * (direction > 0 ? 1 + step : 1 - step),
            this.config.minZoom,
            this.config.maxZoom
        );

        offset.setLength(nextDistance);
        this.camera.position.copy(this.target).add(offset);
        this.camera.lookAt(this.target);
    },
    
    /**
     * Add grid to scene
     */
    addGrid() {
        const gridHelper = new THREE.GridHelper(2, 20, this.config.gridColor, this.config.gridColor);
        gridHelper.position.y = -0.5;
        this.scene.add(gridHelper);
        this.grid = gridHelper;
    },
    
    /**
     * Add coordinate axes
     */
    addAxesHelper() {
        const axesHelper = new THREE.AxesHelper(0.3);
        this.scene.add(axesHelper);
    },
    
    /**
     * Add lighting to scene
     */
    addLighting() {
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
        this.scene.add(ambientLight);
        
        const directionalLight = new THREE.DirectionalLight(0xffffff, 0.6);
        directionalLight.position.set(10, 10, 5);
        this.scene.add(directionalLight);
    },

    sensorToSceneVector(position) {
        const x = Array.isArray(position) ? position[0] : position.x;
        const y = Array.isArray(position) ? position[1] : position.y;
        const z = Array.isArray(position) ? position[2] : position.z;
        return new THREE.Vector3(x, z, -y);
    },

    sensorToSceneOrientation(orientation) {
        if (!Array.isArray(orientation) || orientation.length !== 3) return orientation;

        const m = new THREE.Matrix3().set(
            1, 0, 0,
            0, 0, 1,
            0, -1, 0
        );
        const mInverse = m.clone().transpose();
        const sensorMatrix = new THREE.Matrix3().set(
            orientation[0][0], orientation[0][1], orientation[0][2],
            orientation[1][0], orientation[1][1], orientation[1][2],
            orientation[2][0], orientation[2][1], orientation[2][2]
        );
        const sceneMatrix = m.clone().multiply(sensorMatrix).multiply(mInverse);
        const e = sceneMatrix.elements;

        return [
            [e[0], e[3], e[6]],
            [e[1], e[4], e[7]],
            [e[2], e[5], e[8]]
        ];
    },

    createOriginMarker() {
        const geometry = new THREE.SphereGeometry(this.config.pointSize * 1.35, 16, 16);
        const material = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: 0x10b981,
            emissiveIntensity: 0.35
        });
        this.originMarker = new THREE.Mesh(geometry, material);
        this.originMarker.position.set(0, 0, 0);
        this.scene.add(this.originMarker);
    },

    createLiveCamera() {
        const group = new THREE.Group();

        const body = new THREE.Mesh(
            new THREE.BoxGeometry(0.055, 0.09, 0.015),
            new THREE.MeshStandardMaterial({
                color: 0x0f172a,
                emissive: 0x1d4ed8,
                emissiveIntensity: 0.2,
                metalness: 0.25,
                roughness: 0.35
            })
        );
        group.add(body);

        const lens = new THREE.Mesh(
            new THREE.CylinderGeometry(0.012, 0.012, 0.01, 16),
            new THREE.MeshStandardMaterial({
                color: 0x38bdf8,
                emissive: 0x38bdf8,
                emissiveIntensity: 0.45
            })
        );
        lens.rotation.x = Math.PI / 2;
        lens.position.z = 0.013;
        group.add(lens);

        const pointer = new THREE.ArrowHelper(
            new THREE.Vector3(0, 0, 1),
            new THREE.Vector3(0, 0, 0.018),
            0.08,
            0x22c55e,
            0.025,
            0.014
        );
        group.add(pointer);

        this.liveCamera = group;
        this.scene.add(group);
    },

    updateLiveCamera(position, orientation) {
        if (!this.originMarker) this.createOriginMarker();
        if (!this.liveCamera) this.createLiveCamera();

        this.scene.rotation.set(0, 0, 0);
        this.liveCamera.position.copy(position);

        if (Array.isArray(orientation) && orientation.length === 3) {
            const matrix = new THREE.Matrix4();
            matrix.set(
                orientation[0][0], orientation[0][1], orientation[0][2], 0,
                orientation[1][0], orientation[1][1], orientation[1][2], 0,
                orientation[2][0], orientation[2][1], orientation[2][2], 0,
                0, 0, 0, 1
            );
            this.liveCamera.quaternion.setFromRotationMatrix(matrix);
        }

        if (this.followLiveView) {
            this.updateFollowView();
        }
    },

    updateFollowView() {
        if (!this.liveCamera || !this.target) return;

        const phonePosition = this.liveCamera.position.clone();
        const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.liveCamera.quaternion).normalize();
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.liveCamera.quaternion).normalize();
        const viewTarget = phonePosition.clone().add(forward.clone().multiplyScalar(0.55));
        const desiredPosition = phonePosition
            .clone()
            .add(forward.clone().multiplyScalar(-0.42))
            .add(up.clone().multiplyScalar(0.16));

        this.camera.position.lerp(desiredPosition, 0.35);
        this.target.lerp(viewTarget, 0.35);
        this.camera.lookAt(this.target);
    },
    
    /**
     * Add point to visualization
     */
    addPoint(position, timestamp = Date.now() / 1000) {
        const geometry = new THREE.SphereGeometry(this.config.pointSize, 8, 8);
        const material = new THREE.MeshStandardMaterial({ 
            color: this.config.pointColor,
            emissive: this.config.pointColor,
            emissiveIntensity: 0.2
        });
        const sphere = new THREE.Mesh(geometry, material);
        sphere.position.copy(position);
        
        // Respect current visibility of markers
        const showSpheresCheckbox = document.getElementById('showSpheres');
        const showSpheres = showSpheresCheckbox ? showSpheresCheckbox.checked : true;
        sphere.visible = showSpheres;

        const ringGeometry = new THREE.TorusGeometry(this.config.pointSize * 1.9, 0.0025, 8, 24);
        const ringMaterial = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.82
        });
        const ring = new THREE.Mesh(ringGeometry, ringMaterial);
        ring.position.copy(position);
        ring.visible = showSpheres;
        
        this.scene.add(sphere);
        this.scene.add(ring);
        this.points.push(sphere);
        this.rings.push(ring);
        this.timestamps.push(timestamp);

        // Stop preview rotation from skewing the real capture path.
        this.scene.rotation.set(0, 0, 0);
        
        // Update line
        if (this.playbackIndex !== null) {
            this.playbackIndex = this.points.length - 1;
        }
        this.applyPlaybackVisibility();
        this.updateLine();
        
        // Update display
        this.updateStats();
        
        // Throttle history saving in continuous mode (only every 10 points or if it's the first)
        if (this.points.length === 1 || this.points.length % 10 === 0) {
            this.saveHistory();
        }
    },
    
    /**
     * Update path line geometry
     */
    updateLine() {
        // Remove old line
        if (this.line) {
            this.scene.remove(this.line);
            this.line = null;
        }
        
        const visiblePoints = this.points.filter((_, index) => (
            this.playbackIndex === null || index <= this.playbackIndex
        ));

        if (visiblePoints.length < 2) return;
        
        // Create line from points
        const positions = [];
        visiblePoints.forEach(sphere => {
            positions.push(sphere.position.x, sphere.position.y, sphere.position.z);
        });
        
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
        
        const material = new THREE.LineBasicMaterial({ 
            color: this.config.lineColor,
            linewidth: 2
        });
        
        this.line = new THREE.Line(geometry, material);
        const showLineCheckbox = document.getElementById('showLine');
        // Default to true if checkbox is missing (e.g. on mobile HUD)
        this.line.visible = showLineCheckbox ? showLineCheckbox.checked : true;
        this.scene.add(this.line);
    },

    setControlMode(mode) {
        this.setFollowMode(false);
        this.controlMode = mode === 'pan' ? 'pan' : 'orbit';
        const canvas = this.renderer?.domElement;
        if (canvas) {
            canvas.style.cursor = this.controlMode === 'pan' ? 'grab' : 'move';
        }
    },

    zoomIn() {
        this.setFollowMode(false);
        this.zoom(-1, 0.12);
    },

    zoomOut() {
        this.setFollowMode(false);
        this.zoom(1, 0.12);
    },

    fitToScene() {
        this.setFollowMode(false);
        const objects = [...this.points, ...this.rings];
        if (this.liveCamera) objects.push(this.liveCamera);
        if (this.originMarker) objects.push(this.originMarker);

        if (objects.length === 0) {
            this.resetCamera();
            return;
        }

        const box = new THREE.Box3();
        objects.forEach(object => box.expandByObject(object));
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const radius = Math.max(size.x, size.y, size.z, 0.2);
        const distance = radius / Math.tan((this.camera.fov * Math.PI / 180) / 2);

        this.target.copy(center);
        this.camera.position.copy(center).add(new THREE.Vector3(distance * 0.65, distance * 0.65, distance * 0.9));
        this.camera.lookAt(this.target);
    },

    topDownView() {
        this.setFollowMode(false);
        const objects = [...this.points, ...this.rings];
        if (this.liveCamera) objects.push(this.liveCamera);

        const box = new THREE.Box3();
        if (objects.length > 0) {
            objects.forEach(object => box.expandByObject(object));
        } else {
            box.setFromCenterAndSize(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 1, 1));
        }

        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const distance = Math.max(size.x, size.z, 0.5) * 1.8;

        this.target.copy(center);
        this.camera.up.set(0, 0, -1);
        this.camera.position.set(center.x, center.y + distance, center.z);
        this.camera.lookAt(this.target);
    },

    setFollowMode(enabled) {
        this.followLiveView = Boolean(enabled);
        document.querySelectorAll('[data-viewer-follow]').forEach(btn => {
            btn.classList.toggle('is-active', this.followLiveView);
        });
        if (this.followLiveView) {
            this.updateFollowView();
        }
    },

    setPlaybackIndex(index) {
        if (this.points.length === 0) {
            this.playbackIndex = null;
            return;
        }

        const clamped = Math.max(0, Math.min(index, this.points.length - 1));
        this.playbackIndex = clamped;
        this.applyPlaybackVisibility();
        this.updateLine();
    },

    showFullTimeline() {
        this.playbackIndex = null;
        this.applyPlaybackVisibility();
        this.updateLine();
    },

    applyPlaybackVisibility() {
        const showSpheresCheckbox = document.getElementById('showSpheres');
        const showMarkers = showSpheresCheckbox ? showSpheresCheckbox.checked : true;

        this.points.forEach((point, index) => {
            const visible = this.playbackIndex === null || index <= this.playbackIndex;
            point.visible = visible && showMarkers;
        });
        this.rings.forEach((ring, index) => {
            const visible = this.playbackIndex === null || index <= this.playbackIndex;
            ring.visible = visible && showMarkers;
        });
    },

    getTimestamp(index) {
        return this.timestamps[index] ?? null;
    },
    
    /**
     * Clear all points
     */
    clearAll() {
        // Remove points
        this.points.forEach(sphere => this.scene.remove(sphere));
        this.points = [];

        this.rings.forEach(ring => this.scene.remove(ring));
        this.rings = [];
        this.timestamps = [];
        this.playbackIndex = null;
        
        // Remove line
        if (this.line) {
            this.scene.remove(this.line);
            this.line = null;
        }
        
        // Remove spheres
        this.spheres.forEach(sphere => this.scene.remove(sphere));
        this.spheres = [];

        if (this.liveCamera) {
            this.scene.remove(this.liveCamera);
            this.liveCamera = null;
        }

        if (this.originMarker) {
            this.scene.remove(this.originMarker);
            this.originMarker = null;
        }
        
        this.updateStats();
        this.saveHistory();
    },
    
    /**
     * Toggle visibility
     */
    toggleLineVisibility(visible) {
        if (this.line) this.line.visible = visible;
    },
    
    togglePointsVisibility(visible) {
        this.points.forEach((point, index) => {
            point.visible = visible && (this.playbackIndex === null || index <= this.playbackIndex);
        });
        this.rings.forEach((ring, index) => {
            ring.visible = visible && (this.playbackIndex === null || index <= this.playbackIndex);
        });
    },
    
    toggleSpheresVisibility(visible) {
        this.spheres.forEach(s => s.visible = visible);
    },
    
    toggleGridVisibility(visible) {
        if (this.grid) this.grid.visible = visible;
    },
    
    /**
     * Save history state
     */
    saveHistory() {
        // Remove future history if we're not at the end
        if (this.historyIndex < this.history.length - 1) {
            this.history = this.history.slice(0, this.historyIndex + 1);
        }
        
        // Save current state
        const state = {
            points: this.points.map(p => p.position.clone()),
            timestamps: [...this.timestamps],
            spheres: this.spheres.map(s => ({ 
                position: s.position.clone(),
                scale: s.scale.clone()
            }))
        };
        
        this.history.push(state);
        this.historyIndex = this.history.length - 1;
        
        // Limit history size
        if (this.history.length > this.MAX_HISTORY) {
            this.history.shift();
            this.historyIndex--;
        }
        
        this.updateHistoryUI();
    },
    
    /**
     * Undo last action
     */
    undo() {
        if (this.historyIndex <= 0) return;
        
        this.historyIndex--;
        this.restoreState(this.history[this.historyIndex]);
    },
    
    /**
     * Redo last action
     */
    redo() {
        if (this.historyIndex >= this.history.length - 1) return;
        
        this.historyIndex++;
        this.restoreState(this.history[this.historyIndex]);
    },
    
    /**
     * Restore scene to saved state
     */
    restoreState(state) {
        // Clear current
        this.points.forEach(p => this.scene.remove(p));
        this.rings.forEach(r => this.scene.remove(r));
        this.spheres.forEach(s => this.scene.remove(s));
        if (this.line) this.scene.remove(this.line);
        
        // Restore points
        this.points = [];
        this.rings = [];
        this.timestamps = state.timestamps ? [...state.timestamps] : [];
        state.points.forEach(pos => {
            const geometry = new THREE.SphereGeometry(this.config.pointSize, 8, 8);
            const material = new THREE.MeshStandardMaterial({ 
                color: this.config.pointColor,
                emissive: this.config.pointColor,
                emissiveIntensity: 0.2
            });
            const sphere = new THREE.Mesh(geometry, material);
            sphere.position.copy(pos);
            this.scene.add(sphere);
            this.points.push(sphere);

            const ringGeometry = new THREE.TorusGeometry(this.config.pointSize * 1.9, 0.0025, 8, 24);
            const ringMaterial = new THREE.MeshBasicMaterial({
                color: 0xffffff,
                transparent: true,
                opacity: 0.82
            });
            const ring = new THREE.Mesh(ringGeometry, ringMaterial);
            ring.position.copy(pos);
            this.scene.add(ring);
            this.rings.push(ring);
        });
        
        // Restore spheres
        this.spheres = [];
        state.spheres.forEach(data => {
            const geometry = new THREE.SphereGeometry(this.config.pointSize * 1.5, 8, 8);
            const material = new THREE.MeshStandardMaterial({ 
                color: this.config.sphereColor,
                emissive: 0x27ae60,
                emissiveIntensity: 0.3
            });
            const sphere = new THREE.Mesh(geometry, material);
            sphere.position.copy(data.position);
            sphere.scale.copy(data.scale);
            this.scene.add(sphere);
            this.spheres.push(sphere);
        });
        
        this.updateLine();
        this.updateStats();
        this.updateHistoryUI();
    },
    
    /**
     * Update UI with history state
     */
    updateHistoryUI() {
        const depthEl = document.getElementById('historyDepth');
        if (depthEl) {
            depthEl.textContent = `${this.historyIndex + 1}/${this.history.length}`;
        }
        
        const undoBtn = document.getElementById('undoBtn');
        if (undoBtn) {
            undoBtn.disabled = this.historyIndex <= 0;
        }
        
        const redoBtn = document.getElementById('redoBtn');
        if (redoBtn) {
            redoBtn.disabled = this.historyIndex >= this.history.length - 1;
        }
    },
    
    /**
     * Update stats display
     */
    updateStats() {
        // Only update pointCount — readingsCount is managed by the server polling
        const pointCountEl = document.getElementById('pointCount');
        if (pointCountEl) {
            pointCountEl.textContent = this.points.length;
        }
    },
    
    /**
     * Reset camera to initial position
     */
    resetCamera() {
        if (!this.camera) return; // Safety check: camera not initialized yet
        this.setFollowMode(false);
        this.camera.up.set(0, 1, 0);
        this.target.set(0, 0, 0);
        this.camera.position.set(0.5, 0.5, 0.5);
        this.camera.lookAt(this.target);
    },
    
    /**
     * Handle window resize
     */
    onWindowResize() {
        const container = document.getElementById(this._containerId || 'viewer3D');
        if (!container) return;
        const width  = container.clientWidth;
        const height = container.clientHeight;
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(width, height);
    },

    getPointCount() {
        return this.points.length;
    },

    getHistoryDepth() {
        return Math.max(0, this.historyIndex + 1);
    },
    
    /**
     * Animation loop
     */
    animate() {
        requestAnimationFrame(() => this.animate());
        
        // Gentle idle rotation only when there are no points (preview state)
        if (this.points.length === 0) {
            this.scene.rotation.y += 0.001;
        }

        this.rings.forEach(ring => ring.quaternion.copy(this.camera.quaternion));
        
        this.renderer.render(this.scene, this.camera);
    }
};

// NOTE: init() is called by app.js after detecting device type
