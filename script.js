// --- SINTETIZADOR AUDIO FX (Web Audio API) ---
const AudioContext = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;

function initAudio() {
    if (!audioCtx) audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') audioCtx.resume();
}

function playSFX(type) {
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    const now = audioCtx.currentTime;

    if (type === 'boost') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(160, now);
        osc.frequency.exponentialRampToValueAtTime(750, now + 0.35);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.start(now); osc.stop(now + 0.35);
    } else if (type === 'item') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(350, now);
        osc.frequency.setValueAtTime(700, now + 0.08);
        osc.frequency.setValueAtTime(1050, now + 0.16);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.start(now); osc.stop(now + 0.28);
    } else if (type === 'hit') {
        osc.type = 'square';
        osc.frequency.setValueAtTime(130, now);
        osc.frequency.linearRampToValueAtTime(30, now + 0.3);
        gain.gain.setValueAtTime(0.35, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        osc.start(now); osc.stop(now + 0.3);
    } else if (type === 'bump') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(90, now);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.12);
        osc.start(now); osc.stop(now + 0.12);
    }
}

// --- SETUP THREE.JS ---
const container = document.getElementById('game-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x040108);
scene.fog = new THREE.FogExp2(0x040108, 0.002);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container.appendChild(renderer.domElement);

const clock = new THREE.Clock();
const textureLoader = new THREE.TextureLoader();

// --- ILUMINAÇÃO ---
const ambientLight = new THREE.AmbientLight(0xffffff, 0.95);
scene.add(ambientLight);

const playerLight = new THREE.PointLight(0x00f0ff, 3, 50);
scene.add(playerLight);

// --- DIMENSÕES DO TÚNEL ---
const TUNNEL_RADIUS = 18;
const MAX_LATERAL_ANGLE = 0.75;

const trackPoints = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -260),
    new THREE.Vector3(130, 0, -420),
    new THREE.Vector3(320, 0, -360),
    new THREE.Vector3(340, 0, -120),
    new THREE.Vector3(190, 0, 90),
    new THREE.Vector3(0, 0, 60)
];

const trackCurve = new THREE.CatmullRomCurve3(trackPoints, true);
const trackLength = trackCurve.getLength();

// Geometria do Túnel
const tunnelGeo = new THREE.TubeGeometry(trackCurve, 400, TUNNEL_RADIUS, 32, true);
const tunnelMat = new THREE.MeshStandardMaterial({
    color: 0x160a2c,
    roughness: 0.55,
    metalness: 0.2,
    side: THREE.BackSide
});
const tunnelMesh = new THREE.Mesh(tunnelGeo, tunnelMat);
scene.add(tunnelMesh);

// --- MATEMÁTICA CILÍNDRICA (FRENET + ÂNGULO) ---
function getCylindricalTransform(u, angle, radialMargin = 0.5) {
    const pt = trackCurve.getPointAt(u);
    const tangent = trackCurve.getTangentAt(u).normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);

    const normal = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
    const up = new THREE.Vector3().crossVectors(normal, tangent).normalize();

    const r = TUNNEL_RADIUS - radialMargin;

    const radialDir = new THREE.Vector3()
        .addScaledVector(normal, Math.sin(angle))
        .addScaledVector(up, -Math.cos(angle));

    const pos = pt.clone().addScaledVector(radialDir, r);
    const surfaceUp = radialDir.clone().negate();

    const rotMatrix = new THREE.Matrix4();
    rotMatrix.lookAt(new THREE.Vector3(0, 0, 0), tangent, surfaceUp);
    const quat = new THREE.Quaternion().setFromRotationMatrix(rotMatrix);

    return { pos, quat, tangent, surfaceUp };
}

// Linha de Chegada
const startTrans = getCylindricalTransform(0, 0, 0.1);
const canvas = document.createElement('canvas');
canvas.width = 64; canvas.height = 64;
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#FFF'; ctx.fillRect(0, 0, 64, 64);
ctx.fillStyle = '#111'; ctx.fillRect(0, 0, 32, 32); ctx.fillRect(32, 32, 32, 32);
const finishTex = new THREE.CanvasTexture(canvas);
finishTex.wrapS = finishTex.wrapT = THREE.RepeatWrapping;
finishTex.repeat.set(6, 1);

const finishMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 4),
    new THREE.MeshBasicMaterial({ map: finishTex, side: THREE.DoubleSide })
);
finishMesh.position.copy(startTrans.pos);
finishMesh.quaternion.copy(startTrans.quat);
finishMesh.rotation.x = -Math.PI / 2;
scene.add(finishMesh);

// --- CAIXAS DE ITENS ---
const itemBoxes = [];
const activeProjectiles = [];
const activeTraps = [];

function spawnItemBoxes() {
    const boxGeo = new THREE.BoxGeometry(1.6, 1.6, 1.6);
    const boxMat = new THREE.MeshBasicMaterial({ color: 0xffd700, wireframe: true });

    [0.1, 0.25, 0.45, 0.65, 0.85].forEach(u => {
        [-0.45, 0, 0.45].forEach(angle => {
            const transform = getCylindricalTransform(u, angle, 1.8);
            const box = new THREE.Mesh(boxGeo, boxMat);
            box.position.copy(transform.pos);
            box.quaternion.copy(transform.quat);
            box.userData = { active: true, respawnTimer: 0, u, angle };
            scene.add(box);
            itemBoxes.push(box);
        });
    });
}
spawnItemBoxes();

// --- FABRICAÇÃO DOS KARTS COM FOTOS DA PASTA IMG ---
function createKartMesh(colorHex, faceImagePath) {
    const group = new THREE.Group();

    // Chassi
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 0.45, 2.5),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.3, metalness: 0.3 })
    );
    body.position.y = 0.45;
    group.add(body);

    // Carregamento da textura com fallback caso o caminho falhe
    textureLoader.load(
        faceImagePath,
        (texture) => {
            const spriteMat = new THREE.SpriteMaterial({ map: texture });
            const faceSprite = new THREE.Sprite(spriteMat);
            faceSprite.scale.set(1.5, 1.9, 1);
            faceSprite.position.set(0, 1.5, -0.2);
            group.add(faceSprite);
        },
        undefined,
        () => {
            const headFallback = new THREE.Mesh(
                new THREE.SphereGeometry(0.45, 16, 16),
                new THREE.MeshStandardMaterial({ color: colorHex })
            );
            headFallback.position.set(0, 1.0, -0.2);
            group.add(headFallback);
            console.warn(`Não foi possível carregar a imagem: ${faceImagePath}. Verifique a pasta img/ e use o Live Server.`);
        }
    );

    // Rodas
    const wheelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.3, 16);
    const wheelMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
    const wheels = [];

    [[-0.85, 0.3, 0.7], [0.85, 0.3, 0.7], [-0.85, 0.3, -0.7], [0.85, 0.3, -0.7]].forEach(pos => {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.rotation.z = Math.PI / 2;
        w.position.set(...pos);
        group.add(w);
        wheels.push(w);
    });

    group.userData.wheels = wheels;
    return group;
}

// CORREDORES APONTANDO PARA A PASTA img/
const racers = [
    { name: 'Você', color: 0xff1493, face: 'img/Face1.jpeg', isPlayer: true, mesh: null, speed: 0, progress: 0, angle: 0, lap: 1, currentItem: null, driftTime: 0, isSpinning: false },
    { name: 'Corredora 2', color: 0x00f0ff, face: 'img/Face2.jpeg', isPlayer: false, mesh: null, speed: 32, progress: 0.015, angle: -0.35, lap: 1, isSpinning: false },
    { name: 'Corredora 3', color: 0xffff00, face: 'img/face3.jpeg', isPlayer: false, mesh: null, speed: 30, progress: 0.025, angle: 0.1, lap: 1, isSpinning: false },
    { name: 'Professor/Boss', color: 0x9900ff, face: 'img/face4.jpeg', isPlayer: false, mesh: null, speed: 31, progress: 0.035, angle: 0.35, lap: 1, isSpinning: false }
];

racers.forEach(racer => {
    racer.mesh = createKartMesh(racer.color, racer.face);
    const trans = getCylindricalTransform(racer.progress, racer.angle, 0.4);
    racer.mesh.position.copy(trans.pos);
    racer.mesh.quaternion.copy(trans.quat);
    scene.add(racer.mesh);
});

const player = racers[0];
let raceFinished = false;

// --- ENTRADA ---
const keys = { Up: false, Down: false, Left: false, Right: false, Drift: false };
window.addEventListener('keydown', e => {
    initAudio();
    if (['ArrowUp', 'w', 'W'].includes(e.key)) keys.Up = true;
    if (['ArrowDown', 's', 'S'].includes(e.key)) keys.Down = true;
    if (['ArrowLeft', 'a', 'A'].includes(e.key)) keys.Left = true;
    if (['ArrowRight', 'd', 'D'].includes(e.key)) keys.Right = true;
    if (e.key === ' ' || e.code === 'Space') keys.Drift = true;
    if (['e', 'E'].includes(e.key)) triggerPlayerItem();
});

window.addEventListener('keyup', e => {
    if (['ArrowUp', 'w', 'W'].includes(e.key)) keys.Up = false;
    if (['ArrowDown', 's', 'S'].includes(e.key)) keys.Down = false;
    if (['ArrowLeft', 'a', 'A'].includes(e.key)) keys.Left = false;
    if (['ArrowRight', 'd', 'D'].includes(e.key)) keys.Right = false;
    if (e.key === ' ' || e.code === 'Space') {
        if (player.driftTime > 0.35) {
            player.speed += 20;
            playSFX('boost');
        }
        player.driftTime = 0;
        keys.Drift = false;
    }
});

function triggerPlayerItem() {
    if (!player.currentItem || raceFinished) return;

    if (player.currentItem === 'TURBO') {
        player.speed += 25;
        playSFX('boost');
    } else if (player.currentItem === 'CASCO') {
        const shell = new THREE.Mesh(
            new THREE.SphereGeometry(0.6, 16, 16),
            new THREE.MeshBasicMaterial({ color: 0xff007f })
        );
        shell.userData = {
            progress: (player.progress + 0.01) % 1,
            angle: player.angle,
            speed: 70,
            life: 3.5
        };
        scene.add(shell);
        activeProjectiles.push(shell);
        playSFX('boost');
    } else if (player.currentItem === 'BANANA') {
        const banana = new THREE.Mesh(
            new THREE.ConeGeometry(0.5, 1.0, 8),
            new THREE.MeshBasicMaterial({ color: 0xffff00 })
        );
        const trans = getCylindricalTransform((player.progress - 0.01 + 1) % 1, player.angle, 0.4);
        banana.position.copy(trans.pos);
        banana.quaternion.copy(trans.quat);
        banana.userData = { progress: (player.progress - 0.01 + 1) % 1, angle: player.angle };
        scene.add(banana);
        activeTraps.push(banana);
    }

    player.currentItem = null;
    document.getElementById('item-box').innerText = '?';
}

function spinOutRacer(racer) {
    if (racer.isSpinning) return;
    racer.isSpinning = true;
    playSFX('hit');
    setTimeout(() => { racer.isSpinning = false; }, 1200);
}

// --- FÍSICA E ATUALIZAÇÃO ---
function updateKarts(delta) {
    const maxSpeed = 38.0;
    const accel = 24.0;
    const friction = 0.96;
    const turnRate = 1.1;

    // Jogador
    if (!player.isSpinning && !raceFinished) {
        if (keys.Up) player.speed += accel * delta;
        else if (keys.Down) player.speed -= accel * delta;
        else player.speed *= Math.pow(friction, delta * 60);

        player.speed = Math.max(-8, Math.min(maxSpeed, player.speed));

        let currentTurn = turnRate;
        if (keys.Drift && Math.abs(player.speed) > 5) {
            currentTurn = 1.5;
            player.driftTime += delta;
        }

        if (keys.Left) player.angle -= currentTurn * delta;
        if (keys.Right) player.angle += currentTurn * delta;

        if (Math.abs(player.angle) > MAX_LATERAL_ANGLE) {
            player.angle = Math.sign(player.angle) * MAX_LATERAL_ANGLE;
            if (Math.abs(player.speed) > 8) {
                player.speed *= 0.85;
                playSFX('bump');
            }
        }

        const progressDelta = (player.speed * delta) / trackLength;
        const prevProgress = player.progress;
        player.progress = (player.progress + progressDelta + 1) % 1;

        if (prevProgress > 0.85 && player.progress < 0.15) {
            player.lap++;
            if (player.lap > 3) checkGameOver(player);
        }
    } else if (player.isSpinning) {
        player.speed *= Math.pow(0.85, delta * 60);
        player.progress = (player.progress + (player.speed * delta) / trackLength + 1) % 1;
    }

    const pTrans = getCylindricalTransform(player.progress, player.angle, 0.4);
    player.mesh.position.copy(pTrans.pos);
    player.mesh.quaternion.copy(pTrans.quat);

    if (player.isSpinning) {
        player.mesh.rotateY(15 * delta);
    }

    playerLight.position.copy(player.mesh.position).addScaledVector(pTrans.surfaceUp, 2.5);

    // Bots
    racers.forEach(racer => {
        if (!racer.isPlayer && !raceFinished) {
            if (!racer.isSpinning) {
                const prev = racer.progress;
                racer.progress = (racer.progress + (racer.speed * delta) / trackLength) % 1;
                if (prev > 0.85 && racer.progress < 0.15) {
                    racer.lap++;
                    if (racer.lap > 3) checkGameOver(racer);
                }
            }
            const bTrans = getCylindricalTransform(racer.progress, racer.angle, 0.4);
            racer.mesh.position.copy(bTrans.pos);
            racer.mesh.quaternion.copy(bTrans.quat);
            if (racer.isSpinning) racer.mesh.rotateY(15 * delta);
        }
        racer.mesh.userData.wheels.forEach(w => w.rotation.x += (racer.speed || 20) * delta * 2);
    });

    // Caixas de Itens
    itemBoxes.forEach(box => {
        if (box.userData.active) {
            box.rotation.y += 2.0 * delta;
            if (player.mesh.position.distanceTo(box.position) < 2.8) {
                box.userData.active = false;
                box.visible = false;
                box.userData.respawnTimer = 4.0;

                const items = ['TURBO', 'CASCO', 'BANANA'];
                player.currentItem = items[Math.floor(Math.random() * items.length)];
                const icons = { 'TURBO': '⚡', 'CASCO': '💥', 'BANANA': '🍌' };
                document.getElementById('item-box').innerText = icons[player.currentItem];
                playSFX('item');
            }
        } else {
            box.userData.respawnTimer -= delta;
            if (box.userData.respawnTimer <= 0) {
                box.userData.active = true;
                box.visible = true;
            }
        }
    });

    // Projéteis
    for (let i = activeProjectiles.length - 1; i >= 0; i--) {
        const p = activeProjectiles[i];
        p.userData.progress = (p.userData.progress + (p.userData.speed * delta) / trackLength) % 1;
        p.userData.life -= delta;

        const pTrans = getCylindricalTransform(p.userData.progress, p.userData.angle, 0.8);
        p.position.copy(pTrans.pos);
        p.quaternion.copy(pTrans.quat);

        racers.forEach(racer => {
            if (!racer.isPlayer && p.position.distanceTo(racer.mesh.position) < 3.0) {
                spinOutRacer(racer);
                scene.remove(p);
                activeProjectiles.splice(i, 1);
            }
        });

        if (p.userData.life <= 0 && activeProjectiles.includes(p)) {
            scene.remove(p);
            activeProjectiles.splice(i, 1);
        }
    }

    // Bananas
    for (let i = activeTraps.length - 1; i >= 0; i--) {
        const trap = activeTraps[i];
        if (player.mesh.position.distanceTo(trap.position) < 2.2) {
            spinOutRacer(player);
            scene.remove(trap);
            activeTraps.splice(i, 1);
        }
    }

    document.getElementById('speed').innerText = Math.round(Math.abs(player.speed) * 3.6);
    document.getElementById('lap').innerText = Math.min(player.lap, 3);
    updateLeaderboard();
}

function checkGameOver(winner) {
    if (raceFinished) return;
    raceFinished = true;
    const modal = document.getElementById('game-over-modal');
    const winnerText = document.getElementById('winner-text');
    const winnerSub = document.getElementById('winner-subtext');

    if (winner.isPlayer) {
        winnerText.innerText = 'VITÓRIA! 🏆';
        winnerSub.innerText = 'Você completou o circuito e venceu em 1º Lugar!';
    } else {
        winnerText.innerText = 'DERROTA!';
        winnerSub.innerText = `${winner.name} venceu a corrida.`;
    }
    modal.classList.remove('hidden');
}

function updateLeaderboard() {
    const sorted = [...racers].sort((a, b) => {
        if (b.lap !== a.lap) return b.lap - a.lap;
        return b.progress - a.progress;
    });

    const list = document.getElementById('positions-list');
    list.innerHTML = '';
    sorted.forEach((racer, idx) => {
        const li = document.createElement('li');
        li.innerText = `${idx + 1}º ${racer.name}`;
        if (racer.isPlayer) li.style.color = '#ff007f';
        list.appendChild(li);
    });
}

// --- CÂMERA ---
function updateCamera(delta) {
    const pTrans = getCylindricalTransform(player.progress, player.angle, 0.4);
    const lookAtPos = player.mesh.position.clone().addScaledVector(pTrans.surfaceUp, 1.0);

    const camPos = player.mesh.position.clone()
        .sub(pTrans.tangent.clone().multiplyScalar(6.5))
        .addScaledVector(pTrans.surfaceUp, 2.6);

    camera.position.lerp(camPos, 0.16);
    camera.lookAt(lookAtPos);

    const targetFOV = 65 + (player.speed * 0.3);
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFOV, 0.08);
    camera.updateProjectionMatrix();
}

// --- LOOP PRINCIPAL ---
function animate() {
    requestAnimationFrame(animate);
    const delta = Math.min(clock.getDelta(), 0.1);
    updateKarts(delta);
    updateCamera(delta);
    renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
});

animate();