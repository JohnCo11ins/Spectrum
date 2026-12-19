import { ANIMAL_IDS, type AnimalId } from 'shared/animals';

/** One of the heroes' ids, whatever it came from (an attribute, usually). */
export function isAnimalId(v: unknown): v is AnimalId {
  return typeIs(v, 'string') && ANIMAL_IDS.includes(v as AnimalId);
}
