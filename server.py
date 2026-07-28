import os
import random
import math
import time
from flask import Flask, send_from_directory, request
from flask_socketio import SocketIO, emit

app = Flask(__name__, static_folder='public', static_url_path='')
app.config['SECRET_KEY'] = 'siege-super-secret'
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='eventlet')

# Game State Data Structures
players = {}
bullets = []
orbs = []
turrets = []
minions = []

MAP_WIDTH = 2500
MAP_HEIGHT = 2500

# Spawn initial XP and Power Orbs
def init_orbs():
    types = ['xp', 'xp', 'xp', 'health', 'speed', 'damage']
    for i in range(60):
        orbs.append({
            'id': f"orb_{i}_{time.time()}",
            'x': random.randint(100, MAP_WIDTH - 100),
            'y': random.randint(100, MAP_HEIGHT - 100),
            'type': random.choice(types)
        })

init_orbs()

@app.route('/')
def index():
    return send_from_directory('public', 'index.html')

@app.route('/<path:filename>')
def static_files(filename):
    return send_from_directory('public', filename)

@socketio.on('connect')
def handle_connect():
    pass

@socketio.on('disconnect')
def handle_disconnect():
    sid = request.sid
    if sid in players:
        del players[sid]
        emit('playerDisconnected', sid, broadcast=True)

@socketio.on('joinGame')
def handle_join(data):
    sid = request.sid
    hero_class = data.get('class', 'Attacker')
    
    # Class Base Stats
    base_hp = 150 if hero_class == 'Defender' else (90 if hero_class == 'Scout' else 100)
    speed = 4 if hero_class == 'Defender' else (7 if hero_class == 'Scout' else 5)
    
    players[sid] = {
        'id': sid,
        'name': data.get('name', 'Hero')[:12],
        'class': hero_class,
        'x': random.randint(200, MAP_WIDTH - 200),
        'y': random.randint(200, MAP_HEIGHT - 200),
        'vx': 0, 'vy': 0,
        'angle': 0,
        'hp': base_hp,
        'maxHp': base_hp,
        'level': 1,
        'xp': 0,
        'kills': 0,
        'score': 0,
        'speed': speed,
        'shield': True,
        'shieldTime': time.time() + 3.0, # 3 second invulnerability on spawn
        'lastAbility': 0,
        'dashCooldown': 0,
        'damageBoost': 1.0,
        'damageBoostEnd': 0
    }
    
    emit('initGame', {
        'id': sid,
        'mapWidth': MAP_WIDTH,
        'mapHeight': MAP_HEIGHT,
        'players': players,
        'orbs': orbs,
        'turrets': turrets
    }, room=sid)
    
    emit('newPlayer', players[sid], broadcast=True, include_self=False)

@socketio.on('playerInput')
def handle_input(data):
    sid = request.sid
    p = players.get(sid)
    if not p or p['hp'] <= 0:
        return
        
    p['x'] = max(30, min(MAP_WIDTH - 30, data.get('x', p['x'])))
    p['y'] = max(30, min(MAP_HEIGHT - 30, data.get('y', p['y'])))
    p['angle'] = data.get('angle', p['angle'])
    
    # Check Shield Expiry
    if p['shield'] and time.time() > p['shieldTime']:
        p['shield'] = False

@socketio.on('shoot')
def handle_shoot(data):
    sid = request.sid
    p = players.get(sid)
    if not p or p['hp'] <= 0:
        return
        
    damage = (15 if p['class'] == 'Attacker' else 10) * p['damageBoost'] * (1 + (p['level'] * 0.1))
    
    bullet = {
        'id': f"b_{sid}_{time.time()}",
        'owner': sid,
        'x': data['x'],
        'y': data['y'],
        'vx': math.cos(data['angle']) * 14,
        'vy': math.sin(data['angle']) * 14,
        'damage': damage,
        'life': 60
    }
    bullets.append(bullet)
    emit('bulletFired', bullet, broadcast=True)

@socketio.on('useAbility')
def handle_ability(data):
    sid = request.sid
    p = players.get(sid)
    if not p or p['hp'] <= 0:
        return
        
    now = time.time()
    if now - p['lastAbility'] < 8.0: # 8s ability cooldown
        return
        
    p['lastAbility'] = now
    
    if p['class'] == 'Defender':
        # Spawn Auto Turret
        turret = {
            'id': f"turret_{sid}_{now}",
            'owner': sid,
            'x': p['x'],
            'y': p['y'],
            'hp': 100,
            'maxHp': 100,
            'lastShot': 0
        }
        turrets.append(turret)
        emit('turretSpawned', turret, broadcast=True)
        
    elif p['class'] == 'Attacker':
        # Spawn 2 Minions
        for i in range(2):
            minions.append({
                'id': f"m_{sid}_{now}_{i}",
                'owner': sid,
                'x': p['x'] + random.randint(-40, 40),
                'y': p['y'] + random.randint(-40, 40),
                'hp': 40,
                'lastShot': 0
            })
        emit('minionsSpawned', {'owner': sid, 'count': 2}, broadcast=True)
        
    elif p['class'] == 'Scout':
        # Phase Dash / Invisibility
        p['shield'] = True
        p['shieldTime'] = now + 2.0
        emit('scoutPhased', {'id': sid}, broadcast=True)

# Main Game Physics & State Loop (30 Ticks/sec)
def game_loop():
    while True:
        eventlet.sleep(0.033)
        now = time.time()
        
        # 1. Update Bullets
        for b in bullets[:]:
            b['x'] += b['vx']
            b['y'] += b['vy']
            b['life'] -= 1
            
            # Bullet Collision with Players
            for sid, p in list(players.items()):
                if p['hp'] <= 0 or p['shield'] or b['owner'] == sid:
                    continue
                    
                dist = math.hypot(b['x'] - p['x'], b['y'] - p['y'])
                if dist < 28: # Player Hitbox
                    p['hp'] -= b['damage']
                    emit('playerDamaged', {'id': sid, 'hp': p['hp'], 'damage': b['damage']}, broadcast=True)
                    
                    if b in bullets:
                        bullets.remove(b)
                    
                    # Kill Handler
                    if p['hp'] <= 0:
                        killer = players.get(b['owner'])
                        if killer:
                            killer['kills'] += 1
                            killer['score'] += 250
                            killer['xp'] += 100
                            # Level up check
                            if killer['xp'] >= killer['level'] * 150:
                                killer['level'] += 1
                                killer['maxHp'] += 20
                                killer['hp'] = killer['maxHp']
                                emit('levelUp', {'id': killer['id'], 'level': killer['level']}, broadcast=True)
                                
                        emit('playerKilled', {'victim': p['name'], 'killer': killer['name'] if killer else 'Turret'}, broadcast=True)
                    break
                    
            if b['life'] <= 0 and b in bullets:
                bullets.remove(b)

        # 2. Update Turrets (Auto-Aim Shooting)
        for t in turrets[:]:
            if t['hp'] <= 0:
                turrets.remove(t)
                continue
            if now - t['lastShot'] > 1.2: # Fire every 1.2s
                # Find closest enemy player
                for sid, p in players.items():
                    if sid != t['owner'] and not p['shield'] and p['hp'] > 0:
                        dist = math.hypot(p['x'] - t['x'], p['y'] - t['y'])
                        if dist < 400: # Range
                            angle = math.atan2(p['y'] - t['y'], p['x'] - t['x'])
                            bullets.append({
                                'id': f"tb_{time.time()}",
                                'owner': t['owner'],
                                'x': t['x'],
                                'y': t['y'],
                                'vx': math.cos(angle) * 11,
                                'vy': math.sin(angle) * 11,
                                'damage': 8,
                                'life': 45
                            })
                            t['lastShot'] = now
                            break

        # 3. Check Orb Pickups
        for o in orbs[:]:
            for sid, p in players.items():
                if p['hp'] <= 0:
                    continue
                if math.hypot(o['x'] - p['x'], o['y'] - p['y']) < 30:
                    if o['type'] == 'xp':
                        p['xp'] += 25
                        p['score'] += 25
                    elif o['type'] == 'health':
                        p['hp'] = min(p['maxHp'], p['hp'] + 35)
                    elif o['type'] == 'speed':
                        p['speed'] += 1.5
                    elif o['type'] == 'damage':
                        p['damageBoost'] = 2.0
                        p['damageBoostEnd'] = now + 8.0
                        
                    emit('orbCollected', {'orbId': o['id'], 'playerId': sid, 'type': o['type']}, broadcast=True)
                    orbs.remove(o)
                    
                    # Respawn replacement orb elsewhere
                    orbs.append({
                        'id': f"orb_{now}",
                        'x': random.randint(100, MAP_WIDTH - 100),
                        'y': random.randint(100, MAP_HEIGHT - 100),
                        'type': random.choice(['xp', 'xp', 'health', 'speed', 'damage'])
                    })
                    break

        # Broadcast High Frequency State Sync
        socketio.emit('stateUpdate', {
            'players': players,
            'orbs': orbs,
            'turrets': turrets
        })

# Start Physics Loop Background Thread
eventlet.spawn(game_loop)

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 3000))
    socketio.run(app, host='0.0.0.0', port=port)
