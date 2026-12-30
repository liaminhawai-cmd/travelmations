export type Mode = 'plane' | 'car' | 'train' | 'bus' | 'ferry' | 'bike' | 'walk' | 'none';
export type Precision = 'exact' | 'day' | 'month' | 'year';
/** Where a detail came from. "nearby" is a guess from another photo taken close in time. */
export type Source = 'exif' | 'sidecar' | 'filename' | 'nearby' | 'user';

export interface Photo {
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
}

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
  /** Where home was. Unset means work it out, empty means there was none. */
  homes?: Home[];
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
}

export interface Stop extends Visit {
  key: string;
  name: string;
  country: string;
  dates: string;
  shown: { photo: Photo; size: Size }[];
  /** How you got here from the stop before, and whether that is only a guess. */
  by: Mode;
  guessed: boolean;
  /** The road, railway or ferry line followed to get here, as longitude and latitude. */
  path?: [number, number][];
  /** Looked for one and there was none. */
  pathless?: boolean;
}
