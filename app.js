// Main Application Logic - Virtual Mouse
let handDetector = null;
let isRunning = false;

// Cursor state
const cursor = {
    el: null,
    x: 0,
    y: 0,
    targetX: 0,
    targetY: 0,
    isLeftDown: false,
    isRightDown: false,
    lerpAmount: 0.2, // Smoothing
    lastBackendMove: 0,
    backendThreshold: 50 // ms between backend updates
};

let isBackendMode = false;

// DOM Elements
let startBtn, stopBtn;
let sandbox;

async function initApp() {
    console.log('Initializing Virtual Mouse App...');

    // Cache DOM elements
    startBtn = document.getElementById('startBtn');
    stopBtn = document.getElementById('stopBtn');
    sandbox = document.getElementById('sandbox');
    cursor.el = document.getElementById('virtual-cursor');

    // Set up event listeners
    startBtn.addEventListener('click', handleStart);
    stopBtn.addEventListener('click', handleStop);

    const videoSection = document.getElementById('video-section');
    const toggleBtn = document.getElementById('toggleVideoBtn');
    toggleBtn.addEventListener('click', () => {
        videoSection.classList.toggle('collapsed');
        toggleBtn.textContent = videoSection.classList.contains('collapsed') ? '▶' : '◀';
    });

    document.getElementById('realPcToggle').addEventListener('change', async (e) => {
        isBackendMode = e.target.checked;
        console.log('Real PC Mode:', isBackendMode);
    });

    // Initialize hand detector
    const canvas = document.getElementById('output');
    handDetector = new HandDetector(
        canvas,
        onHandData,
        () => { } // Hand lost
    );

    canvas.width = 640;
    canvas.height = 480;

    try {
        await handDetector.initialize();
        console.log('Hand detector ready');
    } catch (error) {
        console.error('Hand detector init failed:', error);
    }

    // Start cursor animation loop
    animateCursor();
}

async function handleStart() {
    try {
        if (audioSynth.audioContext.state === 'suspended') {
            await audioSynth.audioContext.resume();
        }
        await handDetector.start();
        isRunning = true;
        startBtn.disabled = true;
        stopBtn.disabled = false;
    } catch (err) {
        console.error(err);
    }
}

async function handleStop() {
    await handDetector.stop();
    isRunning = false;
    startBtn.disabled = false;
    stopBtn.disabled = true;
}

function onHandData(landmarks) {
    if (!isRunning) return;

    // 1. Movement Logic (Base position is index finger MCP)
    const pos = landmarks[9]; // Middle finger MCP is good stable center

    // Map camera (0-1) to sandbox dimensions
    const rect = sandbox.getBoundingClientRect();

    // X is inverted because camera is mirrored in UI but MediaPipe is raw
    // We want the cursor to follow the user's hand logically.
    // If user moves hand right, cursor moves right.
    cursor.targetX = rect.left + (1 - pos.x) * rect.width;
    cursor.targetY = rect.top + pos.y * rect.height;

    // 2. Click Detection
    // Left Click: Index finger folded
    // Detect if tip (8) is below the middle joint (6)
    const isLeftFolded = landmarks[8].y > landmarks[6].y;
    handleLeftClick(isLeftFolded);

    // Right Click: Middle finger folded
    // Detect if tip (12) is below middle joint (10)
    const isRightFolded = landmarks[12].y > landmarks[10].y;
    handleRightClick(isRightFolded);

    // Handle real PC mouse movement
    if (isBackendMode) {
        syncToBackend(1 - pos.x, pos.y);
    }
}

async function syncToBackend(normX, normY) {
    const now = Date.now();
    if (now - cursor.lastBackendMove < cursor.backendThreshold) return;
    cursor.lastBackendMove = now;

    try {
        await fetch('http://localhost:5000/api/mouse/move', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ x: normX, y: normY })
        });
    } catch (e) {
        console.warn('Backend movement failed:', e.message);
    }
}

async function sendBackendClick(button) {
    if (!isBackendMode) return;
    try {
        await fetch('http://localhost:5000/api/mouse/click', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ button })
        });
    } catch (e) {
        console.warn('Backend click failed:', e.message);
    }
}

function handleLeftClick(isFolded) {
    const statusEl = document.getElementById('status-left');

    if (isFolded && !cursor.isLeftDown) {
        cursor.isLeftDown = true;
        cursor.el.classList.add('left-click');
        statusEl.querySelector('span:last-child').textContent = 'ON';
        statusEl.classList.add('active');

        // Play click sound
        audioSynth.playClick(440); // High pitch click

        // Perform virtual click
        triggerMouseEvent('mousedown');
        triggerMouseEvent('click');
        sendBackendClick('left');
    } else if (!isFolded && cursor.isLeftDown) {
        cursor.isLeftDown = false;
        cursor.el.classList.remove('left-click');
        statusEl.querySelector('span:last-child').textContent = 'OFF';
        statusEl.classList.remove('active');
        triggerMouseEvent('mouseup');
    }
}

function handleRightClick(isFolded) {
    const statusEl = document.getElementById('status-right');

    if (isFolded && !cursor.isRightDown) {
        cursor.isRightDown = true;
        cursor.el.classList.add('right-click');
        statusEl.querySelector('span:last-child').textContent = 'ON';
        statusEl.classList.add('active');

        audioSynth.playClick(220); // Low pitch click
        triggerMouseEvent('contextmenu');
        sendBackendClick('right');
    } else if (!isFolded && cursor.isRightDown) {
        cursor.isRightDown = false;
        cursor.el.classList.remove('right-click');
        statusEl.querySelector('span:last-child').textContent = 'OFF';
        statusEl.classList.remove('active');
    }
}

function triggerMouseEvent(type) {
    const el = document.elementFromPoint(cursor.x, cursor.y);
    if (!el) return;

    const event = new MouseEvent(type, {
        view: window,
        bubbles: true,
        cancelable: true,
        clientX: cursor.x,
        clientY: cursor.y
    });
    el.dispatchEvent(event);

    // Visual feedback for icons
    if (type === 'mousedown' && el.closest('.desktop-icon')) {
        document.querySelectorAll('.desktop-icon').forEach(i => i.classList.remove('active'));
        el.closest('.desktop-icon').classList.add('active');
    }
}

function animateCursor() {
    // Smoothed movement (LERP)
    cursor.x += (cursor.targetX - cursor.x) * cursor.lerpAmount;
    cursor.y += (cursor.targetY - cursor.y) * cursor.lerpAmount;

    cursor.el.style.left = `${cursor.x - 12}px`;
    cursor.el.style.top = `${cursor.y - 12}px`;

    // Hover detection
    const hoveredEl = document.elementFromPoint(cursor.x, cursor.y);
    document.querySelectorAll('.desktop-icon, .btn').forEach(el => el.classList.remove('hovered'));
    if (hoveredEl) {
        const target = hoveredEl.closest('.desktop-icon') || hoveredEl.closest('.btn');
        if (target) target.classList.add('hovered');
    }

    requestAnimationFrame(animateCursor);
}

// Global Audio update for click sounds
if (typeof audioSynth !== 'undefined') {
    audioSynth.playClick = function (freq) {
        const now = this.audioContext.currentTime;
        const osc = this.audioContext.createOscillator();
        const g = this.audioContext.createGain();

        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq / 2, now + 0.1);

        g.gain.setValueAtTime(0.3, now);
        g.gain.exponentialRampToValueAtTime(0.01, now + 0.1);

        osc.connect(g);
        g.connect(this.masterVolume);

        osc.start(now);
        osc.stop(now + 0.1);
    };
}

initApp();
