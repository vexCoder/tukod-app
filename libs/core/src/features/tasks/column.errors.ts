// What ColumnService refuses to do, one class per reason.

/** No column has that id, or it is on another project's board. */
export class ColumnNotFoundError extends Error {
  override readonly name = 'ColumnNotFoundError';

  constructor(readonly id: string) {
    super(`The board has no column "${id}".`);
  }
}
