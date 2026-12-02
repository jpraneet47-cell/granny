(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const startButton = document.getElementById("start-button");
  const restartButton = document.getElementById("restart-button");
  const muteButton = document.getElementById("mute-button");
  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;
  const PLAYER_WIDTH = 27;
  const PLAYER_HEIGHT = 38;

  const LEVELS = [
    {
      name: "CONTROLLED TUTORIAL ROOM",
      shortName: "TUTORIAL",
      steps: 3,
      cycle: 9.6,
      platforms: [
        { x: 0, y: 630, w: WIDTH },
        { x: 65, y: 510, w: 990 },
        { x: 120, y: 390, w: 880 },
        { x: 65, y: 270, w: 990 }
      ],
      ladders: [280, 560, 840],
      stations: [
        { x: 158, platformY: 630, low: 75, high: 90 },
        { x: 895, platformY: 510, low: 75, high: 90 },
        { x: 195, platformY: 390, low: 75, high: 90 }
      ],
      barriers: [
        { x: 560, y: 565, offset: 0 },
        { x: 280, y: 445, offset: 4.8 },
        { x: 840, y: 325, offset: 0 }
      ],
      hoppers: [],
      dormantHoppers: [
        { x: 365, platformY: 270 },
        { x: 760, platformY: 270 }
      ],
      pickups: []
    },
    {
      name: "HIGH-PRESSURE FINALE",
      shortName: "FINALE",
      steps: 6,
      cycle: 7.2,
      platforms: [
        { x: 0, y: 630, w: WIDTH },
        { x: 45, y: 520, w: 1030 },
        { x: 90, y: 410, w: 940 },
        { x: 45, y: 300, w: 1030 },
        { x: 90, y: 190, w: 940 }
      ],
      ladders: [230, 560, 890],
      stations: [
        { x: 155, platformY: 630, low: 70, high: 84 },
        { x: 925, platformY: 520, low: 77, high: 89 },
        { x: 165, platformY: 410, low: 83, high: 96 },
        { x: 945, platformY: 410, low: 68, high: 81 },
        { x: 165, platformY: 300, low: 80, high: 93 },
        { x: 925, platformY: 190, low: 73, high: 87 }
      ],
      barriers: [
        { x: 560, y: 575, offset: 0 },
        { x: 230, y: 465, offset: 3.6 },
        { x: 890, y: 355, offset: 0 },
        { x: 560, y: 245, offset: 3.6 }
      ],
      hoppers: [
        { minX: 335, maxX: 735, platformY: 410, speed: 73, phase: 0.1 },
        { minX: 280, maxX: 800, platformY: 300, speed: 91, phase: 3.2 },
        { minX: 370, maxX: 730, platformY: 190, speed: 65, phase: 1.8 }
      ],
      dormantHoppers: [],
      pickups: [
        { x: 72, platformY: 300, amount: 34 },
        { x: 1030, platformY: 190, amount: 34 }
      ]
    }
  ];

  const keys = new Set();
  let audioContext = null;
  let kettleOscillator = null;
  let kettleGain = null;
  let rumbleOscillator = null;
  let rumbleGain = null;
  let muted = false;
  let previousFrame = 0;
  let releasePending = false;
  let dashPending = false;
  let game;

  function makePlayer(x, y) {
    return {
      x,
      y,
      vx: 0,
      vy: 0,
      facing: 1,
      climbing: false,
      grounded: false,
      dashTime: 0,
      dashCooldown: 0,
      invulnerable: 0,
      integrity: 3,
      walkCycle: 0
    };
  }

  function resetGame(startPlaying) {
    game = {
      mode: startPlaying ? "playing" : "title",
      levelIndex: 0,
      levelStep: 0,
      totalSteps: 0,
      score: 0,
      fuel: 145,
      maxFuel: 180,
      heat: 0,
      boilingStation: null,
      cooldown: 0,
      elapsed: 0,
      levelElapsed: 0,
      transitionTime: 0,
      player: makePlayer(102, 592),
      barriers: [],
      hoppers: [],
      pickups: [],
      debris: [],
      particles: [],
      message: "",
      messageTime: 0,
      shake: 0,
      chainCycle: -1,
      chainCount: 0,
      efficiencyTime: 0,
      lastHurt: -10,
      soundStarted: false,
      finalGrade: ""
    };
    buildLevel();
  }

  function currentLevel() {
    return LEVELS[game.levelIndex];
  }

  function buildLevel() {
    const level = currentLevel();
    game.levelElapsed = 0;
    game.levelStep = 0;
    game.barriers = level.barriers.map((barrier) => ({ ...barrier, phase: "cyan", previousPhase: "cyan" }));
    game.hoppers = level.hoppers.map((hopper) => ({
      ...hopper,
      x: (hopper.minX + hopper.maxX) / 2,
      direction: hopper.phase < 2 ? 1 : -1,
      bladeAngle: 0,
      dropTimer: 1.4 + (hopper.phase % 1.2),
      rumble: 0
    }));
    game.pickups = level.pickups.map((pickup) => ({ ...pickup, y: pickup.platformY - 28, collected: false, bob: 0 }));
    game.player.x = game.levelIndex === 0 ? 102 : 90;
    game.player.y = 592;
    game.player.vx = 0;
    game.player.vy = 0;
    game.player.climbing = false;
    game.heat = 0;
    game.boilingStation = null;
    game.cooldown = 0;
    game.debris = [];
    game.particles = [];
  }

  function startAudio() {
    if (muted) return;
    if (audioContext) {
      if (audioContext.state === "suspended") audioContext.resume();
      game.soundStarted = true;
      return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    audioContext = new AudioCtor();
    if (audioContext.state === "suspended") audioContext.resume();

    kettleOscillator = audioContext.createOscillator();
    kettleGain = audioContext.createGain();
    kettleOscillator.type = "sine";
    kettleOscillator.frequency.value = 140;
    kettleGain.gain.value = 0;
    kettleOscillator.connect(kettleGain);
    kettleGain.connect(audioContext.destination);
    kettleOscillator.start();

    rumbleOscillator = audioContext.createOscillator();
    rumbleGain = audioContext.createGain();
    rumbleOscillator.type = "triangle";
    rumbleOscillator.frequency.value = 48;
    rumbleGain.gain.value = 0;
    rumbleOscillator.connect(rumbleGain);
    rumbleGain.connect(audioContext.destination);
    rumbleOscillator.start();
    game.soundStarted = true;
  }

  function setKettleSound(active) {
    if (!audioContext || !kettleGain || !kettleOscillator) return;
    const now = audioContext.currentTime;
    const volume = active && !muted ? 0.055 : 0;
    kettleGain.gain.cancelScheduledValues(now);
    kettleGain.gain.setTargetAtTime(volume, now, 0.08);
    kettleOscillator.frequency.setTargetAtTime(130 + game.heat * 5.2, now, 0.06);
  }

  function setRumbleSound(active) {
    if (!audioContext || !rumbleGain) return;
    rumbleGain.gain.setTargetAtTime(active && !muted ? 0.018 : 0, audioContext.currentTime, 0.18);
  }

  function soundClick() {
    if (!audioContext || muted) return;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "square";
    oscillator.frequency.setValueAtTime(740, audioContext.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(360, audioContext.currentTime + 0.045);
    gain.gain.setValueAtTime(0.035, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 0.06);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + 0.07);
  }

  function soundTone(frequency, duration, waveform) {
    if (!audioContext || muted) return;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const now = audioContext.currentTime;
    oscillator.type = waveform || "sine";
    oscillator.frequency.setValueAtTime(frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(80, frequency * 0.65), now + duration);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.01);
  }

  function aabb(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function playerBox() {
    return { x: game.player.x, y: game.player.y, w: PLAYER_WIDTH, h: PLAYER_HEIGHT };
  }

  function nearestStation() {
    const level = currentLevel();
    const station = level.stations[game.levelStep];
    if (!station) return null;
    const centerX = game.player.x + PLAYER_WIDTH / 2;
    const centerY = game.player.y + PLAYER_HEIGHT / 2;
    if (Math.abs(centerX - station.x) > 79 || Math.abs(centerY - (station.platformY - 20)) > 67) return null;
    return station;
  }

  function stationIsNear(station) {
    if (!station) return false;
    return Math.abs(game.player.x + PLAYER_WIDTH / 2 - station.x) < 91
      && Math.abs(game.player.y + PLAYER_HEIGHT / 2 - (station.platformY - 20)) < 78;
  }

  function say(message, seconds) {
    game.message = message;
    game.messageTime = seconds || 1.6;
  }

  function spawnParticles(x, y, color, count, speed) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = 24 + Math.random() * (speed || 85);
      game.particles.push({
        x,
        y,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity - 22,
        life: 0.35 + Math.random() * 0.55,
        maxLife: 0.9,
        size: 2 + Math.random() * 4,
        color,
        gravity: 80
      });
    }
  }

  function hurtPlayer(x, y, message) {
    const player = game.player;
    if (player.invulnerable > 0) return;
    player.integrity -= 1;
    player.invulnerable = 1.25;
    player.vx = player.x + PLAYER_WIDTH / 2 < x ? -235 : 235;
    player.vy = -145;
    player.climbing = false;
    game.heat = 0;
    game.boilingStation = null;
    game.shake = 0.3;
    game.lastHurt = game.elapsed;
    say(message, 1.3);
    spawnParticles(player.x + PLAYER_WIDTH / 2, player.y + 20, "#ff986e", 13, 110);
    soundTone(180, 0.18, "sawtooth");
    if (player.integrity <= 0) finishGame(false);
  }

  function triggerOverheat() {
    game.heat = 0;
    game.fuel = Math.max(0, game.fuel - 14);
    game.boilingStation = null;
    game.cooldown = 1.2;
    game.shake = 0.45;
    say("OVERHEAT — VENTING TUBE", 1.5);
    spawnParticles(game.player.x + PLAYER_WIDTH / 2, game.player.y + 4, "#e5f1e8", 24, 125);
    soundTone(510, 0.32, "triangle");
    if (game.fuel <= 0) finishGame(false);
  }

  function completeReading() {
    const station = game.boilingStation;
    game.boilingStation = null;
    if (!station || game.mode !== "playing") return;
    if (!stationIsNear(station)) {
      game.heat = 0;
      say("READING INTERRUPTED — RETURN TO THE TUBE", 1.3);
      return;
    }
    if (game.heat >= station.low && game.heat <= station.high) {
      const cycle = Math.floor(game.levelElapsed / currentLevel().cycle);
      const wasCyan = game.barriers.some((barrier) => barrier.phase === "cyan");
      if (wasCyan && game.chainCycle === cycle) {
        game.chainCount += 1;
      } else {
        game.chainCount = 1;
      }
      game.chainCycle = cycle;
      const chainBonus = game.chainCount >= 2 ? 100 : 0;
      if (chainBonus) {
        game.efficiencyTime = 5;
        game.fuel = Math.min(game.maxFuel, game.fuel + 10);
        say("CHAIN READING — FUEL EFFICIENCY +10", 2);
      } else {
        say("BOILING POINT LOGGED  ·  ELEVATION +1", 1.7);
      }
      game.score += 250 + chainBonus + Math.round(game.fuel);
      game.totalSteps += 1;
      game.levelStep += 1;
      game.heat = 0;
      spawnParticles(station.x, station.platformY - 44, "#91e0c3", 15, 70);
      soundTone(720, 0.2, "sine");
      if (game.levelStep >= currentLevel().steps) {
        if (game.levelIndex === 0) {
          game.mode = "transition";
          game.transitionTime = 2.4;
          say("TUTORIAL COMPLETE — ENTERING THE FINALE", 2.4);
        } else {
          finishGame(true);
        }
      }
    } else {
      const wasHigh = game.heat > station.high;
      game.heat = 0;
      game.chainCount = 0;
      say(wasHigh ? "READING TOO HIGH — LET THE TUBE COOL" : "UNDER-BOIL — HOLD A LITTLE LONGER", 1.6);
      spawnParticles(game.player.x + PLAYER_WIDTH / 2, game.player.y + 4, "#b8d7ce", 7, 42);
      soundTone(280, 0.14, "triangle");
    }
  }

  function finishGame(won) {
    game.mode = won ? "won" : "lost";
    game.heat = 0;
    game.boilingStation = null;
    setKettleSound(false);
    setRumbleSound(false);
    game.finalGrade = won
      ? game.fuel >= 70 && game.player.integrity === 3 ? "MASTER SURVEYOR" : "FIELD SURVEYOR"
      : game.player.integrity <= 0 ? "INTEGRITY LOST" : "BOILER FUEL EXHAUSTED";
    say(won ? "ALL ELEVATION READINGS VERIFIED" : "EXPEDITION ENDED", 3);
    if (won) soundTone(880, 0.35, "sine");
  }

  function updateBarriers(dt) {
    const level = currentLevel();
    const isFinale = game.levelIndex === 1;
    game.barriers.forEach((barrier) => {
      const local = ((game.levelElapsed + barrier.offset) % level.cycle) / level.cycle;
      const nextPhase = local < (isFinale ? 0.47 : 0.54)
        ? "cyan"
        : local < (isFinale ? 0.60 : 0.76) ? "amber" : "red";
      barrier.previousPhase = barrier.phase;
      barrier.phase = nextPhase;
      if (nextPhase === "red" && barrier.previousPhase === "amber") {
        soundClick();
        const box = { x: barrier.x - 31, y: barrier.y - 7, w: 62, h: 17 };
        if (aabb(playerBox(), box)) {
          game.player.vx = game.player.x < barrier.x ? -155 : 155;
          game.player.vy = -105;
          game.player.climbing = false;
          game.shake = Math.max(game.shake, 0.12);
          say("BARRIER LOCK — WATCH THE RELAY", 0.9);
        }
      }
    });
  }

  function updatePlayer(dt) {
    const player = game.player;
    const level = currentLevel();
    const oldX = player.x;
    const left = keys.has("ArrowLeft") || keys.has("KeyA");
    const right = keys.has("ArrowRight") || keys.has("KeyD");
    const up = keys.has("ArrowUp") || keys.has("KeyW");
    const down = keys.has("ArrowDown") || keys.has("KeyS");
    const horizontal = (right ? 1 : 0) - (left ? 1 : 0);
    const vertical = (down ? 1 : 0) - (up ? 1 : 0);
    const speed = player.dashTime > 0 ? 480 : 235;
    const ladder = level.ladders.find((x) => Math.abs(player.x + PLAYER_WIDTH / 2 - x) < 24);

    if (dashPending) {
      dashPending = false;
      if (player.dashCooldown <= 0 && game.heat >= 22 && horizontal !== 0) {
        game.heat -= 22;
        player.dashTime = 0.22;
        player.dashCooldown = 1;
        player.vx = horizontal * 520;
        player.facing = horizontal;
        game.shake = Math.max(game.shake, 0.08);
        spawnParticles(player.x + PLAYER_WIDTH / 2, player.y + 24, "#83dacc", 8, 52);
      } else if (player.dashCooldown <= 0 && horizontal !== 0) {
        say("DASH NEEDS 22% ACCUMULATED TUBE HEAT", 1.3);
      }
    }

    player.dashTime = Math.max(0, player.dashTime - dt);
    player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    if (player.dashTime <= 0) {
      player.vx = horizontal * speed;
    }
    if (horizontal !== 0) player.facing = Math.sign(horizontal);

    if (ladder !== undefined && vertical !== 0 && player.dashTime <= 0) {
      player.climbing = true;
      player.x += (ladder - (player.x + PLAYER_WIDTH / 2)) * Math.min(1, dt * 13);
      player.vy = vertical * 160;
      player.y += player.vy * dt;
    } else if (player.climbing && ladder !== undefined && vertical === 0 && horizontal === 0) {
      player.x += (ladder - (player.x + PLAYER_WIDTH / 2)) * Math.min(1, dt * 13);
      player.vy = 0;
    } else {
      player.climbing = false;
      player.vy += 940 * dt;
      const oldBottom = player.y + PLAYER_HEIGHT;
      player.y += player.vy * dt;
      player.x += player.vx * dt;
      player.grounded = false;
      if (player.vy >= 0) {
        for (const platform of level.platforms) {
          const overlapsX = player.x + PLAYER_WIDTH > platform.x && player.x < platform.x + platform.w;
          if (overlapsX && oldBottom <= platform.y && player.y + PLAYER_HEIGHT >= platform.y) {
            player.y = platform.y - PLAYER_HEIGHT;
            player.vy = 0;
            player.grounded = true;
            break;
          }
        }
      }
    }

    player.x = Math.max(8, Math.min(WIDTH - PLAYER_WIDTH - 8, player.x));
    player.y = Math.max(93, Math.min(HEIGHT - PLAYER_HEIGHT, player.y));
    player.walkCycle += Math.abs(player.vx) * dt * 0.035;

    for (const barrier of game.barriers) {
      if (barrier.phase !== "red") continue;
      const box = { x: barrier.x - 30, y: barrier.y - 7, w: 60, h: 17 };
      if (!aabb(playerBox(), box)) continue;
      const previousCenter = oldX + PLAYER_WIDTH / 2;
      player.x = previousCenter <= barrier.x ? barrier.x - 30 - PLAYER_WIDTH : barrier.x + 30;
      player.vy = 0;
      player.climbing = false;
    }

    if (player.y + PLAYER_HEIGHT >= HEIGHT) {
      player.y = HEIGHT - PLAYER_HEIGHT;
      player.vy = 0;
      player.grounded = true;
    }
  }

  function updateHoppers(dt) {
    for (const hopper of game.hoppers) {
      hopper.x += hopper.direction * hopper.speed * dt;
      if (hopper.x >= hopper.maxX) {
        hopper.x = hopper.maxX;
        hopper.direction = -1;
      } else if (hopper.x <= hopper.minX) {
        hopper.x = hopper.minX;
        hopper.direction = 1;
      }
      hopper.bladeAngle += dt * 8;
      hopper.dropTimer -= dt;
      hopper.rumble = Math.max(0, 1 - Math.abs(hopper.x - (hopper.minX + hopper.maxX) / 2) / ((hopper.maxX - hopper.minX) / 2));
      if (hopper.dropTimer <= 0) {
        game.debris.push({
          x: hopper.x + (Math.random() - 0.5) * 23,
          y: hopper.platformY - 24,
          vx: (Math.random() - 0.5) * 28,
          vy: 25,
          size: 5 + Math.random() * 5
        });
        hopper.dropTimer = 1.8 + Math.random() * 1.5;
      }
      const hopperBox = { x: hopper.x - 24, y: hopper.platformY - 49, w: 48, h: 41 };
      if (aabb(playerBox(), hopperBox)) hurtPlayer(hopper.x, hopper.platformY - 25, "CLOGGED AUGER IMPACT");
    }
  }

  function updateDebris(dt) {
    const platforms = currentLevel().platforms;
    for (let i = game.debris.length - 1; i >= 0; i -= 1) {
      const grain = game.debris[i];
      grain.vy += 350 * dt;
      grain.x += grain.vx * dt;
      grain.y += grain.vy * dt;
      const grainBox = { x: grain.x - grain.size / 2, y: grain.y - grain.size / 2, w: grain.size, h: grain.size };
      if (aabb(playerBox(), grainBox)) {
        hurtPlayer(grain.x, grain.y, "FALLING GRAIN STRUCK");
        game.debris.splice(i, 1);
        continue;
      }
      if (platforms.some((platform) => grain.y >= platform.y && grain.y - grain.vy * dt < platform.y
        && grain.x >= platform.x && grain.x <= platform.x + platform.w)) {
        spawnParticles(grain.x, grain.y, "#d4ad6f", 3, 25);
        game.debris.splice(i, 1);
      } else if (grain.y > HEIGHT) {
        game.debris.splice(i, 1);
      }
    }
  }

  function updatePickups(dt) {
    for (const pickup of game.pickups) {
      pickup.bob += dt * 3;
      if (pickup.collected) continue;
      const pickupBox = { x: pickup.x - 13, y: pickup.y - 17, w: 26, h: 34 };
      if (aabb(playerBox(), pickupBox)) {
        pickup.collected = true;
        game.fuel = Math.min(game.maxFuel, game.fuel + pickup.amount);
        game.score += 50;
        say("BOILER CANISTER +" + pickup.amount + " FUEL", 1.7);
        spawnParticles(pickup.x, pickup.y, "#9fe1af", 14, 75);
        soundTone(640, 0.16, "sine");
      }
    }
  }

  function updateMeasurement(dt) {
    const spaceHeld = keys.has("Space");
    const station = nearestStation();
    if (spaceHeld && station && game.cooldown <= 0) {
      game.boilingStation = station;
    }

    const heating = spaceHeld && stationIsNear(game.boilingStation) && game.cooldown <= 0;
    if (heating) {
      const upperTier = game.player.y < 460;
      const rate = game.levelIndex === 1 && upperTier ? 37 : 45;
      const fuelCost = game.efficiencyTime > 0 ? 5.5 : 8.5;
      game.heat += rate * dt;
      game.fuel = Math.max(0, game.fuel - fuelCost * dt);
      if (game.heat >= 100) triggerOverheat();
      if (game.fuel <= 0) finishGame(false);
    } else if (game.heat > 0) {
      const upperTier = game.player.y < 460;
      const decay = game.levelIndex === 1 && upperTier ? 37 : 20;
      game.heat = Math.max(0, game.heat - decay * dt);
    }
    setKettleSound(heating);

    if (releasePending) {
      releasePending = false;
      completeReading();
    }
  }

  function updateParticles(dt) {
    for (let i = game.particles.length - 1; i >= 0; i -= 1) {
      const particle = game.particles[i];
      particle.life -= dt;
      particle.vy += particle.gravity * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      if (particle.life <= 0) game.particles.splice(i, 1);
    }
  }

  function update(dt) {
    if (game.mode === "transition") {
      game.transitionTime -= dt;
      game.elapsed += dt;
      updateParticles(dt);
      if (game.transitionTime <= 0) {
        game.levelIndex = 1;
        game.player.integrity = Math.max(1, game.player.integrity);
        buildLevel();
        game.mode = "playing";
        say("WIND UP HERE — KEEP THE TUBE HOT", 2);
      }
      return;
    }
    if (game.mode !== "playing") {
      updateParticles(dt);
      return;
    }

    game.elapsed += dt;
    game.levelElapsed += dt;
    game.cooldown = Math.max(0, game.cooldown - dt);
    game.messageTime = Math.max(0, game.messageTime - dt);
    game.shake = Math.max(0, game.shake - dt);
    game.efficiencyTime = Math.max(0, game.efficiencyTime - dt);
    if (game.messageTime <= 0) game.message = "";

    updateBarriers(dt);
    updatePlayer(dt);
    updateMeasurement(dt);
    updateHoppers(dt);
    updateDebris(dt);
    updatePickups(dt);
    updateParticles(dt);
    setRumbleSound(game.hoppers.some((hopper) => hopper.rumble > 0.05));
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    sky.addColorStop(0, "#25393a");
    sky.addColorStop(0.48, "#536357");
    sky.addColorStop(1, "#202e2d");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "rgba(238, 199, 133, .13)";
    ctx.beginPath();
    ctx.arc(890, 175, 102, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 9; i += 1) {
      const x = i * 144 - 31;
      const h = 156 + ((i * 43) % 120);
      ctx.fillStyle = i % 2 ? "#354542" : "#3c4b46";
      ctx.fillRect(x, 500 - h, 105, h);
      ctx.fillStyle = "rgba(218, 183, 120, .12)";
      for (let row = 0; row < 5; row += 1) {
        ctx.fillRect(x + 15, 375 - row * 31, 4, 10);
        ctx.fillRect(x + 85, 375 - row * 31, 4, 10);
      }
      ctx.strokeStyle = "rgba(200, 201, 168, .17)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 53, 500 - h);
      ctx.lineTo(x + 53, 500);
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(230, 201, 151, .08)";
    ctx.fillRect(0, 92, WIDTH, 1);
    ctx.fillRect(0, 612, WIDTH, 2);

    for (let i = 0; i < 6; i += 1) {
      const x = 70 + i * 190;
      ctx.fillStyle = "rgba(15, 25, 26, .18)";
      ctx.fillRect(x, 94, 92, 475);
      ctx.strokeStyle = "rgba(217, 201, 159, .075)";
      ctx.strokeRect(x, 94, 92, 475);
      ctx.beginPath();
      ctx.moveTo(x + 46, 94);
      ctx.lineTo(x + 46, 565);
      ctx.stroke();
    }
  }

  function drawPlatforms() {
    for (const platform of currentLevel().platforms) {
      const gradient = ctx.createLinearGradient(0, platform.y, 0, platform.y + 24);
      gradient.addColorStop(0, "#877e66");
      gradient.addColorStop(0.2, "#5c5b4d");
      gradient.addColorStop(1, "#343d39");
      ctx.fillStyle = gradient;
      ctx.fillRect(platform.x, platform.y, platform.w, 24);
      ctx.fillStyle = "#b09c73";
      ctx.fillRect(platform.x, platform.y, platform.w, 3);
      ctx.fillStyle = "rgba(220, 202, 157, .18)";
      for (let x = platform.x + 18; x < platform.x + platform.w; x += 62) {
        ctx.fillRect(x, platform.y + 9, 2, 4);
      }
      ctx.fillStyle = "rgba(24, 34, 31, .46)";
      ctx.fillRect(platform.x, platform.y + 24, platform.w, 2);
    }
  }

  function drawLadders() {
    const top = 102;
    const bottom = 631;
    for (const x of currentLevel().ladders) {
      ctx.fillStyle = "rgba(15, 24, 24, .26)";
      ctx.fillRect(x - 15, top, 30, bottom - top);
      ctx.strokeStyle = "#b5a981";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x - 11, top);
      ctx.lineTo(x - 11, bottom);
      ctx.moveTo(x + 11, top);
      ctx.lineTo(x + 11, bottom);
      ctx.stroke();
      ctx.strokeStyle = "rgba(219, 201, 157, .66)";
      ctx.lineWidth = 2;
      for (let y = top + 8; y < bottom; y += 18) {
        ctx.beginPath();
        ctx.moveTo(x - 10, y);
        ctx.lineTo(x + 10, y);
        ctx.stroke();
      }
      ctx.fillStyle = "#d1bb89";
      ctx.fillRect(x - 16, top - 4, 32, 5);
    }
  }

  function drawStation(station, index) {
    const x = station.x;
    const base = station.platformY;
    const isNext = index === game.levelStep;
    const isDone = index < game.levelStep;
    const color = isDone ? "#75d3ae" : isNext ? "#d6bb80" : "#89928a";
    const glow = isNext && game.boilingStation === station;

    ctx.save();
    ctx.shadowColor = glow ? "#91e5cb" : "transparent";
    ctx.shadowBlur = glow ? 17 : 0;
    ctx.fillStyle = "#282e2a";
    ctx.fillRect(x - 25, base - 7, 50, 7);
    ctx.fillStyle = "#c2a876";
    ctx.fillRect(x - 22, base - 11, 44, 5);
    ctx.fillStyle = "#6b786b";
    ctx.fillRect(x - 11, base - 47, 22, 36);
    ctx.fillStyle = "#192827";
    ctx.fillRect(x - 6, base - 42, 12, 27);
    ctx.fillStyle = isDone ? "#71ddb1" : "#df9e65";
    ctx.fillRect(x - 3, base - 18 - Math.min(22, game.heat * 0.22), 6, Math.min(22, game.heat * 0.22));
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 15, base - 52, 30, 43);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, base - 57, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1d2927";
    ctx.font = "bold 9px 'DM Mono', monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(isDone ? "✓" : String(index + 1).padStart(2, "0"), x, base - 57);
    ctx.restore();

    ctx.fillStyle = "rgba(16, 26, 26, .66)";
    ctx.fillRect(x - 22, base + 31, 44, 14);
    ctx.fillStyle = isDone ? "#82d9b4" : "#c0c2ae";
    ctx.font = "8px 'DM Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText(isDone ? "LOGGED" : "G1175", x, base + 41);
  }

  function drawBarriers() {
    for (const barrier of game.barriers) {
      const color = barrier.phase === "cyan" ? "#5ce0d2" : barrier.phase === "amber" ? "#ffc56e" : "#f05e61";
      const flicker = barrier.phase === "amber" && Math.sin(game.elapsed * 24 + barrier.x) > 0.15;
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = barrier.phase === "red" ? 14 : 7;
      ctx.fillStyle = "rgba(17, 26, 26, .9)";
      ctx.fillRect(barrier.x - 35, barrier.y - 12, 70, 25);
      ctx.fillStyle = flicker ? "#83704f" : color;
      ctx.fillRect(barrier.x - 30, barrier.y - 6, 60, 12);
      ctx.fillStyle = "#e9e3ce";
      ctx.fillRect(barrier.x - 23, barrier.y - 2, 7, 4);
      ctx.fillRect(barrier.x + 16, barrier.y - 2, 7, 4);
      ctx.restore();
      ctx.fillStyle = color;
      ctx.font = "8px 'DM Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText(barrier.phase.toUpperCase(), barrier.x, barrier.y - 17);
    }
  }

  function drawHopperSprite(hopper, active) {
    const x = hopper.x;
    const y = hopper.platformY - 49;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "#29302b";
    ctx.fillRect(-28, 4, 56, 27);
    ctx.fillStyle = "#9c6e43";
    ctx.fillRect(-24, 8, 48, 17);
    ctx.fillStyle = "#d29a5a";
    ctx.fillRect(-23, 8, 46, 4);
    ctx.fillStyle = "#d5b879";
    ctx.fillRect(-17, 22, 34, 9);
    ctx.fillStyle = "#554b38";
    ctx.fillRect(-8, 30, 16, 10);
    ctx.strokeStyle = "#e1bd79";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-25, 4);
    ctx.lineTo(-18, -5);
    ctx.lineTo(18, -5);
    ctx.lineTo(25, 4);
    ctx.stroke();
    ctx.translate(0, 16);
    ctx.rotate(hopper.bladeAngle || 0);
    ctx.strokeStyle = "#d8d1b3";
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i += 1) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 14);
      ctx.stroke();
    }
    ctx.fillStyle = "#f0ca82";
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "rgba(229, 200, 143, .6)";
    if (active) {
      for (let i = 0; i < 3; i += 1) {
        const grainX = x - 12 + i * 12 + Math.sin(game.elapsed * 5 + i) * 3;
        ctx.beginPath();
        ctx.ellipse(grainX, y + 34 + Math.sin(game.elapsed * 6 + i) * 3, 3, 2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = "rgba(216, 171, 107, .25)";
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(x, hopper.platformY - 5);
      ctx.lineTo(x, Math.min(HEIGHT - 15, hopper.platformY + 92));
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function drawHoppers() {
    for (const hopper of game.hoppers) drawHopperSprite(hopper, true);
    for (const hopper of currentLevel().dormantHoppers) drawHopperSprite(hopper, false);
  }

  function drawPickups() {
    for (const pickup of game.pickups) {
      if (pickup.collected) continue;
      const y = pickup.y + Math.sin(pickup.bob) * 4;
      ctx.save();
      ctx.translate(pickup.x, y);
      ctx.shadowColor = "#8bdfb0";
      ctx.shadowBlur = 12;
      ctx.fillStyle = "#3e745a";
      ctx.fillRect(-9, -13, 18, 25);
      ctx.fillStyle = "#b6df9e";
      ctx.fillRect(-6, -9, 12, 12);
      ctx.fillStyle = "#e2d6a7";
      ctx.fillRect(-4, -17, 8, 5);
      ctx.fillStyle = "#3b4937";
      ctx.font = "bold 8px 'DM Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText("+", 0, 0);
      ctx.restore();
    }
  }

  function drawDebrisAndParticles() {
    for (const grain of game.debris) {
      ctx.fillStyle = "#d6ad70";
      ctx.beginPath();
      ctx.ellipse(grain.x, grain.y, grain.size, grain.size * 0.72, grain.x * 0.01, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const particle of game.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, particle.life / particle.maxLife));
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawPlayer() {
    const player = game.player;
    if (player.invulnerable > 0 && Math.floor(game.elapsed * 18) % 2 === 0) return;
    const x = player.x + PLAYER_WIDTH / 2;
    const y = player.y;
    const step = player.grounded ? Math.sin(player.walkCycle) * 3 : 0;
    ctx.save();
    ctx.translate(x, y);
    if (player.facing < 0) ctx.scale(-1, 1);
    ctx.fillStyle = "rgba(0, 0, 0, .28)";
    ctx.beginPath();
    ctx.ellipse(0, PLAYER_HEIGHT + 1, 16, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#354943";
    ctx.fillRect(-9, 17, 18, 14);
    ctx.fillStyle = "#d9a763";
    ctx.fillRect(-8, 7, 16, 12);
    ctx.fillStyle = "#e8d6ae";
    ctx.beginPath();
    ctx.arc(0, 8, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e0b461";
    ctx.beginPath();
    ctx.arc(0, 5, 9, Math.PI, Math.PI * 2);
    ctx.lineTo(9, 7);
    ctx.lineTo(-9, 7);
    ctx.fill();
    ctx.fillStyle = "#1d302d";
    ctx.fillRect(2, 8, 2, 2);
    ctx.fillStyle = "#374842";
    ctx.fillRect(-7, 29, 6, 7 + step);
    ctx.fillRect(2, 29, 6, 7 - step);
    ctx.fillStyle = "#b98c5d";
    ctx.fillRect(-10, 35 + step, 10, 3);
    ctx.fillRect(2, 35 - step, 10, 3);
    ctx.fillStyle = "#d6e0cb";
    ctx.fillRect(8, 19, 3, 8);
    ctx.restore();
  }

  function drawHeatGauge(station) {
    if (!station || game.mode !== "playing") return;
    const x = Math.max(94, Math.min(WIDTH - 94, station.x));
    const y = Math.max(117, station.platformY - 99);
    const width = 126;
    const left = x - width / 2;
    ctx.fillStyle = "rgba(15, 25, 25, .91)";
    ctx.fillRect(left, y, width, 49);
    ctx.strokeStyle = "#a9aa91";
    ctx.lineWidth = 1;
    ctx.strokeRect(left, y, width, 49);
    ctx.fillStyle = "#e1d8bd";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.textAlign = "left";
    ctx.fillText("TUBE TEMPERATURE", left + 9, y + 13);
    const barX = left + 9;
    const barY = y + 23;
    const barWidth = width - 18;
    ctx.fillStyle = "#384542";
    ctx.fillRect(barX, barY, barWidth, 9);
    ctx.fillStyle = "rgba(106, 215, 171, .42)";
    ctx.fillRect(barX + barWidth * station.low / 100, barY, barWidth * (station.high - station.low) / 100, 9);
    const heatColor = game.heat > station.high ? "#ff725e" : "#ecbd71";
    ctx.fillStyle = heatColor;
    ctx.fillRect(barX, barY, barWidth * Math.min(100, game.heat) / 100, 9);
    ctx.fillStyle = "#d9e2d2";
    ctx.fillRect(barX + barWidth * station.low / 100 - 1, barY - 3, 2, 15);
    ctx.fillRect(barX + barWidth * station.high / 100 - 1, barY - 3, 2, 15);
    ctx.fillStyle = "#ddd5bb";
    ctx.font = "8px 'DM Mono', monospace";
    ctx.textAlign = "right";
    ctx.fillText(Math.floor(game.heat) + "%", left + width - 8, y + 43);
  }

  function drawHud() {
    ctx.fillStyle = "rgba(17, 27, 28, .9)";
    ctx.fillRect(0, 0, WIDTH, 86);
    ctx.fillStyle = "#dcb773";
    ctx.fillRect(0, 84, WIDTH, 2);

    ctx.fillStyle = "#8acdb4";
    ctx.font = "10px 'DM Mono', monospace";
    ctx.textAlign = "left";
    ctx.fillText("G1175  /  FIELD SURVEY", 24, 23);
    ctx.fillStyle = "#e9e5d7";
    ctx.font = "bold 15px 'DM Sans', sans-serif";
    ctx.fillText(currentLevel().shortName, 24, 46);
    ctx.fillStyle = "#99a69d";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.fillText("ELEVATION " + String(game.levelStep).padStart(2, "0") + " / " + currentLevel().steps, 24, 66);

    ctx.fillStyle = "#c9c4ad";
    ctx.fillText("BOILER FUEL", 250, 24);
    ctx.fillStyle = "#394744";
    ctx.fillRect(250, 33, 176, 12);
    const fuelRatio = game.fuel / game.maxFuel;
    ctx.fillStyle = fuelRatio > 0.35 ? "#81c7a8" : "#db9569";
    ctx.fillRect(250, 33, 176 * fuelRatio, 12);
    ctx.strokeStyle = "rgba(224, 222, 201, .5)";
    ctx.strokeRect(250, 33, 176, 12);
    ctx.fillStyle = "#e0dac7";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.fillText(Math.ceil(game.fuel) + " / " + game.maxFuel, 250, 61);

    ctx.fillStyle = "#c9c4ad";
    ctx.fillText("OPERATOR", 468, 24);
    for (let i = 0; i < 3; i += 1) {
      const x = 470 + i * 25;
      ctx.fillStyle = i < game.player.integrity ? "#e39475" : "#49544e";
      ctx.beginPath();
      ctx.arc(x + 6, 42, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#182421";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("✦", x + 6, 45);
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "#c9c4ad";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.fillText("SCORE", 604, 24);
    ctx.fillStyle = "#f0d093";
    ctx.font = "bold 18px 'DM Mono', monospace";
    ctx.fillText(String(game.score).padStart(5, "0"), 604, 49);

    ctx.fillStyle = "#c9c4ad";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.fillText("TOTAL STEPS", 755, 24);
    ctx.fillStyle = "#e9e5d7";
    ctx.font = "bold 18px 'DM Mono', monospace";
    ctx.fillText(String(game.totalSteps).padStart(2, "0") + " / 09", 755, 49);
    ctx.fillStyle = "#a0aaa0";
    ctx.font = "8px 'DM Mono', monospace";
    ctx.fillText("TIME " + formatTime(game.elapsed), 755, 67);

    const cycle = currentLevel().cycle;
    const cyanFraction = game.levelIndex === 1 ? 0.47 : 0.54;
    const amberFraction = game.levelIndex === 1 ? 0.13 : 0.22;
    const pulse = (game.levelElapsed % cycle) / cycle;
    ctx.fillStyle = "#c9c4ad";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.fillText("RELAY CYCLE", 935, 24);
    ctx.fillStyle = "#344440";
    ctx.fillRect(935, 34, 155, 9);
    ctx.fillStyle = "#5cd9cc";
    ctx.fillRect(935, 34, 155 * Math.max(0, cyanFraction - pulse) / cyanFraction, 9);
    ctx.fillStyle = "#e8bd72";
    ctx.fillRect(935 + 155 * cyanFraction, 34, 155 * amberFraction, 9);
    ctx.fillStyle = "#e56d67";
    ctx.fillRect(935 + 155 * (cyanFraction + amberFraction), 34, 155 * (1 - cyanFraction - amberFraction), 9);
    ctx.strokeStyle = "rgba(226, 221, 199, .45)";
    ctx.strokeRect(935, 34, 155, 9);
    ctx.fillStyle = "#d9d2bd";
    ctx.font = "8px 'DM Mono', monospace";
    ctx.fillText("CYAN PASSAGE", 935, 60);
    if (game.efficiencyTime > 0) {
      ctx.fillStyle = "#9cdbad";
      ctx.fillText("EFFICIENCY " + game.efficiencyTime.toFixed(1) + "s", 935, 74);
    }
  }

  function formatTime(seconds) {
    const mins = Math.floor(seconds / 60).toString().padStart(2, "0");
    const secs = Math.floor(seconds % 60).toString().padStart(2, "0");
    return mins + ":" + secs;
  }

  function drawWorldLabels() {
    ctx.font = "9px 'DM Mono', monospace";
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(238, 224, 186, .54)";
    const labels = currentLevel().platforms.slice(1);
    labels.forEach((platform, index) => {
      ctx.fillStyle = "rgba(19, 31, 30, .58)";
      ctx.fillRect(platform.x + 13, platform.y - 19, 80, 14);
      ctx.fillStyle = "rgba(238, 224, 186, .54)";
      ctx.fillText("TERRACE 0" + (index + 1), platform.x + 18, platform.y - 9);
    });
    ctx.fillStyle = "rgba(238, 224, 186, .43)";
    ctx.textAlign = "left";
    ctx.fillText("WEST SILO", 27, 109);
    ctx.textAlign = "right";
    ctx.fillText("EAST SILO", 1087, 109);
  }

  function drawPrompt() {
    if (game.mode !== "playing") return;
    const station = nearestStation();
    let text = game.message;
    let color = game.message.includes("OVERHEAT") || game.message.includes("IMPACT") ? "#ffb08a" : "#e4d4ad";
    if (!text && station) {
      text = keys.has("Space")
        ? "RELEASE SPACE IN THE GREEN BAND TO LOG THIS READING"
        : "HOLD SPACE TO HEAT   ·   RELEASE IN THE GREEN BAND";
      color = "#cce4ce";
    } else if (!text && game.player.dashCooldown <= 0 && game.heat >= 22) {
      text = "SHIFT + DIRECTION  ·  SPEND 22% HEAT TO DASH";
      color = "#9cddd0";
    }
    if (!text) return;
    ctx.fillStyle = "rgba(16, 25, 26, .83)";
    ctx.fillRect(250, 652, 620, 29);
    ctx.strokeStyle = "rgba(213, 192, 147, .36)";
    ctx.strokeRect(250, 652, 620, 29);
    ctx.fillStyle = color;
    ctx.font = "10px 'DM Mono', monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 560, 667);
    ctx.textBaseline = "alphabetic";
  }

  function drawTitleOverlay() {
    ctx.fillStyle = "rgba(9, 17, 19, .74)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "rgba(19, 31, 31, .96)";
    ctx.fillRect(232, 136, 656, 414);
    ctx.strokeStyle = "#aa9b76";
    ctx.lineWidth = 1;
    ctx.strokeRect(232, 136, 656, 414);
    ctx.fillStyle = "#81d2b6";
    ctx.font = "10px 'DM Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText("FIELD MANUAL  ·  INSTRUMENT G1175", WIDTH / 2, 177);
    ctx.fillStyle = "#eee7d2";
    ctx.font = "bold 39px 'DM Sans', sans-serif";
    ctx.fillText("GRANARY HYPSOMETER", WIDTH / 2, 229);
    ctx.fillStyle = "#d1bd8f";
    ctx.font = "13px 'DM Mono', monospace";
    ctx.fillText("NINE ELEVATIONS. TWO SILOS. ONE BOILER.", WIDTH / 2, 260);
    ctx.strokeStyle = "rgba(217, 198, 155, .25)";
    ctx.beginPath();
    ctx.moveTo(307, 280);
    ctx.lineTo(813, 280);
    ctx.stroke();
    ctx.fillStyle = "#b7c1b5";
    ctx.font = "12px 'DM Sans', sans-serif";
    ctx.fillText("Climb the granary, beat the relay, and log each boiling point.", WIDTH / 2, 312);
    ctx.fillText("Keep the tube inside its moving altitude band when you let go.", WIDTH / 2, 332);
    ctx.fillStyle = "#d9c99e";
    ctx.font = "11px 'DM Mono', monospace";
    ctx.fillText("A / D  OR  ← / →     MOVE", WIDTH / 2, 377);
    ctx.fillText("W / S  OR  ↑ / ↓     CLIMB A SHAFT", WIDTH / 2, 402);
    ctx.fillText("HOLD + RELEASE SPACE     BOIL & MEASURE", WIDTH / 2, 427);
    ctx.fillText("SHIFT + DIRECTION     HEAT-POWERED DASH", WIDTH / 2, 452);
    ctx.fillStyle = "#7ec9aa";
    ctx.font = "bold 11px 'DM Mono', monospace";
    ctx.fillText("THREE GUIDED READINGS  →  SIX HIGH-PRESSURE READINGS", WIDTH / 2, 493);
    ctx.fillStyle = "#e3d4ad";
    ctx.font = "10px 'DM Mono', monospace";
    ctx.fillText("SELECT START EXPEDITION BELOW  ·  PRESS ENTER TO BEGIN", WIDTH / 2, 521);
  }

  function drawEndOverlay(won) {
    ctx.fillStyle = "rgba(9, 17, 19, .76)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "rgba(19, 31, 31, .97)";
    ctx.fillRect(284, 184, 552, 334);
    ctx.strokeStyle = won ? "#8acbaa" : "#d28670";
    ctx.strokeRect(284, 184, 552, 334);
    ctx.fillStyle = won ? "#9de0bd" : "#eca27f";
    ctx.font = "10px 'DM Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText(won ? "SURVEY COMPLETE" : "EXPEDITION FAILED", WIDTH / 2, 227);
    ctx.fillStyle = "#eee7d2";
    ctx.font = "bold 34px 'DM Sans', sans-serif";
    ctx.fillText(won ? "THE SILOS ARE MAPPED" : game.finalGrade, WIDTH / 2, 278);
    ctx.fillStyle = "#d0c5a5";
    ctx.font = "13px 'DM Mono', monospace";
    ctx.fillText(game.finalGrade, WIDTH / 2, 316);
    ctx.fillStyle = "#aebbb0";
    ctx.font = "12px 'DM Mono', monospace";
    ctx.fillText("READINGS   " + game.totalSteps + " / 09", WIDTH / 2, 364);
    ctx.fillText("REMAINING FUEL   " + Math.floor(game.fuel), WIDTH / 2, 390);
    ctx.fillText("OPERATOR INTEGRITY   " + game.player.integrity + " / 3", WIDTH / 2, 416);
    ctx.fillText("FIELD TIME   " + formatTime(game.elapsed), WIDTH / 2, 442);
    ctx.fillStyle = "#e0ca9a";
    ctx.fillText("SELECT RESTART OR PRESS ENTER", WIDTH / 2, 479);
  }

  function drawTransitionOverlay() {
    ctx.fillStyle = "rgba(10, 18, 19, .74)";
    ctx.fillRect(0, 86, WIDTH, HEIGHT - 86);
    ctx.textAlign = "center";
    ctx.fillStyle = "#94ddbf";
    ctx.font = "10px 'DM Mono', monospace";
    ctx.fillText("LEVEL 01 VERIFIED", WIDTH / 2, 260);
    ctx.fillStyle = "#eee7d2";
    ctx.font = "bold 39px 'DM Sans', sans-serif";
    ctx.fillText("THE FINALE AWAITS", WIDTH / 2, 315);
    ctx.fillStyle = "#d5c7a4";
    ctx.font = "13px 'DM Mono', monospace";
    ctx.fillText("TIGHTER THERMAL BANDS  ·  FASTER RELAYS  ·  MOVING AUGERS", WIDTH / 2, 355);
    ctx.fillStyle = "#f0d59a";
    ctx.font = "11px 'DM Mono', monospace";
    ctx.fillText("RECALIBRATING PRESSURE SYSTEMS…", WIDTH / 2, 411);
  }

  function render() {
    ctx.save();
    if (game.shake > 0) {
      ctx.translate((Math.random() - 0.5) * game.shake * 17, (Math.random() - 0.5) * game.shake * 13);
    }
    drawBackground();
    drawLadders();
    drawPlatforms();
    drawWorldLabels();
    currentLevel().stations.forEach(drawStation);
    drawPickups();
    drawHoppers();
    drawBarriers();
    drawDebrisAndParticles();
    drawPlayer();
    drawHud();
    drawHeatGauge(nearestStation());
    drawPrompt();

    if (game.mode === "title") drawTitleOverlay();
    if (game.mode === "transition") drawTransitionOverlay();
    if (game.mode === "won") drawEndOverlay(true);
    if (game.mode === "lost") drawEndOverlay(false);
    ctx.restore();
  }

  function frame(timestamp) {
    const dt = previousFrame === 0 ? 0 : Math.min(0.033, (timestamp - previousFrame) / 1000);
    previousFrame = timestamp;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  function beginExpedition() {
    resetGame(true);
    keys.clear();
    releasePending = false;
    dashPending = false;
    startAudio();
    canvas.focus();
    startButton.textContent = "Expedition active";
  }

  startButton.addEventListener("click", beginExpedition);
  restartButton.addEventListener("click", beginExpedition);
  muteButton.addEventListener("click", () => {
    muted = !muted;
    muteButton.textContent = muted ? "Sound off" : "Sound on";
    muteButton.setAttribute("aria-pressed", String(muted));
    if (muted) {
      setKettleSound(false);
      setRumbleSound(false);
    } else if (game.mode === "playing") {
      startAudio();
    }
  });

  canvas.addEventListener("pointerdown", () => canvas.focus());
  window.addEventListener("keydown", (event) => {
    const key = event.code;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(key)) event.preventDefault();
    if ((game.mode === "title" || game.mode === "won" || game.mode === "lost") && key === "Enter") {
      beginExpedition();
      return;
    }
    if (key === "ShiftLeft" || key === "ShiftRight") dashPending = true;
    if (key === "Space" && !keys.has("Space")) {
      if (game.mode === "title") {
        beginExpedition();
        return;
      }
    }
    keys.add(key);
  });
  window.addEventListener("keyup", (event) => {
    if (event.code === "Space" && keys.has("Space")) releasePending = true;
    keys.delete(event.code);
    if (event.code === "ShiftLeft" || event.code === "ShiftRight") keys.delete(event.code);
  });
  window.addEventListener("blur", () => {
    if (keys.has("Space")) releasePending = true;
    keys.clear();
  });

  resetGame(false);
  requestAnimationFrame(frame);
})();
