(() => {
  'use strict';

  // Canvas & DOM references
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const ui = {
    score: document.getElementById('scoreValue'),
    delivered: document.getElementById('deliveredValue'),
    wave: document.getElementById('waveValue'),
    hullBar: document.getElementById('hullBar'),
    boostBar: document.getElementById('boostBar'),
    startOverlay: document.getElementById('startOverlay'),
    pauseOverlay: document.getElementById('pauseOverlay'),
    gameOverOverlay: document.getElementById('gameOverOverlay'),
    finalScore: document.getElementById('finalScore'),
    finalDelivered: document.getElementById('finalDelivered'),
    bestScore: document.getElementById('bestScore'),
    startBtn: document.getElementById('startBtn'),
    resumeBtn: document.getElementById('resumeBtn'),
    restartBtn: document.getElementById('restartBtn'),
  };

  // Logical game dimensions & responsive scaling state
  const WORLD_W = 960;
  const WORLD_H = 600;
  const BEST_SCORE_KEY = 'space_cargo_best_score_v1';

  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let renderScale = 1;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.round(rect.width));
    const cssHeight = Math.max(1, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    renderScale = Math.min(cssWidth / WORLD_W, cssHeight / WORLD_H);
  }

  const CONFIG = {
    shipRadius: 15,
    shipAccel: 420,
    shipBoostAccel: 760,
    shipDrag: 0.985,
    shipMaxSpeed: 310,
    shipBoostMaxSpeed: 460,
    tetherRange: 105,
    tetherRestLength: 52,
    tetherStrength: 9.5,
    crateRadius: 13,
    stationRadius: 56,
    maxParticles: 180,
    cratesPerWaveBase: 3,
    asteroidsPerWaveBase: 4,
  };

  // Input state
  const keys = new Set();

  // Game state
  let state = 'start'; // 'start' | 'playing' | 'paused' | 'gameover'
  let score = 0;
  let delivered = 0;
  let wave = 1;
  let bestScore = Number(localStorage.getItem(BEST_SCORE_KEY)) || 0;
  let shakeTime = 0;
  let shakeIntensity = 0;
  let elapsedTime = 0;
  let lastFrameTime = 0;

  // Entities
  let stars = [];
  let bgAsteroids = [];
  let ship = null;
  let station = null;
  let crates = [];
  let asteroids = [];
  let particles = [];
  let floatingTexts = [];
  let attachedCrate = null;

  // Utility helpers
  const rand = (min, max) => Math.random() * (max - min) + min;
  const clamp = (val, min, max) => Math.max(min, Math.min(max, val));
  const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
  function lerpAngle(current, target, t) {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * t;
  }

  function createStars() {
    stars = [];
    // Deep far stars
    for (let i = 0; i < 95; i += 1) {
      stars.push({
        x: Math.random() * WORLD_W,
        y: Math.random() * WORLD_H,
        r: rand(0.5, 1.3),
        alpha: rand(0.2, 0.55),
        twinkle: rand(0.6, 1.6),
        phase: rand(0, Math.PI * 2),
        color: '#cbd5e1',
      });
    }
    // Mid bright stars with slight tint
    const tints = ['#e2e8f0', '#bae6fd', '#fde68a', '#99f6e4'];
    for (let i = 0; i < 55; i += 1) {
      stars.push({
        x: Math.random() * WORLD_W,
        y: Math.random() * WORLD_H,
        r: rand(1.1, 2.2),
        alpha: rand(0.45, 0.95),
        twinkle: rand(1.2, 2.8),
        phase: rand(0, Math.PI * 2),
        color: tints[i % tints.length],
      });
    }
  }

  function createBgAsteroids() {
    bgAsteroids = Array.from({ length: 18 }, () => {
      const r = rand(6, 18);
      const sides = Math.floor(rand(6, 9));
      const vertices = [];
      for (let i = 0; i < sides; i += 1) {
        const a = (i / sides) * Math.PI * 2;
        const offset = rand(0.75, 1.12);
        vertices.push({
          x: Math.cos(a) * r * offset,
          y: Math.sin(a) * r * offset,
        });
      }
      return {
        x: rand(0, WORLD_W),
        y: rand(0, WORLD_H),
        vx: rand(6, 18) * (Math.random() < 0.5 ? -1 : 1),
        vy: rand(-6, 6),
        angle: rand(0, Math.PI * 2),
        spin: rand(-0.25, 0.25),
        alpha: rand(0.14, 0.30),
        vertices,
      };
    });
  }

  function updateBgAsteroids(dt) {
    for (const a of bgAsteroids) {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.angle += a.spin * dt;
      if (a.x < -30) a.x = WORLD_W + 30;
      if (a.x > WORLD_W + 30) a.x = -30;
      if (a.y < -30) a.y = WORLD_H + 30;
      if (a.y > WORLD_H + 30) a.y = -30;
    }
  }

  function createShip() {
    return {
      x: station.x,
      y: station.y + 92,
      vx: 0,
      vy: 0,
      angle: -Math.PI / 2,
      hull: 100,
      maxHull: 100,
      boost: 100,
      maxBoost: 100,
      invuln: 0,
      thrusting: false,
      boosting: false,
    };
  }

  function createStation() {
    return {
      x: WORLD_W / 2,
      y: WORLD_H / 2,
      radius: CONFIG.stationRadius,
    };
  }

  function spawnCrate() {
    const margin = 60;
    let x = margin;
    let y = margin;
    for (let i = 0; i < 30; i += 1) {
      x = rand(margin, WORLD_W - margin);
      y = rand(margin, WORLD_H - margin);
      if (dist(x, y, station.x, station.y) > station.radius + 95) break;
    }
    return {
      x,
      y,
      vx: rand(-18, 18),
      vy: rand(-18, 18),
      angle: rand(0, Math.PI * 2),
      spin: rand(-0.6, 0.6),
      radius: CONFIG.crateRadius,
      value: 100 + (wave - 1) * 25,
    };
  }

  function spawnAsteroid() {
    const edge = Math.floor(Math.random() * 4);
    let x = 0;
    let y = 0;
    if (edge === 0) {
      x = rand(0, WORLD_W);
      y = -35;
    } else if (edge === 1) {
      x = WORLD_W + 35;
      y = rand(0, WORLD_H);
    } else if (edge === 2) {
      x = rand(0, WORLD_W);
      y = WORLD_H + 35;
    } else {
      x = -35;
      y = rand(0, WORLD_H);
    }

    const radius = rand(18, 34);
    const speed = rand(38, 72) + (wave - 1) * 10;
    const angle = Math.atan2(
      WORLD_H / 2 + rand(-180, 180) - y,
      WORLD_W / 2 + rand(-220, 220) - x
    );

    const vertices = [];
    const sides = Math.floor(rand(7, 11));
    for (let i = 0; i < sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      const offset = rand(0.76, 1.12);
      vertices.push({
        x: Math.cos(a) * radius * offset,
        y: Math.sin(a) * radius * offset,
      });
    }

    return {
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius,
      angle: rand(0, Math.PI * 2),
      spin: rand(-1.2, 1.2),
      vertices,
    };
  }

  function spawnWave(nextWave) {
    wave = nextWave;
    const crateCount = CONFIG.cratesPerWaveBase + Math.min(wave - 1, 3);
    crates = Array.from({ length: crateCount }, spawnCrate);

    const targetAsteroids = CONFIG.asteroidsPerWaveBase + Math.min(wave - 1, 6);
    while (asteroids.length < targetAsteroids) {
      asteroids.push(spawnAsteroid());
    }

    addFloatingText(station.x, station.y - station.radius - 16, `WAVE ${wave}`, '#2dd4bf');
  }

  function addParticles(x, y, count, color, speedMin, speedMax, lifeMin, lifeMax) {
    for (let i = 0; i < count; i += 1) {
      if (particles.length >= CONFIG.maxParticles) particles.shift();
      const angle = rand(0, Math.PI * 2);
      const speed = rand(speedMin, speedMax);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: rand(lifeMin, lifeMax),
        maxLife: lifeMax,
        size: rand(1.5, 3.8),
        color,
      });
    }
  }

  function addFloatingText(x, y, text, color = '#e6f1ff') {
    floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 1.0,
    });
  }

  function triggerShake(intensity, duration) {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  }

  function updateHUD() {
    ui.score.textContent = String(score);
    ui.delivered.textContent = String(delivered);
    ui.wave.textContent = String(wave);
    ui.hullBar.style.width = `${clamp((ship.hull / ship.maxHull) * 100, 0, 100)}%`;
    ui.boostBar.style.width = `${clamp((ship.boost / ship.maxBoost) * 100, 0, 100)}%`;
  }

  function resetGame() {
    score = 0;
    delivered = 0;
    wave = 1;
    elapsedTime = 0;
    shakeTime = 0;
    shakeIntensity = 0;
    particles = [];
    floatingTexts = [];
    asteroids = [];
    crates = [];
    attachedCrate = null;

    station = createStation();
    ship = createShip();
    spawnWave(1);
    updateHUD();
  }

  function startGame() {
    resetGame();
    state = 'playing';
    ui.startOverlay.classList.add('hidden');
    ui.pauseOverlay.classList.add('hidden');
    ui.gameOverOverlay.classList.add('hidden');
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      ui.pauseOverlay.classList.remove('hidden');
    } else if (state === 'paused') {
      state = 'playing';
      ui.pauseOverlay.classList.add('hidden');
    }
  }

  function endGame() {
    state = 'gameover';
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem(BEST_SCORE_KEY, String(bestScore));
    }
    ui.finalScore.textContent = String(score);
    ui.finalDelivered.textContent = String(delivered);
    ui.bestScore.textContent = String(bestScore);
    ui.gameOverOverlay.classList.remove('hidden');
  }

  function updateShip(dt) {
    let ix = 0;
    let iy = 0;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) ix -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) ix += 1;
    if (keys.has('ArrowUp') || keys.has('KeyW')) iy -= 1;
    if (keys.has('ArrowDown') || keys.has('KeyS')) iy += 1;

    const hasInput = ix !== 0 || iy !== 0;
    ship.thrusting = hasInput;
    ship.boosting = hasInput && keys.has('Space') && ship.boost > 4;

    if (hasInput) {
      const len = Math.hypot(ix, iy);
      ix /= len;
      iy /= len;

      const accel = ship.boosting ? CONFIG.shipBoostAccel : CONFIG.shipAccel;
      ship.vx += ix * accel * dt;
      ship.vy += iy * accel * dt;
      const targetAngle = Math.atan2(iy, ix);
      ship.angle = lerpAngle(ship.angle, targetAngle, Math.min(1, dt * 11));

      if (ship.boosting) {
        ship.boost = Math.max(0, ship.boost - 38 * dt);
      }

      // Dual thruster exhaust particles
      if (Math.random() < (ship.boosting ? 0.95 : 0.55)) {
        const cos = Math.cos(ship.angle);
        const sin = Math.sin(ship.angle);
        const sideOffset = (Math.random() < 0.5 ? -1 : 1) * 7.5;
        const backX = ship.x - cos * (CONFIG.shipRadius + 3) - sin * sideOffset;
        const backY = ship.y - sin * (CONFIG.shipRadius + 3) + cos * sideOffset;
        addParticles(
          backX,
          backY,
          1,
          ship.boosting ? '#38bdf8' : '#f59e0b',
          45,
          ship.boosting ? 150 : 105,
          0.16,
          0.34
        );
      }
    }

    if (!ship.boosting) {
      ship.boost = Math.min(ship.maxBoost, ship.boost + 20 * dt);
    }

    // Apply drag & clamp speed
    const drag = Math.pow(CONFIG.shipDrag, dt * 60);
    ship.vx *= drag;
    ship.vy *= drag;

    const maxSpeed = ship.boosting ? CONFIG.shipBoostMaxSpeed : CONFIG.shipMaxSpeed;
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > maxSpeed) {
      ship.vx = (ship.vx / speed) * maxSpeed;
      ship.vy = (ship.vy / speed) * maxSpeed;
    }

    ship.x += ship.vx * dt;
    ship.y += ship.vy * dt;

    // Bounce gently off world bounds
    const pad = CONFIG.shipRadius;
    if (ship.x < pad) {
      ship.x = pad;
      ship.vx = Math.abs(ship.vx) * 0.5;
    } else if (ship.x > WORLD_W - pad) {
      ship.x = WORLD_W - pad;
      ship.vx = -Math.abs(ship.vx) * 0.5;
    }
    if (ship.y < pad) {
      ship.y = pad;
      ship.vy = Math.abs(ship.vy) * 0.5;
    } else if (ship.y > WORLD_H - pad) {
      ship.y = WORLD_H - pad;
      ship.vy = -Math.abs(ship.vy) * 0.5;
    }

    if (ship.invuln > 0) {
      ship.invuln = Math.max(0, ship.invuln - dt);
    }
  }

  function updateCrates(dt) {
    // Auto-attach nearest crate if none attached
    if (!attachedCrate) {
      let nearest = null;
      let nearestDist = CONFIG.tetherRange;
      for (const crate of crates) {
        const d = dist(ship.x, ship.y, crate.x, crate.y);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = crate;
        }
      }
      if (nearest) {
        attachedCrate = nearest;
        addFloatingText(nearest.x, nearest.y - 16, 'LOCKED', '#38bdf8');
      }
    }

    for (let i = crates.length - 1; i >= 0; i -= 1) {
      const crate = crates[i];

      if (crate === attachedCrate) {
        const dx = ship.x - crate.x;
        const dy = ship.y - crate.y;
        const d = Math.hypot(dx, dy) || 1;
        const stretch = d - CONFIG.tetherRestLength;
        if (stretch > 0) {
          const pull = stretch * CONFIG.tetherStrength;
          crate.vx += (dx / d) * pull * dt;
          crate.vy += (dy / d) * pull * dt;
        }
        crate.vx *= Math.pow(0.95, dt * 60);
        crate.vy *= Math.pow(0.95, dt * 60);
      } else {
        crate.vx *= Math.pow(0.992, dt * 60);
        crate.vy *= Math.pow(0.992, dt * 60);
      }

      crate.x += crate.vx * dt;
      crate.y += crate.vy * dt;
      crate.angle += crate.spin * dt;

      // Keep crates inside arena
      const pad = crate.radius + 6;
      if (crate.x < pad) {
        crate.x = pad;
        crate.vx = Math.abs(crate.vx) * 0.7;
      } else if (crate.x > WORLD_W - pad) {
        crate.x = WORLD_W - pad;
        crate.vx = -Math.abs(crate.vx) * 0.7;
      }
      if (crate.y < pad) {
        crate.y = pad;
        crate.vy = Math.abs(crate.vy) * 0.7;
      } else if (crate.y > WORLD_H - pad) {
        crate.y = WORLD_H - pad;
        crate.vy = -Math.abs(crate.vy) * 0.7;
      }

      // Check delivery to station
      if (dist(crate.x, crate.y, station.x, station.y) <= station.radius - 4) {
        score += crate.value;
        delivered += 1;
        ship.hull = Math.min(ship.maxHull, ship.hull + 8);
        addParticles(crate.x, crate.y, 18, '#2dd4bf', 40, 160, 0.3, 0.65);
        addFloatingText(crate.x, crate.y - 10, `+${crate.value}`, '#2dd4bf');

        if (attachedCrate === crate) attachedCrate = null;
        crates.splice(i, 1);
      }
    }

    if (crates.length === 0) {
      spawnWave(wave + 1);
    }
  }

  function updateAsteroids(dt) {
    for (let i = asteroids.length - 1; i >= 0; i -= 1) {
      const a = asteroids[i];
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.angle += a.spin * dt;

      // Wrap around screen edges
      const margin = 55;
      if (a.x < -margin) a.x = WORLD_W + margin;
      if (a.x > WORLD_W + margin) a.x = -margin;
      if (a.y < -margin) a.y = WORLD_H + margin;
      if (a.y > WORLD_H + margin) a.y = -margin;

      // Collision with ship
      const d = dist(ship.x, ship.y, a.x, a.y);
      const minDist = CONFIG.shipRadius + a.radius * 0.85;
      if (d < minDist && ship.invuln <= 0) {
        const damage = Math.round(14 + a.radius * 0.35);
        ship.hull = Math.max(0, ship.hull - damage);
        ship.invuln = 0.9;

        const nx = (ship.x - a.x) / (d || 1);
        const ny = (ship.y - a.y) / (d || 1);
        ship.vx = nx * 210;
        ship.vy = ny * 210;

        addParticles(ship.x, ship.y, 16, '#fb7185', 50, 190, 0.25, 0.55);
        addFloatingText(ship.x, ship.y - 18, `-${damage}`, '#fb7185');
        triggerShake(8, 0.25);

        if (attachedCrate) {
          attachedCrate = null;
        }

        if (ship.hull <= 0) {
          endGame();
          return;
        }
      }
    }
  }

  function updateEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = floatingTexts.length - 1; i >= 0; i -= 1) {
      const t = floatingTexts[i];
      t.y -= 32 * dt;
      t.life -= dt;
      if (t.life <= 0) floatingTexts.splice(i, 1);
    }

    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }
  }

  function update(dt) {
    elapsedTime += dt;
    updateBgAsteroids(dt);
    if (state !== 'playing') {
      updateEffects(dt);
      return;
    }

    updateShip(dt);
    updateCrates(dt);
    updateAsteroids(dt);
    updateEffects(dt);
    updateHUD();
  }

  // Rendering
  function drawBackground() {
    // Deep space base gradient
    const base = ctx.createLinearGradient(0, 0, WORLD_W * 0.3, WORLD_H);
    base.addColorStop(0, '#050a18');
    base.addColorStop(0.5, '#040711');
    base.addColorStop(1, '#080b1f');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Nebula cloud 1 (cyan / deep blue)
    const neb1 = ctx.createRadialGradient(
      WORLD_W * 0.2,
      WORLD_H * 0.26,
      20,
      WORLD_W * 0.2,
      WORLD_H * 0.26,
      400
    );
    neb1.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
    neb1.addColorStop(0.5, 'rgba(30, 64, 175, 0.07)');
    neb1.addColorStop(1, 'rgba(4, 7, 17, 0)');
    ctx.fillStyle = neb1;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Nebula cloud 2 (teal / emerald)
    const neb2 = ctx.createRadialGradient(
      WORLD_W * 0.78,
      WORLD_H * 0.72,
      20,
      WORLD_W * 0.78,
      WORLD_H * 0.72,
      360
    );
    neb2.addColorStop(0, 'rgba(45, 212, 191, 0.13)');
    neb2.addColorStop(0.55, 'rgba(13, 148, 136, 0.05)');
    neb2.addColorStop(1, 'rgba(4, 7, 17, 0)');
    ctx.fillStyle = neb2;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Nebula cloud 3 (subtle violet haze across center)
    const neb3 = ctx.createRadialGradient(
      WORLD_W * 0.52,
      WORLD_H * 0.44,
      10,
      WORLD_W * 0.52,
      WORLD_H * 0.44,
      300
    );
    neb3.addColorStop(0, 'rgba(139, 92, 246, 0.10)');
    neb3.addColorStop(1, 'rgba(4, 7, 17, 0)');
    ctx.fillStyle = neb3;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Twinkling layered starfield
    for (const s of stars) {
      const a = s.alpha * (0.65 + 0.35 * Math.sin(elapsedTime * s.twinkle + s.phase));
      ctx.globalAlpha = a;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Distant ringed gas giant (upper-right)
    const px = WORLD_W * 0.84;
    const py = WORLD_H * 0.22;
    const pr = 58;

    const planetGlow = ctx.createRadialGradient(px - 18, py - 18, 10, px, py, pr + 32);
    planetGlow.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
    planetGlow.addColorStop(0.65, 'rgba(15, 23, 42, 0.88)');
    planetGlow.addColorStop(1, 'rgba(4, 7, 17, 0)');
    ctx.fillStyle = planetGlow;
    ctx.beginPath();
    ctx.arc(px, py, pr + 32, 0, Math.PI * 2);
    ctx.fill();

    // Planet body with subtle atmospheric gradient
    const pBody = ctx.createRadialGradient(px - 22, py - 20, 8, px, py, pr);
    pBody.addColorStop(0, '#1e3a5f');
    pBody.addColorStop(0.55, '#0f1c33');
    pBody.addColorStop(1, '#060c18');
    ctx.fillStyle = pBody;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();

    // Tilted planetary ring
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-0.32);
    ctx.strokeStyle = 'rgba(148, 197, 255, 0.24)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.ellipse(0, 0, pr + 30, 14, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(45, 212, 191, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, pr + 42, 19, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Secondary distant rocky moon (lower-left)
    const mx = WORLD_W * 0.13;
    const my = WORLD_H * 0.8;
    const mr = 28;
    const mBody = ctx.createRadialGradient(mx - 8, my - 8, 4, mx, my, mr);
    mBody.addColorStop(0, '#78350f');
    mBody.addColorStop(0.6, '#2b1b12');
    mBody.addColorStop(1, '#090707');
    ctx.fillStyle = mBody;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Distant background asteroid field (subtle & non-colliding)
    for (const a of bgAsteroids) {
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(a.angle);
      ctx.globalAlpha = a.alpha;
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      a.vertices.forEach((v, idx) => {
        if (idx === 0) ctx.moveTo(v.x, v.y);
        else ctx.lineTo(v.x, v.y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawStation() {
    const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3);
    ctx.save();
    ctx.translate(station.x, station.y);

    // Outer pulsing ring
    ctx.strokeStyle = `rgba(45, 212, 191, ${0.25 + pulse * 0.35})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, station.radius + pulse * 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Inner fill
    const fill = ctx.createRadialGradient(0, 0, 6, 0, 0, station.radius);
    fill.addColorStop(0, 'rgba(45, 212, 191, 0.28)');
    fill.addColorStop(1, 'rgba(14, 165, 233, 0.05)');
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, station.radius, 0, Math.PI * 2);
    ctx.fill();

    // Label
    ctx.fillStyle = 'rgba(204, 251, 241, 0.78)';
    ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DROP BAY', 0, 0);

    ctx.restore();
  }

  function drawTether() {
    if (!attachedCrate) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(ship.x, ship.y);
    ctx.lineTo(attachedCrate.x, attachedCrate.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawCrates() {
    for (const c of crates) {
      const isAttached = c === attachedCrate;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle);

      const s = c.radius * 1.65;
      ctx.fillStyle = isAttached ? '#0f2d40' : '#1f2937';
      ctx.strokeStyle = isAttached ? '#38bdf8' : '#f59e0b';
      ctx.lineWidth = 2;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.strokeRect(-s / 2, -s / 2, s, s);

      // Cross brace
      ctx.beginPath();
      ctx.moveTo(-s / 2 + 3, -s / 2 + 3);
      ctx.lineTo(s / 2 - 3, s / 2 - 3);
      ctx.moveTo(s / 2 - 3, -s / 2 + 3);
      ctx.lineTo(-s / 2 + 3, s / 2 - 3);
      ctx.strokeStyle = isAttached ? 'rgba(56,189,248,0.55)' : 'rgba(245,158,11,0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Blinking beacon
      const blink = Math.sin(elapsedTime * 6) > 0;
      ctx.fillStyle = isAttached ? '#38bdf8' : blink ? '#fbbf24' : '#92400e';
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  function drawAsteroids() {
    for (const a of asteroids) {
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(a.angle);

      ctx.beginPath();
      a.vertices.forEach((v, idx) => {
        if (idx === 0) ctx.moveTo(v.x, v.y);
        else ctx.lineTo(v.x, v.y);
      });
      ctx.closePath();

      ctx.fillStyle = '#252d3d';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }
  }

  function drawShip() {
    if (!ship) return;
    if (ship.invuln > 0 && Math.floor(ship.invuln * 14) % 2 === 0) return;

    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);

    // Subtle boost aura
    if (ship.boosting) {
      const aura = ctx.createRadialGradient(-4, 0, 4, -4, 0, 32);
      aura.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
      aura.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(-4, 0, 32, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dual thruster plumes
    const flameOffsets = [-7.5, 7.5];
    for (const fy of flameOffsets) {
      const baseLen = ship.thrusting ? (ship.boosting ? rand(18, 28) : rand(10, 16)) : rand(3, 6);
      const outerColor = ship.boosting ? '#38bdf8' : ship.thrusting ? '#f59e0b' : 'rgba(56, 189, 248, 0.55)';
      ctx.fillStyle = outerColor;
      ctx.beginPath();
      ctx.moveTo(-13, fy - 3.5);
      ctx.lineTo(-13 - baseLen, fy);
      ctx.lineTo(-13, fy + 3.5);
      ctx.closePath();
      ctx.fill();

      if (ship.thrusting) {
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.moveTo(-13, fy - 1.8);
        ctx.lineTo(-13 - baseLen * 0.52, fy);
        ctx.lineTo(-13, fy + 1.8);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Side cargo nacelles / engine pods
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-14, -12, 16, 6);
    ctx.strokeRect(-14, -12, 16, 6);
    ctx.fillRect(-14, 6, 16, 6);
    ctx.strokeRect(-14, 6, 16, 6);

    // Wingtip nav lights
    const navBlink = Math.sin(elapsedTime * 7) > 0 ? 1 : 0.4;
    ctx.fillStyle = `rgba(251, 113, 133, ${navBlink})`;
    ctx.beginPath();
    ctx.arc(-2, -12.5, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(45, 212, 191, ${navBlink})`;
    ctx.beginPath();
    ctx.arc(-2, 12.5, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Main cargo tug hull
    const hullGrad = ctx.createLinearGradient(18, -8, -12, 8);
    hullGrad.addColorStop(0, '#f8fafc');
    hullGrad.addColorStop(0.5, '#cbd5e1');
    hullGrad.addColorStop(1, '#64748b');
    ctx.fillStyle = hullGrad;
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(20, 0);
    ctx.lineTo(10, -7.5);
    ctx.lineTo(-10, -9);
    ctx.lineTo(-13, 0);
    ctx.lineTo(-10, 9);
    ctx.lineTo(10, 7.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Center accent stripe
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(-9, -1.6, 15, 3.2);

    // Cockpit canopy with highlight
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.ellipse(5, 0, 5.2, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(224, 242, 254, 0.78)';
    ctx.beginPath();
    ctx.ellipse(6.2, -1.1, 2.2, 1.1, -0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawFloatingTexts() {
    ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const t of floatingTexts) {
      ctx.globalAlpha = clamp(t.life, 0, 1);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  function render() {
    ctx.save();
    // Apply DPR and responsive logical coordinate scaling
    ctx.setTransform(dpr * renderScale, 0, 0, dpr * renderScale, 0, 0);

    if (shakeTime > 0) {
      const sx = rand(-shakeIntensity, shakeIntensity);
      const sy = rand(-shakeIntensity, shakeIntensity);
      ctx.translate(sx, sy);
    }

    drawBackground();
    drawStation();
    drawTether();
    drawCrates();
    drawAsteroids();
    drawShip();
    drawParticles();
    drawFloatingTexts();

    ctx.restore();
  }

  function loop(timestamp) {
    if (!lastFrameTime) lastFrameTime = timestamp;
    const dt = Math.min((timestamp - lastFrameTime) / 1000, 0.05);
    lastFrameTime = timestamp;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Event listeners
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    keys.add(e.code);

    if (e.code === 'KeyP' && (state === 'playing' || state === 'paused')) {
      togglePause();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  ui.startBtn.addEventListener('click', startGame);
  ui.resumeBtn.addEventListener('click', togglePause);
  ui.restartBtn.addEventListener('click', startGame);

  window.addEventListener('resize', resizeCanvas);

  // Initialize responsive canvas, background scene & start loop
  resizeCanvas();
  createStars();
  createBgAsteroids();
  resetGame();
  requestAnimationFrame(loop);
})();
