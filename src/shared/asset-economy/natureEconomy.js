/**
 * Economy facts (price, category, displayName) for the nature/decoration/
 * theme. See buildingCatalog.js for the merged, compat-shaped export
 * every bounded context still reads.
 *
 * Same hard rules as buildingCatalog.js: data only, no behavior, no
 * `src/contexts/**` imports.
 */
export const NATURE_ECONOMY = {
  // Nature
  'Tree-Pine-001': { displayName: 'Sapin', naturalResource: 'wood', construction: { price: 3, category: 'nature' } },
  'Tree-Square-001': { displayName: 'Arbuste', naturalResource: 'wood', construction: { price: 3, category: 'nature' } },
  'Tree-Tall-001': { displayName: 'Chêne', naturalResource: 'wood', construction: { price: 3, category: 'nature' } },
  'Tree-Sapin': { displayName: 'Sapin', naturalResource: 'wood', construction: { price: 3, category: 'nature' } },
  'Tree-Arbuste': { displayName: 'Arbuste', naturalResource: 'wood', construction: { price: 3, category: 'nature' } },
  // The game lives among the trees: a tree felled takes its share of it away.
  'Tree-Chene': { displayName: 'Chêne', naturalResource: 'wood', deposits: ['game'], construction: { price: 3, category: 'nature' } },
  // A boulder holds these deposits (each counted in its own `stocks` field, see depositQueries.js).
  // Any other piece of nature a map stands on the grid (a flower, a bush, a fence...): it is on the grid, so it is a record of the hamlet, with nothing to draw from it yet.
  'Nature-Piece': { displayName: 'Élément de nature', construction: { price: 0, category: 'nature' } },
  'Boulder-001': { displayName: 'Rocher', deposits: ['rock', 'iron', 'gold'], construction: { price: 2, category: 'nature' } },
  // What holds wild food (see WildFoodCatalog.js): it grows back, so a piece emptied of it stays.
  'Tree-Fruit': { displayName: 'Arbre fruitier', naturalResource: 'wood', deposits: ['fruit'], construction: { price: 3, category: 'nature' } },
  'Bush-Berries': { displayName: 'Buisson à baies', deposits: ['berries'], construction: { price: 0, category: 'nature' } },
  // The water of the map is its ground: it is not cleared like a tree.
  'Water-Piece': { displayName: 'Point d\'eau', deposits: ['fish'], undemolishable: true, construction: { price: 0, category: 'nature' } },

};
