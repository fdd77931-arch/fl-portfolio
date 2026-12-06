// Fish use real animation time. Observation time belongs to the environment;
// it never appears in this module. Units are metres and seconds throughout.
export const FISH_STEP = 1 / 120;
export const FISH_LIMITS = Object.freeze({
  minimumSurface: -.32,
  extent: 1.9,
  maxAcceleration: .13,
  maxTurnRate: 1.35,
  maxCurrent: .055,
  surfaceClearance: .1,
  bedClearance: .09,
});

const TAU = Math.PI * 2;
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const angleDifference = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const copy = value => JSON.parse(JSON.stringify(value));

function hashSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return (seed >>> 0) || 1;
  let h = 2166136261;
  for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) || 1;
}

function random(state) {
  let x = state.randomState;
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  state.randomState = x >>> 0;
  return state.randomState / 4294967296;
}

/** A small, deterministic shoal. currentAt returns {x,z} or [x,z], in m/s. */
export function createFishMotion({
  count = 7,
  lengthAt = null,
  schoolingAt = () => 0,
  seed = 0x4e49544f,
  floorHeight = () => -.95,
  currentAt = () => ({x: 0, z: 0}),
  minimumSurface = FISH_LIMITS.minimumSurface,
  extent = FISH_LIMITS.extent,
  verticalRadius = radius => radius,
  bedClearance = FISH_LIMITS.bedClearance,
  surfaceClearance = FISH_LIMITS.surfaceClearance,
  verticalMargin = .035,
  placementSpan = .07,
  initialPositionAt = null,
  floorBound = null,
  targetBiasAt = () => ({x:0,z:0,speed:1}),
  terrainAvoidance = false,
  verticalSpeed = .008,
  verticalAcceleration = .012,
} = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 32) throw new Error('Fish count must be between 1 and 32');
  const initialSeed = hashSeed(seed);
  const fish = [];
  let accumulator = 0, elapsedSeconds = 0, steps = 0, safetyStops = 0, discardedFrames = 0;

  // A bounding sphere includes both tail tips and fins at maximum bend. The
  // terrain is sampled around it, not just underneath the fish's centre.
  function floorUnder(x, z, radius) {
    if(floorBound)return floorBound(x,z,radius);
    let high = floorHeight(x, z);
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      high = Math.max(high, floorHeight(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius));
    }
    return high;
  }

  function verticalRange(x, z, radius) {
    return [floorUnder(x, z, radius) + verticalRadius(radius) + bedClearance,
      minimumSurface - verticalRadius(radius) - surfaceClearance];
  }

  function legalPosition(position, radius) {
    if (![position.x, position.y, position.z].every(Number.isFinite)) return false;
    if (Math.abs(position.x) + radius > extent || Math.abs(position.z) + radius > extent) return false;
    const [low, high] = verticalRange(position.x, position.z, radius);
    return position.y >= low - 1e-9 && position.y <= high + 1e-9;
  }

  function legalPath(from, to, radius, samples = 10) {
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      if (!legalPosition({x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t}, radius)) return false;
    }
    return true;
  }

  function chooseIntent(f) {
    const bias=targetBiasAt(f.position)||{};
    f.intent = random(f) < .13 ? 'hover' : 'cruise';
    f.intentRemaining = 3 + random(f) * 5;
    f.targetSpeed = (bias.speed??1)*f.length * (f.intent === 'hover' ? .12 + random(f) * .16 : .65 + random(f) * .45);
    for (let attempt = 0; attempt < 18; attempt++) {
      const angle = f.heading + (random(f) - .5) * (attempt < 10 ? 2.65 : TAU);
      const distance = .32 + random(f) * .68;
      const target = {
        x: clamp(f.position.x + Math.cos(angle) * distance+(bias.x||0), -extent + .34, extent - .34),
        y: f.position.y + (random(f) - .5) * .14,
        z: clamp(f.position.z + Math.sin(angle) * distance+(bias.z||0), -extent + .34, extent - .34),
      };
      const [low, high] = verticalRange(target.x, target.z, f.radius);
      if (high <= low) continue;
      target.y = clamp(target.y, low + Math.min(verticalMargin,(high-low)*.2), high - Math.min(verticalMargin,(high-low)*.2));
      if (Math.hypot(target.x - f.position.x, target.z - f.position.z) < .14) continue;
      if (legalPath(f.position, target, f.radius)) { f.goal = target; return; }
    }
    // Normally unreachable in the broad sand basin. Keep a stationary legal
    // goal instead of teleporting when a custom terrain has no viable route.
    f.goal = {...f.position};
    f.targetSpeed = f.length * .12;
    f.intentRemaining = 1;
  }

  for (let i = 0; i < count; i++) {
    const f = {id: i, randomState: hashSeed(initialSeed + Math.imul(i + 1, 0x9e3779b9))};
    f.length = lengthAt ? clamp(lengthAt(i,()=>random(f)),.10,.20) : .12 + random(f) * .03;
    f.radius = f.length * .59;
    f.colorVariation = random(f);
    f.preferredSpeed = f.length * (.72 + random(f) * .35);
    f.spacing = .24 + random(f) * .10;
    f.heading = random(f) * TAU;
    f.phase = random(f) * TAU;
    f.roll = 0; f.pitch = 0; f.angularVelocity = 0;
    let placed = false;
    for (let attempt = 0; attempt < 160; attempt++) {
      // Begin with five discoverable fish in the shared desktop/mobile centre
      // and two farther out. This affects only entry composition; every fish
      // subsequently explores the entire connected water domain.
      const central = i < Math.ceil(count * .7);
      const candidate = initialPositionAt?.(i,attempt,()=>random(f));
      const x = candidate?.x ?? (random(f) - .5) * (central ? 1.18 : 2.65);
      const z = candidate?.z ?? (random(f) - .5) * (central ? 1.48 : 1.78) - .14;
      const [low, high] = verticalRange(x, z, f.radius);
      if (high - low < placementSpan) continue;
      const y = low + (high - low) * (.3 + random(f) * .4);
      if (fish.some(other => Math.hypot(x - other.position.x, z - other.position.z) < .31)) continue;
      f.position = {x, y, z}; placed = true; break;
    }
    if (!placed) throw new Error('The fish need a connected permanently submerged water volume');
    if(terrainAvoidance){
      const ahead={x:f.position.x+Math.cos(f.heading)*.30,y:f.position.y,z:f.position.z+Math.sin(f.heading)*.30};
      if(!legalPath(f.position,ahead,f.radius,6)){
        const gx=floorHeight(f.position.x+.02,f.position.z)-floorHeight(f.position.x-.02,f.position.z);
        const gz=floorHeight(f.position.x,f.position.z+.02)-floorHeight(f.position.x,f.position.z-.02);
        f.heading=Math.atan2(-gz,-gx);
      }
    }
    f.speed = f.preferredSpeed;
    f.velocity = {x: Math.cos(f.heading) * f.speed, y: 0, z: Math.sin(f.heading) * f.speed};
    f.worldVelocity = {...f.velocity};
    chooseIntent(f);
    // Initial intentions are staggered as well as individually seeded.
    f.intentRemaining *= .3 + random(f) * .7;
    fish.push(f);
  }

  function readCurrent(position) {
    const value = currentAt(position.x, position.z) || {};
    let x = Array.isArray(value) ? value[0] : value.x;
    let z = Array.isArray(value) ? value[value.length > 2 ? 2 : 1] : value.z;
    if (!Number.isFinite(x)) x = 0;
    if (!Number.isFinite(z)) z = 0;
    const magnitude = Math.hypot(x, z), scale = magnitude > FISH_LIMITS.maxCurrent ? FISH_LIMITS.maxCurrent / magnitude : 1;
    return {x: x * scale, z: z * scale};
  }

  function fixedStep() {
    const prior = fish.map(f => ({position: {...f.position}, velocity: {...f.worldVelocity}, heading: f.heading, radius: f.radius}));
    for (const f of fish) {
      f.intentRemaining -= FISH_STEP;
      const goalDistance = Math.hypot(f.goal.x - f.position.x, f.goal.z - f.position.z);
      if (f.intentRemaining <= 0 || goalDistance < .085) chooseIntent(f);
      const dx = f.goal.x - f.position.x, dz = f.goal.z - f.position.z, distance = Math.hypot(dx, dz) || 1;
      let steerX = dx / distance, steerZ = dz / distance, avoidance = 0;
      let groupX = 0, groupZ = 0, alignX = 0, alignZ = 0, neighbors = 0;
      for (let j = 0; j < prior.length; j++) {
        if (j === f.id) continue;
        const other = prior[j];
        const sx = f.position.x - other.position.x, sz = f.position.z - other.position.z;
        const separation = Math.hypot(sx, sz);
        const futureX = sx + (f.worldVelocity.x - other.velocity.x) * .65;
        const futureZ = sz + (f.worldVelocity.z - other.velocity.z) * .65;
        const predicted = Math.hypot(futureX, futureZ);
        const separationY = Math.abs(f.position.y - other.position.y);
        if (Math.min(separation, predicted) < f.spacing + .09 && separationY < .12) {
          const risk = clamp(1 - Math.min(separation, predicted) / (f.spacing + .09), 0, 1);
          // Predictive lateral avoidance produces an arc before a collision.
          // The same passing side for an approaching pair breaks deadlocks.
          const inverse = 1 / Math.max(separation, .001);
          steerX += (sx * inverse * 2.1 - sz * inverse * .7) * risk * risk * 4;
          steerZ += (sz * inverse * 2.1 + sx * inverse * .7) * risk * risk * 4;
          avoidance = Math.max(avoidance, risk);
        }
        if (separation < .82 && separation > f.spacing) {
          groupX += other.position.x; groupZ += other.position.z;
          alignX += Math.cos(other.heading); alignZ += Math.sin(other.heading); neighbors++;
        }
      }
      if (neighbors) {
        const schooling=clamp(schoolingAt(),0,1);
        steerX += (groupX / neighbors - f.position.x) * (.13+.35*schooling) + alignX / neighbors * (.06+.18*schooling);
        steerZ += (groupZ / neighbors - f.position.z) * (.13+.35*schooling) + alignZ / neighbors * (.06+.18*schooling);
      }

      // These are the outer, off-camera water bounds, not screen boundaries.
      // Turn well before them; there is no wraparound, bounce or respawn.
      const edgeStart = extent - .6;
      const edgeX = Math.max(0, Math.abs(f.position.x) - edgeStart) / .38;
      const edgeZ = Math.max(0, Math.abs(f.position.z) - edgeStart) / .38;
      steerX -= Math.sign(f.position.x) * edgeX * edgeX * 7;
      steerZ -= Math.sign(f.position.z) * edgeZ * edgeZ * 7;
      const ahead = {x: f.position.x + Math.cos(f.heading) * .22,
        y: f.position.y, z: f.position.z + Math.sin(f.heading) * .22};
      if (!legalPath(f.position, ahead, f.radius, 4)) {
        // Escape perpendicular to the local uphill gradient, then head back
        // into the open basin. Do not command a position correction.
        const gradientX = floorHeight(ahead.x + .03, ahead.z) - floorHeight(ahead.x - .03, ahead.z);
        const gradientZ = floorHeight(ahead.x, ahead.z + .03) - floorHeight(ahead.x, ahead.z - .03);
        steerX -= gradientX * 55 + f.position.x * 1.8;
        steerZ -= gradientZ * 55 + f.position.z * 1.8;
        avoidance = Math.max(avoidance, .55);
      }

      if(terrainAvoidance){
        const [bottom,top]=verticalRange(ahead.x,ahead.z,f.radius);
        // A deep-swimming fish must anticipate the rising bed even where the
        // overall water column could fit it. Steer before vertical clearance
        // runs out, rather than relying on the last-resort contact guard.
        const clearance=Math.min(top-bottom,f.position.y-bottom);
        const risk=clamp((.060-clearance)/.060,0,1);
        const gx=floorHeight(ahead.x+.02,ahead.z)-floorHeight(ahead.x-.02,ahead.z);
        const gz=floorHeight(ahead.x,ahead.z+.02)-floorHeight(ahead.x,ahead.z-.02);
        const gradient=Math.hypot(gx,gz)||1;
        steerX-=gx/gradient*risk*4;steerZ-=gz/gradient*risk*4;
      }
      const desiredHeading = Math.atan2(steerZ, steerX);
      const remainingTurn = Math.abs(angleDifference(desiredHeading, f.heading));
      const approach = clamp(distance / .2, .35, 1);
      const desiredSpeed = f.targetSpeed * approach * (1 - avoidance * .6) * (1 - clamp(remainingTurn / Math.PI, 0, 1) * .38);
      const speedDelta = clamp(desiredSpeed - f.speed, -FISH_LIMITS.maxAcceleration * .43 * FISH_STEP, FISH_LIMITS.maxAcceleration * .43 * FISH_STEP);
      const nextSpeed = Math.max(f.length * .06, f.speed + speedDelta);
      const turnLimit = Math.min(FISH_LIMITS.maxTurnRate, FISH_LIMITS.maxAcceleration * .78 / Math.max(nextSpeed, f.speed, .012));
      const turn = clamp(angleDifference(desiredHeading, f.heading), -turnLimit * FISH_STEP, turnLimit * FISH_STEP);
      f.heading = Math.atan2(Math.sin(f.heading + turn), Math.cos(f.heading + turn));
      f.speed = nextSpeed;
      f.angularVelocity = turn / FISH_STEP;
      const [low, high] = verticalRange(f.position.x, f.position.z, f.radius);
      const desiredY = clamp(f.goal.y, low + Math.min(verticalMargin,(high-low)*.2), high - Math.min(verticalMargin,(high-low)*.2));
      const desiredVertical = clamp((desiredY - f.position.y) * .32, -verticalSpeed, verticalSpeed);
      f.velocity = {x: Math.cos(f.heading) * f.speed,
        y: f.velocity.y + clamp(desiredVertical - f.velocity.y, -verticalAcceleration * FISH_STEP, verticalAcceleration * FISH_STEP),
        z: Math.sin(f.heading) * f.speed};
      const current = readCurrent(f.position);
      f.worldVelocity = {x: f.velocity.x + current.x, y: f.velocity.y, z: f.velocity.z + current.z};
      const next = {x: f.position.x + f.worldVelocity.x * FISH_STEP,
        y: f.position.y + f.worldVelocity.y * FISH_STEP,
        z: f.position.z + f.worldVelocity.z * FISH_STEP};
      if (legalPath(f.position, next, f.radius, 2)) f.position = next;
      else {
        // Last-resort contact guard for an invalid custom terrain/current.
        // It holds at the last safe point and requests a new route; ordinary
        // basin motion should never reach this guard (reported in diagnostics).
        safetyStops++; f.intentRemaining = 0;
      }
      const speedInLengths = f.speed / f.length;
      f.phase = (f.phase + TAU * (.7 + speedInLengths * 1.5) * FISH_STEP) % TAU;
      f.roll += (clamp(-f.angularVelocity * .065, -.085, .085) - f.roll) * .035;
      f.pitch += (clamp(Math.atan2(f.velocity.y, Math.max(f.speed, .025)), -.11, .11) - f.pitch) * .028;
    }
    elapsedSeconds += FISH_STEP; steps++;
  }

  function update(dt, animate = true) {
    if (!animate || !Number.isFinite(dt) || dt <= 0) return 0;
    // A background gap is discarded, not fast-forwarded or replayed.
    if (dt > .25) { discardedFrames++; return 0; }
    accumulator += Math.min(dt, .05);
    let done = 0;
    while (accumulator + 1e-12 >= FISH_STEP && done < 6) {
      fixedStep(); accumulator = Math.max(0, accumulator - FISH_STEP); done++;
    }
    if (accumulator < 1e-12) accumulator = 0;
    return done;
  }

  function diagnostics() {
    let minimumGap = Infinity;
    for (let i = 0; i < fish.length; i++) for (let j = i + 1; j < fish.length; j++) {
      const a = fish[i], b = fish[j];
      minimumGap = Math.min(minimumGap, Math.hypot(a.position.x - b.position.x,
        a.position.y - b.position.y, a.position.z - b.position.z) - a.radius - b.radius);
    }
    return {count: fish.length, seed: initialSeed, elapsedSeconds, steps, safetyStops, discardedFrames,
      allSubmerged: fish.every(f => legalPosition(f.position, f.radius)),
      minimumBoundingGap: Number.isFinite(minimumGap) ? minimumGap : null,
      states: fish.map(f => ({id: f.id, position: {...f.position}, length: f.length,
        speedBodyLengths: f.speed / f.length, heading: f.heading, intent: f.intent}))};
  }

  function snapshot() {
    return copy({version: 1, seed: initialSeed, accumulator, elapsedSeconds, steps, safetyStops, discardedFrames, fish});
  }

  function restore(saved) {
    if (saved?.version !== 1 || !Array.isArray(saved.fish) || saved.fish.length !== fish.length) return false;
    if (!saved.fish.every((f, i) => f.id === i && Number.isFinite(f.length) && f.length > 0 && Number.isFinite(f.radius)
      && legalPosition(f.position, f.radius) && [f.heading, f.phase, f.speed, f.randomState, f.intentRemaining,
        f.velocity?.x, f.velocity?.y, f.velocity?.z, f.goal?.x, f.goal?.y, f.goal?.z].every(Number.isFinite))) return false;
    for (let i = 0; i < fish.length; i++) Object.assign(fish[i], copy(saved.fish[i]));
    accumulator = clamp(saved.accumulator || 0, 0, FISH_STEP);
    elapsedSeconds = saved.elapsedSeconds || 0; steps = saved.steps || 0;
    safetyStops = saved.safetyStops || 0; discardedFrames = saved.discardedFrames || 0;
    return true;
  }

  return {fish, update, diagnostics, snapshot, restore, legalPosition, legalPath, verticalRange};
}
