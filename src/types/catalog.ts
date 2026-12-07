/** A published scripture file (one chapter or one whole book) from the remote catalog. */
export type ScriptureRendering = {
  /** Missing on chapter queries, which already filter by book. */
  bookSlug: string | null;
  bookName: string;
  /** `null` for whole-book renderings. */
  chapter: number | null;
  resourceType: string;
  contentName: string;
  url: string;
  hash: string | null;
  fileSizeBytes: number | null;
};

export type CatalogLanguage = {
  code: string;
  englishName: string;
  nationalName: string | null;
  resourceTypes: string[];
};

/** A language's books, and whether it is a gateway language, which changes its resource order. */
export type LanguageBooks = {
  isGateway: boolean;
  books: CatalogBook[];
};

/** One resource's copy of a book; a book has one per resource that carries it. */
export type CatalogBook = {
  bookSlug: string;
  bookName: string;
  resourceType: string;
  license: string | null;
};

/** A downloadable chapter audio or timing file. */
export type AudioFile = {
  url: string;
  /** Lower-case file extension, e.g. `mp3` or `cue`. */
  fileType: string;
  fileSizeBytes: number | null;
  chapter: number | null;
  bookSlug: string | null;
  bookName: string | null;
};
