import { Dex, Move } from '@pkmn/dex';

// Multipliers which depend only on the attacker, the selected move and generation.
function abilityMultiplier(ability: string, move: Move, type: string, power: number, generation: number) {
  switch (ability) {
    case 'reckless': return move.id !== 'struggle' && (move.recoil || move.hasCrashDamage) ? 1.2 : 1;
    case 'iron-fist': return move.flags.punch ? 1.2 : 1;
    case 'strong-jaw': return move.flags.bite ? 1.5 : 1;
    case 'mega-launcher': return move.flags.pulse ? 1.5 : 1;
    case 'sharpness': return move.flags.slicing ? 1.5 : 1;
    case 'tough-claws': return move.flags.contact ? 1.3 : 1;
    case 'punk-rock': return move.flags.sound ? 1.3 : 1;
    case 'technician': return power <= 60 ? 1.5 : 1;
    case 'sheer-force': return move.secondaries?.length || move.hasSheerForceBoost ? 1.3 : 1;
    case 'steelworker':
    case 'steely-spirit': return type === 'Steel' ? 1.5 : 1;
    case 'rocky-payload': return type === 'Rock' ? 1.5 : 1;
    case 'fire-mane': return type === 'Fire' ? 1.5 : 1;
    case 'dragons-maw': return type === 'Dragon' ? 1.5 : 1;
    case 'transistor': return type === 'Electric' ? (generation >= 9 ? 1.3 : 1.5) : 1;
    case 'water-bubble': return type === 'Water' ? 2 : 1;
    case 'fairy-aura': return type === 'Fairy' ? 4 / 3 : 1;
    case 'dark-aura': return type === 'Dark' ? 4 / 3 : 1;
    case 'huge-power':
    case 'pure-power': return move.category === 'Physical' ? 2 : 1;
    case 'hustle':
    case 'gorilla-tactics': return move.category === 'Physical' ? 1.5 : 1;
    default: return 1;
  }
}

const conversions: Record<string, string> = {
  aerilate: 'Flying', refrigerate: 'Ice', galvanize: 'Electric', pixilate: 'Fairy', dragonize: 'Dragon'
};
const variable = new Set(['foulplay', 'shellsidearm', 'eruption', 'waterspout',
  'dragonenergy', 'crushgrip', 'wringout', 'hardpress', 'naturalgift', 'fling', 'beatup',
  'present', 'magnitude', 'spitup', 'lastrespects', 'ragefist', 'trumpcard']);
const specialDamage = new Set(['guardianofalola', 'naturesmadness', 'superfang', 'ruination',
  'finalgambit', 'endeavor', 'counter', 'mirrorcoat', 'metalburst', 'comeuppance', 'bide', 'psywave']);

// A score for one hit, before defender stats, matchup or battle conditions.
export function rawFirepower(generation: number, pokemon: string, moveName: string, ability: string, speciesName = pokemon): string {
  const dex = Dex.forGen(generation);
  const move = dex.moves.get(moveName);
  let species = dex.species.get(ability === 'stance-change' && pokemon.startsWith('aegislash')
    ? 'Aegislash-Blade' : pokemon);
  // The picker uses default varieties. Some have different form names in the two dexes.
  if (!species.exists) species = dex.species.get(pokemon.endsWith('-meteor') ? 'Minior-Meteor' : speciesName);
  if (!move.exists || !species.exists) return 'Unavailable';
  if (move.category === 'Status') return 'No damage';
  if (move.damage || move.ohko || specialDamage.has(move.id)) return 'Special damage';

  let power = move.basePower;
  let type: string = move.type;
  const hiddenPower = move.id === 'hiddenpower';
  if (hiddenPower) {
    // All six IVs are 31 (maximum DVs in Gen II).
    power = generation < 6 ? 70 : 60;
    type = 'Dark';
  }
  if (move.id === 'revelationdance') type = species.types[0];
  if (move.id === 'struggle' && generation >= 2 ||
      generation <= 4 && ['futuresight', 'doomdesire'].includes(move.id)) type = 'Typeless';
  if (variable.has(move.id) || !power) return 'Variable';

  let modifier = 1;
  const fixedType = move.isZ || ['naturalgift', 'weatherball', 'judgment', 'technoblast',
    'multiattack', 'terrainpulse', 'revelationdance', 'struggle'].includes(move.id);
  if (!fixedType && ability === 'normalize') {
    type = 'Normal';
    modifier = generation >= 7 ? 1.2 : 1;
  } else if (!fixedType && type === 'Normal' && conversions[ability]) {
    type = conversions[ability];
    modifier = generation === 6 ? 1.3 : 1.2;
  } else if (!fixedType && ability === 'liquid-voice' && move.flags.sound) type = 'Water';

  let physical = move.category === 'Physical';
  if (generation < 4 && hiddenPower) physical = false;
  if (move.id === 'photongeyser') physical = species.baseStats.atk > species.baseStats.spa;
  const stat = move.overrideOffensiveStat ?? (physical ? 'atk' : 'spa');
  // Neutral nature, 0 EVs, 31 IVs at level 50. Gens I/II use maximum DV 15.
  const offense = species.baseStats[stat] + 20;
  // Each move is considered independently, with type-changing abilities available.
  const sameType = species.types.some(t => t === type) ||
    (type !== 'Typeless' && (ability === 'protean' || ability === 'libero'));
  const stab = sameType ? (ability === 'adaptability' ? 2 : 1.5) : 1;
  modifier *= abilityMultiplier(ability, move, type, power, generation);
  if (move.willCrit && ability === 'sniper') modifier *= 1.5;
  const score = power * offense * stab * modifier;
  const format = (value: number) => Number(value.toFixed(2)).toLocaleString('en-US');
  if (ability === 'parental-bond' && !move.multihit && !move.flags.noparentalbond && !move.flags.charge) {
    return format(score) + ' + ' + format(score * (generation === 6 ? 0.5 : 0.25));
  }
  return format(score);
}
