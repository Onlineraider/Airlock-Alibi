// What a technician wears. An outfit travels as one small number, so it costs
// next to nothing in the snapshots. Only ever append to the lists below:
// players have their choice stored as a position in them.

export type Slot = 'skin' | 'wear' | 'hat' | 'face';
export const SLOTS: Slot[] = ['skin', 'wear', 'hat', 'face'];
export type Outfit = Record<Slot, number>;

export interface Item { id: string; en: string; de: string }
const item = (id: string, en: string, de: string): Item => ({ id, en, de });
const none = item('none', 'Nothing', 'Ohne');

export const ITEMS: Record<Slot, Item[]> = {
  skin: [
    none,
    item('stripes', 'Stripes', 'Streifen'),
    item('dots', 'Dots', 'Punkte'),
    item('split', 'Two-tone', 'Zweifarbig'),
    item('racing', 'Racing stripes', 'Rennstreifen'),
    item('camo', 'Camouflage', 'Tarnmuster'),
    item('stars', 'Night sky', 'Sternenhimmel'),
    item('flames', 'Flames', 'Flammen'),
    item('circuit', 'Circuit board', 'Platine'),
    item('hazard', 'Hazard band', 'Warnband'),
    item('hearts', 'Hearts', 'Herzen'),
  ],
  wear: [
    none,
    item('vest', 'Hi-vis vest', 'Warnweste'),
    item('lab', 'Lab coat', 'Laborkittel'),
    item('tux', 'Dinner jacket', 'Smoking'),
    item('overalls', 'Dungarees', 'Latzhose'),
    item('hoodie', 'Hoodie', 'Kapuzenpulli'),
    item('apron', 'Apron', 'Schürze'),
    item('captain', 'Captain’s uniform', 'Kapitänsuniform'),
    item('hawaii', 'Hawaiian shirt', 'Hawaiihemd'),
    item('cape', 'Cape', 'Umhang'),
    item('sailor', 'Striped jumper', 'Ringelshirt'),
    item('winter', 'Winter jumper', 'Winterpulli'),
  ],
  hat: [
    none,
    item('cap', 'Baseball cap', 'Basecap'),
    item('beanie', 'Bobble hat', 'Bommelmütze'),
    item('hardhat', 'Hard hat', 'Bauhelm'),
    item('chef', 'Chef’s hat', 'Kochmütze'),
    item('tophat', 'Top hat', 'Zylinder'),
    item('crown', 'Crown', 'Krone'),
    item('party', 'Party hat', 'Partyhut'),
    item('santa', 'Santa hat', 'Weihnachtsmütze'),
    item('cowboy', 'Cowboy hat', 'Cowboyhut'),
    item('headphones', 'Headphones', 'Kopfhörer'),
    item('catears', 'Cat ears', 'Katzenohren'),
    item('halo', 'Halo', 'Heiligenschein'),
    item('wizard', 'Wizard hat', 'Zauberhut'),
    item('pirate', 'Pirate hat', 'Piratenhut'),
    item('propeller', 'Propeller cap', 'Propellermütze'),
    item('flower', 'Flower', 'Blume'),
    item('antlers', 'Reindeer antlers', 'Rentiergeweih'),
  ],
  face: [
    none,
    item('glasses', 'Glasses', 'Brille'),
    item('shades', 'Sunglasses', 'Sonnenbrille'),
    item('monocle', 'Monocle', 'Monokel'),
    item('patch', 'Eye patch', 'Augenklappe'),
    item('moustache', 'Moustache', 'Schnurrbart'),
    item('beard', 'Beard', 'Rauschebart'),
    item('scarf', 'Scarf', 'Schal'),
    item('bowtie', 'Bow tie', 'Fliege'),
    item('goggles', 'Work goggles', 'Schutzbrille'),
    item('medal', 'Medal', 'Medaille'),
    item('nose', 'Clown nose', 'Clownsnase'),
    item('hearteyes', 'Heart glasses', 'Herzbrille'),
  ],
};

export function packLook(o: Outfit): number {
  return o.skin | (o.wear << 6) | (o.hat << 12) | (o.face << 18);
}

/** Reads any number, also from a newer or a mischievous client: unknown items come out as nothing. */
export function unpackLook(look: unknown): Outfit {
  const n = typeof look === 'number' && Number.isInteger(look) && look > 0 && look < 1 << 24 ? look : 0;
  const part = (slot: Slot, shift: number) => { const i = (n >> shift) & 63; return i < ITEMS[slot].length ? i : 0; };
  return { skin: part('skin', 0), wear: part('wear', 6), hat: part('hat', 12), face: part('face', 18) };
}

export const cleanLook = (look: unknown) => packLook(unpackLook(look));

/** An outfit for a bot: most wear a hat, fewer wear everything at once. */
export function randomLook(rand: () => number): number {
  const pick = (slot: Slot, chance: number) => (rand() < chance ? 1 + Math.floor(rand() * (ITEMS[slot].length - 1)) : 0);
  return packLook({ skin: pick('skin', 0.25), wear: pick('wear', 0.45), hat: pick('hat', 0.65), face: pick('face', 0.3) });
}
