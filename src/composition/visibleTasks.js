
/**
 * Who is seen at work on the map, and where: one entry per person. The simulation has decided it already (the people who gather, the builders each site had on its
 * last day, the wild food in reach); this only reads it, and nothing of the game depends on what is shown.
 *
 * @typedef {{ x: number, y: number, width: number, height: number }} Place
 * @typedef {{ id: string, act: 'gather' | 'build', who: 'founder' | 'citizen', homeId: string, home: Place, target: Place, day?: number, loads?: Array<{ good: string, from: Place }> }} VisibleTask
 * `loads`: what a builder brought that `day`, one unit at a time, and from where.
 *
 * @param {object} hamlet
 * @param {ReadonlyArray<Place & { id: string, who: 'founder' | 'citizen' }>} hamlet.homes the houses with people in them
 * @param {ReadonlyArray<{ houseId: string, foragers: number, places: ReadonlyArray<{ x: number, y: number }> }>} hamlet.gathering who gathers in each house, and from which pieces of nature, the nearest first
 * @param {ReadonlyArray<{ houseId: string, count: number }>} hamlet.amateurs the people of each house who build without being paid, the founders first
 * @param {ReadonlyArray<import('../contexts/construction/domain/policies/SiteWorkPolicy.js').ConstructionSite>} hamlet.sites in the order they are worked on
 * @param {ReadonlyArray<Place & { id: string }>} hamlet.companies the construction companies
 * @returns {VisibleTask[]}
 */
export function visibleTasksOf({ homes, gathering, amateurs, sites, companies }) {
  const tasks = [];
  const homeOf = new Map(homes.map((home) => [home.id, home]));
  for (const { houseId, foragers, places } of gathering) {
    const home = homeOf.get(houseId);
    if (!home || places.length === 0) continue;
    for (let at = 0; at < foragers; at += 1) {
      const { x, y } = places[at % places.length];
      tasks.push({ id: `gather:${houseId}:${at}`, act: 'gather', who: home.who, homeId: houseId, home, target: { x, y, width: 1, height: 1 } });
    }
  }
  const free = amateurs.filter(({ houseId }) => homeOf.has(houseId)).map(({ houseId, count }) => ({ home: homeOf.get(houseId), left: count }));
  // Those who go together share what the site's day brought: `of` them in all, from `first` on.
  const build = (site, who, home, count, by, first = 0, of = count) => {
    const loads = site.trips.filter((trip) => trip.by === by).flatMap(({ good, units, x, y }) => {
      // What comes from the yard is taken at the yard, as large as it is
      const from = x === home.x && y === home.y ? home : { x, y, width: 1, height: 1 };
      return Array.from({ length: units }, () => ({ good, from }));
    });
    for (let at = 0; at < count; at += 1) {
      tasks.push({
        id: `build:${site.id}:${home.id}:${at}`, act: 'build', who, homeId: home.id, home, target: site,
        day: site.workedTurn, loads: loads.filter((_, unit) => unit % of === first + at),
      });
    }
  };
  for (const site of sites) {
    // Each company's builders set off from its yard; the others build for nothing
    let unpaid = site.builders;
    for (const [id, count] of Object.entries(site.crews)) {
      unpaid -= count;
      const yard = companies.find((company) => company.id === id);
      // (it may have been demolished since that day)
      if (yard) build(site, 'citizen', yard, count, id);
    }
    let first = 0;
    for (const group of free) {
      const count = Math.min(group.left, unpaid - first);
      if (count <= 0) continue;
      build(site, group.home.who, group.home, count, null, first, unpaid);
      group.left -= count;
      first += count;
    }
  }
  return tasks;
}
