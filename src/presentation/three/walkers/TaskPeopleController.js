import { TASK_PEOPLE } from '../assets/walkerAssets.js';
import { PROVISIONS_LOOK, siteGoodLook } from '../assets/siteGoodsAssets.js';
import { findOpenGroundPath } from '../../../shared/gameplay/openGroundPath.js';

const FADE_SECONDS = 0.2;
/** A longer frame (the tab was hidden) counts as this many seconds: nobody crosses the map in one step. */
const LONGEST_STEP_SECONDS = 0.1;

const isBeside = (place, x, y) => x >= place.x - 1 && x <= place.x + place.width && y >= place.y - 1 && y <= place.y + place.height
  && !isInside(place, x, y);

const isInside = (place, x, y) => x >= place.x && x < place.x + place.width && y >= place.y && y < place.y + place.height;

const samePlace = (a, b) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * The people seen going to their task and at it: the founders who gather, the builders on their sites. What there is to do comes from the game (`visibleTasksOf`): this only
 * shows it, at most `TASK_PEOPLE.maxVisible` at a time. A path is looked for once per journey, never per frame; who is off screen is moved but not animated.
 * A builder who brought goods that day goes for them one unit at a time, comes back with each in the hands, then builds. Those who move in are seen walking from the edge of the map to their house, those who move out the other way.
 *
 * @param {{ citizenManager: object, addToScene: (object: import('three').Object3D) => void, getGroundElevation: (x: number, y: number) => number,
 *   isWalkable: (params: { city: object, x: number, y: number }) => boolean, loadModel: (glb: string) => Promise<import('three').Object3D>, random?: () => number }} deps
 *   `loadModel`: the model of what is carried
 */
export function createTaskPeopleController({ citizenManager, addToScene, getGroundElevation, isWalkable, loadModel, random = Math.random }) {
  /**
   * `task`: null once it is over, the person is going home then. `path`: the journey under way, `step` the tile reached on it; `bound`: where it leads.
   * @type {Map<string, { citizen: object, task: object | null, homeId: string, home: object, path: Array<{ x: number, y: number }>, step: number, bound: 'source' | 'target' | 'home', wait: number,
   *   day: number | undefined, loads: Array<{ good: string, from: object }>, load: { good: string, from: object } | null, carried: object | null }>}
   * `loads`: what is still to be fetched of the `day`'s; `load`: the one being fetched or brought, `carried` once it is in the hands.
   */
  const people = new Map();
  /** The movers already shown: a day is drawn more than once. @type {Set<string>} */
  const shownMovers = new Set();
  let currentCity = null;
  /** @type {Map<string, import('three').Object3D>} by file */
  const loadModels = new Map();

  const canWalk = (x, y) => isWalkable({ city: currentCity, x, y });
  const tileOf = (person) => person.path[person.step];
  const between = ([least, most]) => least + (most - least) * random();

  function play(person, role) {
    const clip = citizenManager.pickAnimationName(person.citizen, role);
    if (!clip) throw new Error(`[task people] the model "${person.citizen.appearanceId}" has no clip for "${role}" (walkerAssets.js)`);
    if (person.role === role) return;
    person.role = role;
    citizenManager.switchCitizenAnimation(person.citizen, clip, true, FADE_SECONDS);
  }

  /** The way from a tile to a free tile beside a place; the tiles others work on are left to them. */
  function wayTo(from, place, besides = null) {
    const taken = new Set([...people.values()].filter((other) => other !== besides && other.bound === 'target').map((other) => other.path.at(-1)).map(({ x, y }) => `${x},${y}`));
    const goal = (free) => (x, y) => isBeside(place, x, y) && canWalk(x, y) && (!free || !taken.has(`${x},${y}`));
    return findOpenGroundPath({ from, isGoal: goal(true), isWalkable: canWalk }) ?? findOpenGroundPath({ from, isGoal: goal(false), isWalkable: canWalk });
  }

  /** @returns {boolean} false when there is no way */
  function setOut(person, bound) {
    const place = { home: () => person.home, source: () => person.load.from, target: () => person.task.target }[bound]();
    const path = wayTo(tileOf(person), place, person);
    if (!path) return false;
    Object.assign(person, { path, step: 0, bound, wait: 0 });
    return true;
  }

  function leave(id) {
    people.get(id).citizen.character.removeFromParent();
    people.delete(id);
  }

  function putDown(person) {
    person.carried?.removeFromParent();
    Object.assign(person, { carried: null, load: null });
  }

  /** The unit is in the hands, in front. */
  const pickUp = (person) => hold(person, siteGoodLook(person.load.good));

  /** @param {{ glb: string, carried: { x: number, y: number, z: number, scale: number, yawDeg: number } }} look its model is ready */
  function hold(person, look) {
    const { x, y, z, scale, yawDeg } = look.carried;
    const carried = loadModels.get(look.glb).clone(true);
    carried.position.set(x, y, z);
    carried.scale.setScalar(scale);
    carried.rotation.y = (yawDeg * Math.PI) / 180;
    person.citizen.character.add(carried);
    person.carried = carried;
  }

  /** Off for the next unit that can be reached. @returns {boolean} false when there is none left */
  function fetchNext(person) {
    while (person.loads.length > 0) {
      person.load = person.loads.shift();
      if (setOut(person, 'source')) return true;
    }
    person.load = null;
    return false;
  }

  async function readyModel(glb) {
    if (!loadModels.has(glb)) loadModels.set(glb, await loadModel(glb));
  }

  /** The models of the goods about to be carried. */
  async function readyLoads(tasks) {
    for (const good of new Set(tasks.flatMap(({ loads = [] }) => loads.map((load) => load.good)))) await readyModel(siteGoodLook(good).glb);
  }

  /** Someone whose task is over goes home, and is gone if there is no way. */
  function sendHome(id) {
    const person = people.get(id);
    person.task = null;
    putDown(person);
    person.loads = [];
    if (!setOut(person, 'home')) leave(id);
  }

  /** The way out of a house: the free tile by its door. */
  const doorOf = (home) => findOpenGroundPath({ from: home, isGoal: (x, y) => isBeside(home, x, y) && canWalk(x, y), isWalkable: (x, y) => canWalk(x, y) || isInside(home, x, y) })?.at(-1) ?? null;

  /** @param {{ id: string, home: object, count: number, arriving: boolean, explorer: boolean }} group an explorer lives in the house whichever way he walks: it counts him away by itself */
  async function showMovers({ id: groupId, home, count, arriving, explorer }) {
    if (shownMovers.has(groupId)) return;
    shownMovers.add(groupId);
    const last = currentCity.size - 1;
    const door = doorOf(home);
    const way = door && findOpenGroundPath({ from: door, isGoal: (x, y) => x === 0 || y === 0 || x === last || y === last, isWalkable: canWalk });
    if (!way) return;
    const path = arriving ? [...way].reverse() : way;
    if (explorer) await readyModel(PROVISIONS_LOOK.glb);
    for (let at = 0; at < count && people.size < TASK_PEOPLE.maxVisible; at += 1) {
      const citizen = await citizenManager.createCitizenInstance('citizen');
      if (!citizen) return;
      const person = {
        citizen, task: null, homeId: arriving && !explorer ? home.id : null, home, path, step: 0, bound: 'home', wait: 0, role: 'idle', delay: at * TASK_PEOPLE.moversApartSeconds,
        day: undefined, loads: [], load: null, carried: null,
      };
      if (explorer && !arriving) hold(person, PROVISIONS_LOOK);
      people.set(`${groupId}:${at}`, person);
      stand(person, path[0].x, path[0].y);
      addToScene(citizen.character);
    }
  }

  /**
   * @param {object} city
   * @param {ReadonlyArray<import('../../../composition/visibleTasks.js').VisibleTask>} tasks
   * @param {ReadonlyArray<{ id: string, home: { id: string, x: number, y: number, width: number, height: number }, count: number, arriving: boolean, explorer: boolean }>} movers the groups of the day, and the explorers who leave or come back
   */
  async function sync(city, tasks, movers) {
    currentCity = city;
    for (const group of movers) await showMovers(group);
    const shown = tasks.slice(0, TASK_PEOPLE.maxVisible);
    await readyLoads(shown);
    const wanted = new Map(shown.map((task) => [task.id, task]));
    for (const [id, person] of [...people]) {
      const task = wanted.get(id);
      if (!task || task.homeId !== person.homeId) {
        if (person.task) sendHome(id);
        continue;
      }
      const moved = !person.task || !samePlace(person.task.target, task.target);
      person.task = task;
      // A new day: what it brought is fetched after the load in hand
      if (task.day !== person.day) Object.assign(person, { day: task.day, loads: [...(task.loads ?? [])] });
      const blocked = person.path.slice(person.step + 1).some(({ x, y }) => !canWalk(x, y));
      const turned = moved && person.bound !== 'source';
      if ((turned || blocked) && !setOut(person, turned ? 'target' : person.bound)) leave(id);
    }
    for (const task of wanted.values()) {
      if (people.has(task.id) || people.size >= TASK_PEOPLE.maxVisible) continue;
      const door = doorOf(task.home);
      if (!door || !wayTo(door, task.target)) continue;
      const citizen = await citizenManager.createCitizenInstance(task.who);
      // Its model did not load: said by the manager, tried again at the next sync
      if (!citizen) break;
      const person = {
        citizen, task, homeId: task.homeId, home: task.home, path: [door], step: 0, bound: 'home', wait: 0, role: 'idle', delay: 0,
        day: task.day, loads: [...(task.loads ?? [])], load: null, carried: null,
      };
      if (!fetchNext(person) && !setOut(person, 'target')) continue;
      people.set(task.id, person);
      stand(person, person.path[0].x, person.path[0].y);
      addToScene(citizen.character);
    }
  }

  function stand({ citizen }, x, y) {
    citizen.character.position.set(x, citizen.groundY + getGroundElevation(Math.round(x), Math.round(y)), y);
  }

  function turnTo({ citizen }, x, y) {
    citizen.character.rotation.y = Math.atan2(x - citizen.character.position.x, y - citizen.character.position.z);
  }

  /** At the end of a journey: the gesture of the task for a while, then the next journey. */
  function arrive(id, person, seconds) {
    if (!person.task) {
      leave(id);
      return;
    }
    const { act, target } = person.task;
    const hauls = person.load !== null;
    const { role, workSeconds, homeSeconds } = TASK_PEOPLE.acts[hauls ? 'haul' : act];
    if (person.wait === 0) {
      person.wait = between(person.bound === 'home' ? homeSeconds : workSeconds);
      play(person, person.bound === 'home' ? 'idle' : role);
      const place = { target, home: person.home, source: person.load?.from }[person.bound];
      turnTo(person, place.x + (place.width - 1) / 2, place.y + (place.height - 1) / 2);
    }
    person.wait -= seconds;
    if (person.wait > 0) return;
    person.wait = 0;
    if (person.bound === 'source') {
      pickUp(person);
      if (!setOut(person, 'target')) leave(id);
      return;
    }
    if (hauls) putDown(person);
    if (fetchNext(person) || hauls) return;
    // Who gathers brings it home and comes back; who builds stays by the site
    if (homeSeconds && !setOut(person, person.bound === 'target' ? 'home' : 'target')) leave(id);
  }

  /** @param {number} deltaTime seconds @param {{ isSeen: (x: number, y: number) => boolean }} around */
  function update(deltaTime, { isSeen }) {
    const seconds = Math.min(deltaTime, LONGEST_STEP_SECONDS);
    for (const [id, person] of [...people]) {
      const { character } = person.citizen;
      if (person.delay > 0) {
        person.delay -= seconds;
        continue;
      }
      const next = person.path[person.step + 1];
      if (next) {
        play(person, 'walk');
        const { x, z } = character.position;
        const left = Math.hypot(next.x - x, next.y - z);
        const stride = TASK_PEOPLE.walkSpeed * seconds;
        if (stride >= left) {
          stand(person, next.x, next.y);
          person.step += 1;
        } else {
          turnTo(person, next.x, next.y);
          stand(person, x + ((next.x - x) * stride) / left, z + ((next.y - z) * stride) / left);
        }
      } else {
        arrive(id, person, seconds);
      }
      if (isSeen(character.position.x, character.position.z)) person.citizen.mixer?.update(seconds);
    }
  }

  return {
    sync,
    update,
    /** How many people of a house are out, seen elsewhere on the map. @param {string} homeId */
    countOut: (homeId) => [...people.values()].filter((person) => person.homeId === homeId).length,
    /** Where they are now. */
    places: () => [...people.values()].map(({ citizen: { character } }) => ({ x: character.position.x, y: character.position.z })),
  };
}
