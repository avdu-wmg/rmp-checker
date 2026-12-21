/** Full name of a person as it is sent to the registry. */
export interface PersonName {
  lastName: string;
  firstName: string;
  middleName: string;
}

/** Missing person: name + birthday already normalized by the server to DD.MM.YYYY. */
export interface MissingPerson extends PersonName {
  birthday: string;
}

/** Vehicle/weapon owner looked up in dndekc; `kp` is the criminal proceeding number. */
export interface Owner extends PersonName {
  kp: string;
}

export interface FetchedDocument {
  doc: Document;
  /** URL after redirects; used for auth detection and resolving relative links. */
  finalUrl: string;
}

/**
 * Fetches an allowlisted registry path and parses it. Injected into the
 * search functions so they can run against fixtures in tests.
 */
export type RegistryFetcher = (path: string) => Promise<FetchedDocument>;

export type StepStatus = "ok" | "skipped" | "http_error";

export interface EvgFacts {
  status: StepStatus;
  httpStatus?: number;
  exactMatchFound: boolean;
  matchedFullName?: string;
}

export interface MissingRegisterFacts {
  status: StepStatus;
  httpStatus?: number;
  recordFound: boolean;
  ambiguous: boolean;
  candidateCount: number;
  fallbackUsed: boolean;
  questionnaireFound: boolean;
  relativesChecked: boolean;
  relativesCount: number;
}

export interface DndekcCandidate {
  cardNumber: string;
  erdr: string;
  lastName: string;
  firstName: string;
  middleName: string;
  /** Column "Наявність збігу" equals "Так". */
  hasMatch: boolean;
  /** Row contains the #icon-card icon (card attached). */
  iconCard: boolean;
  /** Row contains the #icon-ack icon. */
  rowArchived: boolean;
  /** Final archive status after the separate is_archive=True/False queries. */
  archived: boolean;
}

export interface DndekcFacts {
  status: StepStatus;
  httpStatus?: number;
  candidates: DndekcCandidate[];
}

export interface TaskFacts {
  evg: EvgFacts;
  missingRegister: MissingRegisterFacts;
  dndekc: DndekcFacts;
}
