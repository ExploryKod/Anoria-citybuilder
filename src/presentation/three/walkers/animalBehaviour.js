/**
 * What an animal of the map does, moment after moment: it eats, looks around, lies down, takes a few steps, runs from people. Pure: it draws nothing and knows no model.
 * Everything it can do, how often and how fast, is its `behaviour` in assets/walkerAssets.js (WILDLIFE).
 *
 * @typedef {{ x: number, y: number }} Spot a point of the map, in tiles
 * @typedef {{ clip: string, seconds?: readonly [number, number], once?: boolean }} ActStep a clip played for a time drawn between two, or `once` through
 * @typedef {{ weight: number, steps?: ReadonlyArray<ActStep>, move?: readonly [number, number] }} Act `move`: it goes that many spots further instead
 * @typedef {{ acts: ReadonlyArray<Act>, walk: { clip: string, speed: number }, flee: null | { clip: string, speed: number, tiles: number, cornered: string } }} Behaviour
 * @typedef {{ at: Spot, spot: Spot, yaw: number, clip: string, time: number, once: boolean, until: number, steps: ActStep[], moves: number, target: Spot | null, fleeing: boolean }} Animal
 *
 * @typedef {{
 *   behaviour: Behaviour, random: () => number, secondsOf: (clip: string) => number,
 *   nextSpots: (animal: Animal) => Spot[], threats: ReadonlyArray<Spot>,
 * }} Surroundings `nextSpots`: where it may go from where it is, next to it and free
 */

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** @param {Spot} spot @param {number} yaw @param {string} clip @returns {Animal} */
export function newAnimal(spot, yaw, clip) {
  return { at: { ...spot }, spot, yaw, clip, time: 0, once: false, until: 0, steps: [], moves: 0, target: null, fleeing: false };
}

function play(animal, clip, { once = false, seconds }) {
  Object.assign(animal, { clip, once, time: 0, until: seconds });
}

function between([least, most], random) {
  return least + (most - least) * random();
}

function head(animal, target, { clip }) {
  animal.target = target;
  if (animal.clip !== clip) play(animal, clip, { seconds: Infinity });
  animal.yaw = Math.atan2(target.x - animal.at.x, target.y - animal.at.y);
}

/** The next thing it does. */
function choose(animal, { behaviour, random, nextSpots, secondsOf }) {
  if (animal.moves > 0) {
    animal.moves -= 1;
    const spots = nextSpots(animal);
    if (spots.length > 0) {
      head(animal, spots[Math.floor(random() * spots.length)], behaviour.walk);
      return;
    }
    animal.moves = 0;
  }
  if (animal.steps.length === 0) {
    let draw = random() * behaviour.acts.reduce((sum, act) => sum + act.weight, 0);
    const act = behaviour.acts.find(({ weight }) => (draw -= weight) < 0) ?? behaviour.acts[behaviour.acts.length - 1];
    if (act.move) {
      animal.moves = Math.round(between(act.move, random));
      // Nowhere to go: it stays as it is a moment, and chooses again
      if (nextSpots(animal).length > 0) {
        choose(animal, { behaviour, random, nextSpots, secondsOf });
        return;
      }
      animal.moves = 0;
      animal.until = animal.time + 1;
      return;
    }
    animal.steps = [...act.steps];
  }
  const step = animal.steps.shift();
  play(animal, step.clip, { once: step.once, seconds: step.once ? secondsOf(step.clip) : between(step.seconds, random) });
}

/** Someone is near: it runs to the free spot next to it that is the farthest from them; cornered, it stays and shows its fear. */
function flee(animal, { behaviour, nextSpots }, threat) {
  const away = nextSpots(animal).filter((spot) => distance(spot, threat) > distance(animal.at, threat)).sort((a, b) => distance(b, threat) - distance(a, threat));
  Object.assign(animal, { steps: [], moves: 0, fleeing: true });
  if (away.length > 0) head(animal, away[0], behaviour.flee);
  else if (animal.clip !== behaviour.flee.cornered) play(animal, behaviour.flee.cornered, { seconds: Infinity });
}

/**
 * @param {Animal} animal changed in place
 * @param {number} seconds since the last time
 * @param {Surroundings} around
 */
export function liveOn(animal, seconds, around) {
  const { behaviour, threats } = around;
  animal.time += seconds;
  const threat = behaviour.flee
    ? threats.filter((one) => distance(one, animal.at) < behaviour.flee.tiles).sort((a, b) => distance(a, animal.at) - distance(b, animal.at))[0]
    : undefined;

  if (animal.target) {
    // Surprised on its way: it ends the step it is on, running
    if (threat && !animal.fleeing) {
      animal.fleeing = true;
      animal.moves = 0;
      head(animal, animal.target, behaviour.flee);
    }
    const left = distance(animal.at, animal.target);
    const step = (animal.fleeing ? behaviour.flee : behaviour.walk).speed * seconds;
    if (step < left) {
      animal.at.x += ((animal.target.x - animal.at.x) * step) / left;
      animal.at.y += ((animal.target.y - animal.at.y) * step) / left;
      return;
    }
    animal.at = { x: animal.target.x, y: animal.target.y };
    animal.spot = animal.target;
    animal.target = null;
    if (!threat) {
      animal.fleeing = false;
      choose(animal, around);
      return;
    }
  }
  if (threat) {
    flee(animal, around, threat);
    return;
  }
  if (animal.fleeing) {
    animal.fleeing = false;
    choose(animal, around);
    return;
  }
  if (animal.time >= animal.until) choose(animal, around);
}
