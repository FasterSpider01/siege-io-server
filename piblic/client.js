const socket = io();

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const minimapCanvas = document.getElementById('minimap');
const mctx = minimapCanvas.getContext('2d');

// Canvas Auto-Resizer
function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  minimapCanvas.width = 140;
  minimapCanvas.height = 140;
}
window.addEventListener('resize', resize);
resize();

// Client State
let myId = null;
let selectedClass = 'Attacker';
let players = {};
let bullets = [];
let orbs = [];
let turrets = [];
let particles = [];
let floatTexts = [];
let mapWidth = 2500;
let mapHeight = 2500;

// Input Handler
const keys = {};
const mouse = { x: 0, y: 0, worldX: 0, worldY: 0 };

window.addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true;
  if (e.code === 'Space') useDash();
  if (e.key.toLowerCase() === 'e') useAbility();
});
window.addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);
window.addEventListener('mousemove', e => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
});
window.addEventListener('mousedown', e => {
  if (e.button === 0 && myId && players[myId] && players[myId].hp > 0) {
    const p = players[myId];
    const angle = Math.atan2(mouse.worldY - p.y, mouse.worldX - p.x);
    socket.emit('shoot', { x: p.x, y: p.y, angle: angle });
    createMuzzleFlash(p.x, p.y, angle);
  }
});

function selectClass(className, btn) {
  selectedClass = className;
  document.querySelectorAll('.class-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

function joinGame() {
  const name = document.getElementById('playerName').value || 'Hero';
  socket.emit('joinGame', { name: name, class: selectedClass });
  document.getElementById('startScreen').style.display = 'none';
}

function respawn() {
  document.getElementById('deathScreen').style.display = 'none';
  joinGame();
}

function useDash() {
  const p = players[myId];
  if (!p || p.hp <= 0) return;
  
  // Dash Effect Impulse
  const moveX = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0);
  const moveY = (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0);
  
  if (moveX !== 0 || moveY !== 0) {
    const len = Math.hypot(moveX, moveY);
    p.x += (moveX / len) * 120;
    p.y += (moveY / len) * 120;
    createDashParticles(p.x, p.y);
  }
}

function useAbility() {
  socket.emit('useAbility', {});
}

// Socket Events
socket.on('initGame', data => {
  myId = data.id;
  mapWidth = data.mapWidth;
  mapHeight = data.mapHeight;
  players = data.players;
  orbs = data.orbs;
  turrets = data.turrets;
});

socket.on('newPlayer', p => players[p.id] = p);
socket.on('playerDisconnected', id => delete players[id]);

socket.on('stateUpdate', data => {
  players = data.players;
  orbs = data.orbs;
  turrets = data.turrets;
  
  if (myId && players[myId]) {
    if (players[myId].hp <= 0) {
      document.getElementById('deathScreen').style.display = 'flex';
    }
  }
  updateHUD();
});

socket.on('bulletFired', b => bullets.push(b));

socket.on('playerKilled', data => {
  const feed = document.getElementById('killFeed');
  const msg = document.createElement('div');
  msg.className = 'kill-msg';
  msg.innerText = `💥 ${data.killer} eliminated ${data.victim}`;
  feed.appendChild(msg);
  setTimeout(() => msg.remove(), 4000);
});

// Main Input & Render Loop
function gameLoop() {
  // Movement Physics locally
  if (myId && players[myId] && players[myId].hp > 0) {
    const p = players[myId];
    let dx = 0, dy = 0;
    if (keys['w'] || keys['arrowup']) dy -= 1;
    if (keys['s'] || keys['arrowdown']) dy += 1;
    if (keys['a'] || keys['arrowleft']) dx -= 1;
    if (keys['d'] || keys['arrowright']) dx += 1;
    
    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      p.x += (dx / len) * p.speed;
      p.y += (dy / len) * p.speed;
    }
    
    // Mouse World Calculation
    mouse.worldX = mouse.x - canvas.width / 2 + p.x;
    mouse.worldY = mouse.y - canvas.height / 2 + p.y;
    const angle = Math.atan2(mouse.worldY - p.y, mouse.worldX - p.x);
    
    socket.emit('playerInput', { x: p.x, y: p.y, angle: angle });
  }

  render();
  requestAnimationFrame(gameLoop);
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  const self = players[myId] || { x: mapWidth / 2, y: mapHeight / 2 };
  
  // Camera Offset
  ctx.save();
  ctx.translate(canvas.width / 2 - self.x, canvas.height / 2 - self.y);
  
  // Draw Grid Map
  drawGrid();

  // Draw Orbs
  orbs.forEach(o => {
    ctx.beginPath();
    ctx.arc(o.x, o.y, 8, 0, Math.PI * 2);
    ctx.fillStyle = o.type === 'health' ? '#2ed573' : (o.type === 'speed' ? '#eccc68' : (o.type === 'damage' ? '#ff4757' : '#00d2ff'));
    ctx.shadowBlur = 10;
    ctx.shadowColor = ctx.fillStyle;
    ctx.fill();
    ctx.shadowBlur = 0;
  });

  // Draw Turrets
  turrets.forEach(t => {
    ctx.fillStyle = '#70a1ff';
    ctx.fillRect(t.x - 15, t.y - 15, 30, 30);
    ctx.fillStyle = '#2f3542';
    ctx.fillRect(t.x - 5, t.y - 5, 10, 10);
  });

  // Draw Bullets
  bullets.forEach((b, i) => {
    b.x += b.vx;
    b.y += b.vy;
    b.life--;
    
    ctx.beginPath();
    ctx.arc(b.x, b.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffa502';
    ctx.fill();
    
    if (b.life <= 0) bullets.splice(i, 1);
  });

  // Draw Players
  Object.values(players).forEach(p => {
    if (p.hp <= 0) return;
    
    ctx.save();
    ctx.translate(p.x, p.y);
    
    // Shield Aura
    if (p.shield) {
      ctx.beginPath();
      ctx.arc(0, 0, 35, 0, Math.PI * 2);
      ctx.strokeStyle = '#70a1ff';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    
    // Player Body
    ctx.rotate(p.angle);
    ctx.fillStyle = p.class === 'Defender' ? '#e1b12c' : (p.class === 'Scout' ? '#44bd32' : '#00a8ff');
    ctx.fillRect(-20, -20, 40, 40);
    
    // Turret Cannon
    ctx.fillStyle = '#2f3640';
    ctx.fillRect(0, -5, 28, 10);
    ctx.restore();
    
    // Nameplate & HP Bar
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${p.name} [Lv.${p.level}]`, p.x, p.y - 32);
    
    // HP Bar
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(p.x - 25, p.y - 26, 50, 6);
    ctx.fillStyle = '#2ed573';
    ctx.fillRect(p.x - 25, p.y - 26, (p.hp / p.maxHp) * 50, 6);
  });

  // Render Particles
  particles.forEach((p, index) => {
    p.x += p.vx;
    p.y += p.vy;
    p.alpha -= 0.02;
    ctx.fillStyle = `rgba(${p.color}, ${p.alpha})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    if (p.alpha <= 0) particles.splice(index, 1);
  });

  ctx.restore();
  
  // Render Radar Minimap
  renderMinimap(self);
}

function drawGrid() {
  ctx.strokeStyle = '#1e272e';
  ctx.lineWidth = 2;
  const step = 100;
  for (let x = 0; x < mapWidth; x += step) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, mapHeight); ctx.stroke();
  }
  for (let y = 0; y < mapHeight; y += step) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(mapWidth, y); ctx.stroke();
  }
}

function renderMinimap(self) {
  mctx.clearRect(0, 0, 140, 140);
  const scaleX = 140 / mapWidth;
  const scaleY = 140 / mapHeight;
  
  // Orbs on radar
  orbs.forEach(o => {
    mctx.fillStyle = 'rgba(0, 210, 255, 0.4)';
    mctx.fillRect(o.x * scaleX, o.y * scaleY, 2, 2);
  });
  
  // Players on radar
  Object.values(players).forEach(p => {
    if (p.hp <= 0) return;
    mctx.fillStyle = p.id === myId ? '#2ed573' : '#ff4757';
    mctx.beginPath();
    mctx.arc(p.x * scaleX, p.y * scaleY, p.id === myId ? 4 : 3, 0, Math.PI * 2);
    mctx.fill();
  });
}

function createMuzzleFlash(x, y, angle) {
  for (let i = 0; i < 6; i++) {
    particles.push({
      x: x + Math.cos(angle) * 20,
      y: y + Math.sin(angle) * 20,
      vx: Math.cos(angle + (Math.random() - 0.5)) * 4,
      vy: Math.sin(angle + (Math.random() - 0.5)) * 4,
      size: Math.random() * 4 + 2,
      color: '255, 165, 0',
      alpha: 1.0
    });
  }
}

function createDashParticles(x, y) {
  for (let i = 0; i < 15; i++) {
    particles.push({
      x: x, y: y,
      vx: (Math.random() - 0.5) * 6,
      vy: (Math.random() - 0.5) * 6,
      size: Math.random() * 5 + 3,
      color: '0, 210, 255',
      alpha: 1.0
    });
  }
}

function updateHUD() {
  if (!myId || !players[myId]) return;
  const p = players[myId];
  
  // HP & XP Bars
  document.getElementById('hpFill').style.width = `${Math.max(0, (p.hp / p.maxHp) * 100)}%`;
  document.getElementById('hpText').innerText = `HP: ${Math.ceil(p.hp)} / ${p.maxHp}`;
  
  const xpNeeded = p.level * 150;
  document.getElementById('xpFill').style.width = `${Math.min(100, (p.xp / xpNeeded) * 100)}%`;
  document.getElementById('xpText').innerText = `LEVEL ${p.level} (${p.class.toUpperCase()})`;

  // Leaderboard
  const sorted = Object.values(players).sort((a,b) => b.score - a.score).slice(0, 5);
  const list = document.getElementById('leaderList');
  list.innerHTML = '';
  sorted.forEach((lp, i) => {
    const row = document.createElement('div');
    row.className = 'leader-row';
    row.innerHTML = `<span>${i+1}. ${lp.name}</span><strong>${lp.score}</strong>`;
    list.appendChild(row);
  });
}

// Start Game Engine Loop
requestAnimationFrame(gameLoop);
