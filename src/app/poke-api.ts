export interface Resource { name: string; url: string }
export interface Generation { id: number; version_groups: Resource[] }
export interface Game { pokedexes: Resource[] }
export interface Pokedex {
  pokemon_entries: { entry_number: number; pokemon_species: Resource }[];
}
export interface Species {
  varieties: { is_default: boolean; pokemon: Resource }[];
}
export interface Pokemon {
  name: string;
  species: Resource;
  abilities: { slot: number; ability: Resource; is_hidden: boolean }[];
  past_abilities?: {
    generation: Resource;
    abilities: { slot: number; ability: Resource | null; is_hidden: boolean }[];
  }[];
  sprites: { front_default: string | null };
  moves: {
    move: Resource;
    version_group_details: { version_group: Resource; move_learn_method: Resource }[];
  }[];
}

export interface MoveOption {
  move: Resource;
  methods: string[];
  type: string;
}

export function abilitiesForGame(pokemon: Pokemon, generation: number, game: string) {
  if (generation < 3 || ['lets-go-pikachu-lets-go-eevee', 'legends-arceus'].includes(game)) return [];
  const slots = new Map(pokemon.abilities.map(entry => [entry.slot, entry]));
  // Roll each changed slot back through the historical cutoffs, newest first.
  const history = (pokemon.past_abilities ?? []).map(entry => ({
    cutoff: Number(entry.generation.url.split('/').filter(Boolean).pop()),
    abilities: entry.abilities
  })).sort((a, b) => b.cutoff - a.cutoff);
  for (const { cutoff, abilities } of history) {
    if (generation > cutoff) continue;
    for (const entry of abilities) {
      if (entry.ability) slots.set(entry.slot, { ...entry, ability: entry.ability });
      else slots.delete(entry.slot);
    }
  }
  return [...slots.values()].filter(entry => generation >= 5 || !entry.is_hidden)
    .sort((a, b) => a.slot - b.slot);
}

const learnMethods = new Map([
  ['level-up', 'Level-up'], ['machine', 'Machine'], ['egg', 'Egg'], ['tutor', 'Tutor']
]);

export async function movesForGame(pokemon: Pokemon, gameUrl: string, generation: number, signal: AbortSignal): Promise<MoveOption[]> {
  const options: Omit<MoveOption, 'type'>[] = [];
  for (const entry of pokemon.moves) {
    const methods = new Set<string>();
    for (const detail of entry.version_group_details) {
      const method = learnMethods.get(detail.move_learn_method.name);
      if (detail.version_group.url === gameUrl && method) methods.add(method);
    }
    if (methods.size) options.push({ move: entry.move, methods: [...methods] });
  }
  if (!options.length) return [];
  options.sort((a, b) => a.move.name.localeCompare(b.move.name));

  // Load badge types for the whole learnset in one request.
  const ids = options.map(option => Number(option.move.url.split('/').filter(Boolean).pop()));
  const query = `query MoveTypes($ids: [Int!]!) {
    move(where: { id: { _in: $ids } }) { id type { name } }
  }`;
  const response = await fetch('https://graphql.pokeapi.co/v1beta2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { ids } }),
    signal
  });
  if (!response.ok) throw new Error('Could not load move types');
  const result = await response.json() as { data: { move: { id: number; type: { name: string } }[] } };
  const types = new Map(result.data.move.map(move => [move.id, move.type.name]));
  return options.map((option, index) => {
    let type = types.get(ids[index]);
    if (!type) throw new Error('Missing move type');
    if (generation === 1 && ['bite', 'gust', 'karate-chop', 'sand-attack'].includes(option.move.name)) type = 'normal';
    if (generation < 5 && option.move.name === 'curse') type = '???';
    if (generation < 6 && ['charm', 'moonlight', 'sweet-kiss'].includes(option.move.name)) type = 'normal';
    return { ...option, type };
  });
}

// Each evolved species names its parent. A parent with any known evolution
// by the selected generation is ineligible, even outside the regional dex.
const parentIdsByGeneration = new Map<number, Set<number>>();

export async function evolutionParentIds(generation: number, signal: AbortSignal): Promise<Set<number>> {
  const cached = parentIdsByGeneration.get(generation);
  if (cached) return cached;

  const query = `
    query EvolutionParents($generation: Int!) {
      parents: pokemonspecies(
        where: {
          generation_id: { _lte: $generation }
          evolves_from_species_id: { _is_null: false }
        }
        distinct_on: evolves_from_species_id
      ) {
        id: evolves_from_species_id
      }
    }`;
  const response = await fetch('https://graphql.pokeapi.co/v1beta2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { generation } }),
    signal
  });
  if (!response.ok) throw new Error('Could not load evolution data');
  const result = await response.json() as {
    data?: { parents: { id: number }[] };
    errors?: unknown[];
  };
  if (result.errors?.length || !result.data) throw new Error('Incomplete evolution data');
  const ids = new Set(result.data.parents.map(parent => parent.id));
  parentIdsByGeneration.set(generation, ids);
  return ids;
}

export async function read<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('PokéAPI request failed');
  return response.json();
}
