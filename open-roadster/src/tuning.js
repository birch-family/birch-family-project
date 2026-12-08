// Every gameplay knob in one place, so tuning the feel never means hunting through physics code.
// Units: metres, seconds, kilograms. Speeds are m/s (× 2.237 for mph).

export const TUNING = {
  dt: 1 / 120, // fixed physics step
  gravity: 20, // a bit stronger than real (9.8) so jumps feel snappy, not floaty

  // ---- the Roadster
  carMass: 2200,
  carRadius: 1.05, // the car collides as two circles (front + rear) …
  carCircleOffset: 1.15, // … this far ahead of / behind its centre
  carHeight: 1.3,
  stepUp: 0.7, // ledges lower than this are driven up onto (kerbs, ramp edges, rubble roofs)
  rampLaunch: 1.35, // leaving a ramp, upward speed is multiplied by this (bigger, more fun jumps)

  accel: 16,
  topSpeed: 50, // ~112 mph without the booster
  brakeDecel: 32,
  reverseAccel: 12,
  reverseSpeed: 14,
  coastDecel: 2.5,
  rollDrag: 0.04,
  aeroDrag: 0.0005,

  grip: 10, // how fast sideways sliding is killed (1/s); lower = driftier
  handbrakeGrip: 1.2,
  gripConvert: 0.4, // share of killed sideways speed fed back into forward speed (arcade feel)
  yawRate: 2.3, // rad/s at full lock
  steerFullSpeed: 6, // steering reaches full strength at this speed …
  steerHighSpeed: 45, // … and is gently reduced above it so the car stays stable

  // ---- SpaceX-style thrusters
  boostAccel: 34,
  boostTopSpeed: 105, // ~235 mph
  overSpeedDecay: 0.7, // how quickly speed above topSpeed bleeds off once boost stops
  jetLaunch: 7, // instant upward pop when the lift jets fire on the ground
  jetAccel: 32, // upward thrust while held (gravity is 20, so the car climbs)
  jetMaxClimb: 16,
  airYawRate: 1.9,
  airGrip: 1.3, // in the air, velocity slowly swings round to where the nose points
  airThrottle: 6,
  airDrag: 0.02,

  fuelMax: 100,
  jetDrain: 18, // per second
  boostDrain: 14,
  fuelRegenGround: 30,
  fuelRegenAir: 8,
  fuelRelock: 20, // after running dry, thrusters wait until the tank is back to this

  // ---- crashing into things
  restitution: 0.15, // bounce off things that don't break
  breakDrag: 1.0, // 1 = real momentum loss when smashing a block; lower = plough through more
  poundSpeed: 15, // landing faster than this onto a roof smashes through it
  collapseRatio: 0.45, // a building falls down once its ground floor is below this share
  playerImpactScale: 0.45, // the player loses only this share of a real car-crash speed loss
  wreckSpeed: 5, // closing speed that turns a traffic car into a tumbling wreck
  launchUp: 0.3, // share of impact speed that throws a wrecked car upward
  maxLaunch: 22,

  // ---- debris
  debrisBounce: 0.25,
  debrisFriction: 0.55, // horizontal speed kept per bounce/scrape
  maxActiveDebris: 700, // past this, the oldest moving pieces are put to sleep
  debrisKick: 1.05, // debris the car drives into leaves at this share of the car's speed

  // ---- traffic
  trafficCount: 40, // the map is bigger now
  trafficMass: 1300,
  trafficRadius: 1.6,
  trafficSpeedMin: 10,
  trafficSpeedMax: 16,
  wreckRespawnSecs: 15,

  // ---- balloons
  balloonRadius: 4,
  balloonRespawnSecs: 40,
};

// Per-material numbers. strength = impact speed (m/s, straight on) needed to smash a block.
export const MATERIALS = {
  wood: { strength: 2.5, mass: 90, points: 5 },
  brick: { strength: 7, mass: 220, points: 10 },
  concrete: { strength: 9, mass: 300, points: 12 },
  glass: { strength: 10, mass: 260, points: 15 },
  metal: { strength: 6, mass: 150, points: 10 },
  hay: { strength: 0.5, mass: 25, points: 2 },
  crate: { strength: 1, mass: 40, points: 3 },
  lamp: { strength: 1, mass: 30, points: 2 },
  fence: { strength: 0.5, mass: 20, points: 1 },
  trunk: { strength: 3, mass: 120, points: 4 },
  leaves: { strength: 0.3, mass: 30, points: 1 },
};

export const POINTS = { carWreck: 100, buildingDown: 500, airPerSec: 50, balloon: 150 };

export const mph = (ms) => ms * 2.23694;
