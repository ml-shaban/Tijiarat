export interface PageMeta {
  page?: number;
  limit: number;
  total?: number;
  totalPages?: number;
  nextCursor?: string | null;
  /** search only: results came from typo-tolerant matching */
  fuzzy?: boolean;
}

/** Return from a controller to have items placed in `data` and pagination in `meta`. */
export class Paginated<T> {
  constructor(
    public readonly items: T[],
    public readonly meta: PageMeta,
  ) {}
}
