import type { Tune } from './tune';
import type { Watch } from './together';
import type { Pass, Within } from './areas';

export type Mode = 'plane' | 'car' | 'train' | 'bus' | 'ferry' | 'bike' | 'walk' | 'none';
export type Precision = 'exact' | 'day' | 'month' | 'year';
/** Where a detail came from. "nearby" is a guess from another photo taken close in time. */
export type Source = 'exif' | 'sidecar' | 'filename' | 'nearby' | 'user';

export interface Photo {
  /** Whose journey it is in. */
  who?: string;
  id: string;
  name: string;
  /** Instant, UTC ms. Used for ordering. */
  t: number | null;
  /** Local clock time where it was taken, stored as if UTC. Used for display. */
  wall: number | null;
  precision: Precision;
  timeSource: Source | null;
  lat: number | null;
  lon: number | null;
  placeSource: Source | null;
  /** Set when the user picked the place by name. */
  placeName?: string;
  /** File modification date: only ever offered as a hint. */
  modified: number;
  aspect: number;
  score: number;
  hash: string;
  thumb?: Blob;
  view?: Blob;
  /** Only a small copy was made, because there are thousands of these. Redone at full size if chosen. */
  lite?: boolean;
  /** Not a photo: stands in for one end of a stay typed in by hand. */
  ghost?: boolean;
  /** How much of the date to show, where that is less than is known. */
  say?: Precision;
  /** The original, kept only until it has been resized. */
  file?: File;
}

/** 1 small, 2 medium, 3 large, 4 a page to itself. */
export type Size = 1 | 2 | 3 | 4;

/** Where you lived from a date until the next one in the list. */
export interface Home {
  /** Null for as far back as the photos go. */
  from: number | null;
  lat: number;
  lon: number;
  name: string;
  country: string;
  /** Travelling, with nowhere to go back to. */
  none?: boolean;
  /** A stretch still to be filled in. Always goes with none. */
  open?: boolean;
  /** Only the year is known. */
  rough?: boolean;
  id?: string;
}

/** Somewhere you went, typed in by hand. */
export interface Stay { id: string; lat: number; lon: number; label: string; from: number; to: number; precision: Precision; /** How much of the date to show. The rest only keeps things in order. */ say?: Precision }

/** One place in a journey written out in advance, and how you got there from the one before. */
export interface Step { id: string; name: string; lat: number; lon: number; year: number; by: Mode; path?: [number, number][]; note?: string; /** When exactly, where that is known, and how to put it. */ span?: [number, number]; dates?: string }

/** `lead` is whether the camera follows them, unless it is false. `changed` settles which of two copies is newer. */
export interface Me { id: string; name?: string; born?: number; died?: number; face?: string; colour?: string; lead?: boolean; changed?: number; /** When each detail was changed, by the names merge.ts gives them. */ at?: Record<string, number[]> }

/** Everything the user changed, kept apart from the photos so it can be undone or reset. */
export interface Edits {
  title?: string;
  from?: number;
  to?: number;
  target?: number;
  /** Playback rate: 1 is normal. */
  speed?: number;
  /** How closely photos follow the music, 0 to 1. */
  sync?: number;
  volume?: number;
  /** Silence after the last song, rather than starting again. */
  playout?: boolean;
  /** When the story starts, which can be long before the first photo. */
  born?: number;
  /** How much of that date was given. */
  bornAs?: 'year' | 'month' | 'day';
  stays?: Stay[];
  /** The whole journey, place by place, for photos to be slotted into. */
  script?: Step[];
  /** Flat colours instead of satellite ground. */
  plain?: boolean;
  /** Lay the globe out flat after every ten years, and at the end. */
  unfold?: boolean;
  /** Short hops, with no pause at places without photos. */
  quick?: boolean;
  /** What the camera does when there is more than one person. */
  watch?: Watch;
  /** How it moves, where that has been changed. */
  tune?: Tune;
  /** Whose journey this is, for when it is put together with others. */
  me?: Me;
  /** Where home was. Unset means work it out, empty means there was none. */
  homes?: Home[];
  /** Where home was worked out to be, for when most of the photos it was worked out from are not here. */
  base?: Home[];
  /** Km within which photos are one stop, if not automatic. */
  reach?: number;
  /** Transport to the stop holding this photo. */
  legs?: Record<string, Mode>;
  /** The stop holding this photo belongs with the one before, if that holds the photo named. */
  joins?: Record<string, string>;
  pick: Record<string, boolean>;
  size: Record<string, Size>;
  /** Keyed by a photo id: applies to whichever stop holds that photo. */
  stops: Record<string, { name?: string; include?: boolean }>;
}

export interface Visit {
  photos: Photo[];
  lat: number;
  lon: number;
  /** Photos counted after collapsing bursts. */
  density: number;
  /** Set for a stay at home, which may have no photos at all. */
  home?: boolean;
  key?: string;
  place?: { name: string; country: string };
  /** Home for the first time, rather than back from a trip, and the years it covers. */
  lived?: boolean;
  label?: string;
  /** From when to when. */
  span?: [number, number];
}

export interface Stop extends Visit {
  key: string;
  /** The hand-made stays in it. */
  stays?: string[];
  name: string;
  country: string;
  dates: string;
  shown: { photo: Photo; size: Size }[];
  /** How you got here from the stop before, and whether that is only a guess. */
  by: Mode;
  guessed: boolean;
  /** The road, railway or ferry line followed to get here, as longitude and latitude. */
  path?: [number, number][];
  /** That line was given, not looked up. */
  traced?: boolean;
  /** A line of words for the bottom of the screen. */
  note?: string;
  /** The state and the town around it, for lighting up. */
  within?: Within;
  /** Everywhere gone through over land to get here, which lights up too. */
  over?: Pass[];
  /** When following everyone: whose stop this is, and its key there. */
  who?: string; own?: string;
  /** And everybody who came here together. */
  crew?: string[];
  /** The camera only moves across to here, with nobody travelling: to pick somebody up, or to stay. */
  pan?: 'through' | 'to';
  /** Looked for one and there was none. */
  pathless?: boolean;
}
